/** The questions about the pages that the project and a file have in two ways, and the text of each page. */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { sealOf } from '../compile/item-compile.ts';
import { adaptiveTitleAsync, indexBinder } from '../project/project.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { SidesStep } from './compared-sides.ts';
import type { SidesSource, WrittenItem } from './settled-sides.ts';
import { answerTo } from './side-questions.ts';
import type { SideQuestion } from './side-questions.ts';
import { pageOf } from './taken-sides.ts';
import type { SideTaken } from './taken-sides.ts';
import { frontHash, UNKNOWN_PART } from './text-parts.ts';
import type { PageVersion, SharedParts, TextPart } from './text-parts.ts';
import { isWrittenSince } from './text-records.ts';
import type { TextRecord } from './text-records.ts';

/** How many characters of a seal name a place. */
export const ID_LENGTH = 10;

/** The items whose sections a page holds, by ID. */
export interface PageItems {
  /** The item of each part of the project's version. */
  ofParts: readonly string[];
  first: string;
  last: string;
}

/** A page in both versions, with what the questions about it need. */
export interface ComparedPage extends SharedParts {
  file: string;
  /** The front matter of each version, with its line end. */
  fronts: Record<'project' | 'file', string>;
  /** Whether a paragraph ends at its line. */
  isInLines: boolean;
  items: PageItems;
  /** What the record has of the file. */
  record: TextRecord | undefined;
}

/** A stretch of a page, with why it asks. */
export interface CausedStep extends SidesStep {
  cause: SideQuestion['cause'];
}

/** The stretches of a page, and that of its front matter. */
export interface PageSteps {
  front: CausedStep;
  steps: CausedStep[];
}

/** The text of a version between the first and the last of its parts at a place. */
function textAt({ text, parts }: PageVersion, { start, end }: SidesStep['file']): string {
  return start === end ? '' : text.slice(parts[start]!.start, parts[end - 1]!.end);
}

/**
 * The item whose section holds a place of the project's version: the last one that starts before it, or
 * the first for text above them all. Each compiled file has the section of an item.
 */
function itemAt({ marks }: BoundText, at: number): string {
  const [first, ...others] = marks
    .filter(ofKind('section'))
    .toSorted((one, other) => one.start - other.start);
  return others.reduce((last, each) => (each.start <= at ? each : last), first!).item;
}

/**
 * The item of each part of a version that a compile wrote.
 *
 * @param marked - The compile of the page, with its marks.
 */
export const pageItems = (marked: BoundText, parts: readonly TextPart[]): PageItems => ({
  ofParts: parts.map(({ start }) => itemAt(marked, start)),
  first: itemAt(marked, 0),
  last: itemAt(marked, Number.MAX_VALUE),
});

/** The items that a place touches. New text between two items can go to either. */
export function itemsAt(
  { items: { ofParts, first, last } }: Pick<ComparedPage, 'items'>,
  { start, end }: BlockPlace,
): string[] {
  const touched =
    start === end
      ? [ofParts[start - 1] ?? first, ofParts[start] ?? last]
      : ofParts.slice(start, end);
  return [...new Set(touched)];
}

/** The answers that fit a place. Both texts can stay only where each is text of a page. */
function sidesOf({ versions }: ComparedPage, { project, file }: SidesStep): SideTaken[] {
  const parts = [
    versions.project.parts.slice(project.start, project.end),
    versions.file.parts.slice(file.start, file.end),
  ];
  const hasBoth = parts.every(
    (each) => each.length > 0 && !each.some(({ isHeading }) => isHeading),
  );
  return hasBoth ? ['project', 'file', 'both'] : ['project', 'file'];
}

/** Which side the front matter of a page takes, as `comparedSides` says of its blocks. */
export function frontStep({ fronts, was }: ComparedPage): SidesStep {
  const [project, file] = [frontHash(fronts.project), frontHash(fronts.file)];
  const isAlike = project === file;
  const places = { project: { start: 0, end: 0 }, file: { start: 0, end: 0 } };
  const step = { ...places, isAlike, was: was === undefined ? [] : [was.front] };
  if (isAlike || project === was?.front) {
    return { ...step, takes: 'file' };
  }
  return { ...step, takes: file === was?.front ? 'project' : 'asks' };
}

/** Why a stretch asks that both sides changed, or whose text of before the record does not have. */
export const causeOf = ({ record }: ComparedPage, { was }: SidesStep): SideQuestion['cause'] =>
  record === undefined || was.includes(UNKNOWN_PART) ? 'unknown' : 'both';

/** What the asker goes by. */
type AskerSource = Pick<SidesSource, 'model' | 'last' | 'answers' | 'picksSide'>;

/** Settles the places of files one after another, and holds each question that came up. */
export class SidesAsker {
  readonly questions: SideQuestion[] = [];
  readonly written: WrittenItem[] = [];
  readonly #source: AskerSource;
  readonly #binder: ReturnType<typeof indexBinder>['byId'];
  readonly #now: ReturnType<typeof indexBinder>['byId'];

  /**
   * @param source - The project that the first version of each page is from, the record and the answers.
   * @param now - The project as it is now, where the first version is from another one.
   */
  constructor(source: AskerSource, now = source.model) {
    this.#source = source;
    this.#binder = indexBinder(source.model.project.binder).byId;
    this.#now = indexBinder(now.project.binder).byId;
  }

  /** An item with its title. */
  async #itemOf(id: string): Promise<SideQuestion['item']> {
    const { promises } = this.#source.model.documents;
    return { id, title: await adaptiveTitleAsync(this.#binder.get(id)!, promises) };
  }

  /** Whether something wrote an item since the record of a page. One that is gone holds no text. */
  isWritten({ record }: ComparedPage, id: string): boolean {
    const item = this.#now.get(id);
    return (
      record !== undefined &&
      item !== undefined &&
      isWrittenSince(record, item, this.#source.last.written)
    );
  }

  /** Keeps the items that take a change of the file, and that something wrote since. */
  async keepWritten(page: ComparedPage, steps: readonly SidesStep[]): Promise<void> {
    const items = steps
      .filter(({ isAlike, takes }) => !isAlike && takes === 'file')
      .flatMap((step) => itemsAt(page, step.project));
    for (const id of new Set(items)) {
      if (this.isWritten(page, id)) {
        this.written.push({ file: page.file, item: await this.#itemOf(id) });
      }
    }
  }

  /** The side that a place takes: the person's answer, or the project's text with none. */
  async sideOf(
    { file }: ComparedPage,
    texts: Pick<SideQuestion, 'project' | 'inFile' | 'sides' | 'cause'>,
    itemId: string,
  ): Promise<SideTaken> {
    const nth = this.questions.filter((each) => each.file === file).length;
    const id = sealOf([file, texts.project, texts.inFile, nth]).slice(0, ID_LENGTH);
    const item = await this.#itemOf(itemId);
    const question: SideQuestion = { id, file, item, ...texts };
    const { answers = new Map(), picksSide } = this.#source;
    const taken = answerTo(question, answers) ?? (await picksSide?.(question));
    this.questions.push(taken === undefined ? question : { ...question, taken });
    return taken ?? 'project';
  }
}

/**
 * The text that a page comes in with, or none where the page takes each change of its file.
 *
 * @param page - The page in both versions.
 * @param steps - Its stretches, once each that nothing proves asks.
 * @param asker - Asks of those, and holds each question.
 */
export async function takenPage(
  page: ComparedPage,
  { front: first, steps }: PageSteps,
  asker: SidesAsker,
): Promise<{ text: string; isBehind: boolean } | undefined> {
  const { versions, fronts, isInLines } = page;
  await asker.keepWritten(page, [first, ...steps]);
  const front =
    first.takes === 'asks'
      ? await asker.sideOf(
          page,
          {
            project: fronts.project,
            inFile: fronts.file,
            sides: ['project', 'file'],
            cause: first.cause,
          },
          page.items.first,
        )
      : first.takes;
  const sides = new Map<SidesStep, SideTaken>();
  for (const step of steps.filter(({ takes }) => takes === 'asks')) {
    const { project, file, cause } = step;
    const texts = {
      project: textAt(versions.project, project),
      inFile: textAt(versions.file, file),
      sides: sidesOf(page, step),
      cause,
    };
    // A person answers one question at a time.
    sides.set(
      step,
      await asker.sideOf(page, texts, page.items.ofParts[project.start] ?? page.items.last),
    );
  }
  const takesFile =
    front === 'file' && steps.every((step) => step.takes === 'file' || sides.get(step) === 'file');
  if (takesFile) {
    return undefined;
  }
  const top = front === 'file' ? fronts.file : fronts.project;
  return {
    text: pageOf(versions, steps, (step) => sides.get(step)!, top, isInLines),
    isBehind: [first, ...steps].some(({ takes }) => takes === 'project'),
  };
}
