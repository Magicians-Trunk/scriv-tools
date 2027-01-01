/**
 * The compiled files that differ, each with its changes and the text of each before and after, for a
 * screen that shows them. Each line has the words that the drift report prints of the same change.
 */
import * as path from 'pathe';
import type { UncompiledChange } from '../compile/change-set.ts';
import { commentMoveLine, commentOutLine } from '../compile/comment-out.ts';
import { ownerOf } from '../compile/compiled-changes.ts';
import type { BlockPlace, CompiledPart } from '../compile/compiled-changes.ts';
import { driftLines } from '../compile/drift-lines.ts';
import { fixed } from '../compile/drift-report.ts';
import type { DriftFile, DriftReport } from '../compile/drift-report.ts';
import { adaptiveTitleAsync, indexBinder } from '../project/project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { MarkOf } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { firstPast } from '../rtf/mark-index.ts';
import { cannotComeIn, togetherIn, whyFilesStay, wholeChanges } from './file-ties.ts';
import type { ChangesTogether, WholeFileChange } from './file-ties.ts';
import { choicesAt, shownChoices } from './shown-choices.ts';
import type { ShownChoice } from './shown-choices.ts';
import { toolFileLine } from './read-uncompile.ts';
import type { WaitingChanges } from './uncompile-changes.ts';

/** An item that a line is about. */
export interface ChangedItem {
  /** Its binder ID. */
  id: string;
  /** Its title in the project, or at the last commit where the project no longer holds it. */
  title: string;
}

/** Where a text stands in the text of its item, at the last commit. */
export interface PlaceInItem {
  /** The item's paragraph that it starts in, from 0. */
  paragraph: number;
  /** The end of the paragraph with words before it. Empty where none is. */
  previous: string;
  /** The start of the paragraph with words after it. Empty where none is. */
  next: string;
}

/** One change to a compiled file, for a screen. */
export interface ShownChange {
  /** Names the change. It stays the same while the changes of the other parts come and go. */
  key: string;
  /** What it is and where it maps, or why it stays out, as the command prints it after the file. */
  words: string;
  /** The part of the project that it belongs to. */
  part: CompiledPart['kind'];
  /** The text that the last commit's compile wrote. None for a text that came. */
  before?: string;
  /** The text that the file has. None for a text that went. */
  after?: string;
  /** Where the text from before stands in its item, for a change to an item's own text. */
  place?: PlaceInItem;
  /** The item that it belongs to, where it belongs to one. A new document is no item yet. */
  item?: ChangedItem;
  /** Where it maps, as the drift report has it. */
  maps: DriftReport['changes'][number]['maps'];
  /** The title of the new document that it makes. */
  newTitle?: string;
  /** Why it cannot map back, where it can't. */
  why?: string;
  /** What the project holds otherwise than the file, where the change comes in and that is so. */
  otherwise?: string;
}

/** What a line about a file that moved or went says, for a screen that has words of its own. */
export interface LineFacts {
  /** The file moved, or went, or an item of a moved file takes its new path. */
  kind: 'moved' | 'gone' | 'path';
  /** The TargetFile that the item takes. None for one that keeps its own. */
  targetFile?: string;
  /** Why it can't map back, where it can't. */
  why?: string;
}

/** A line of a file, beside its changes. */
export interface ShownLine {
  /** What the line says, as the command prints it. */
  words: string;
  /** The path that the command prints before the words: for a move, the one that the file had. */
  of?: string;
  /** The items that it is about, for a file that moved or went. */
  items?: ChangedItem[];
  /** What it says, for a file that moved or went. */
  facts?: LineFacts;
  /** The text of the file, for one that is new. */
  after?: string;
}

/** A compiled file that differs, for a screen. */
export interface ChangedFile {
  /** Its path now, or at the last commit for one that went. */
  file: string;
  /** Where it moved from, for a file that git shows as moved. */
  from?: string;
  /** Each change to its text. Empty for a file that changed only as a whole. */
  changes: ShownChange[];
  /** What else there is to know of the file, such as that it is new, or that it went. */
  lines: ShownLine[];
  /** What the person has to decide of its changes. */
  choices: ShownChoice[];
  /** What the file does as a whole, for one that moved, came or went. */
  whole?: WholeFileChange;
  /** Its changes that can't part. */
  together: ChangesTogether[];
}

/** What a look found, with the fixes that are picked. */
export interface LookChanges extends WaitingChanges {
  /** The IDs of the picked fixes. None by default. */
  picked?: ReadonlySet<string>;
}

/** How much of a paragraph tells it from another, in characters. */
const TELLING = 200;

/** A report of nothing, which one part of a report goes in to give its lines. */
export const NOTHING: DriftReport = {
  changes: [],
  conflicts: [],
  moved: [],
  newFiles: [],
  gone: [],
  trashed: [],
};

/** The changes of a file, with the blocks of one new document together. */
function inOnes(changes: readonly UncompiledChange[]): UncompiledChange[][] {
  const made = new Map<number, UncompiledChange[]>();
  return changes.flatMap((change) => {
    const { document } = change;
    const before = document === undefined ? undefined : made.get(document);
    if (before !== undefined) {
      before.push(change);
      return [];
    }
    const one = [change];
    if (document !== undefined) {
      made.set(document, one);
    }
    return [one];
  });
}

/** A change of the report, with the name that a screen has for it and its blocks in the file. */
export interface NamedChange {
  key: string;
  change: DriftReport['changes'][number];
  blocks: readonly UncompiledChange[];
}

/** Each change of the report, in its order. */
export function namedChanges({
  from,
  set,
  fixes,
  report,
}: Pick<LookChanges, 'from' | 'set' | 'fixes' | 'report'>): NamedChange[] {
  // The report has one change for each new document too, in the same order.
  const blocks = set.files.flatMap(({ changes }) =>
    inOnes(changes.map((change) => fixed(set, change, fixes))),
  );
  const counts = new Map<string, number>();
  return report.changes.map((change, at) => {
    const { file, part, item, key: row } = change;
    const inOutput = path.relative(from.given.output, file);
    const about = JSON.stringify([inOutput, part, item ?? row]);
    const count = counts.get(about) ?? 0;
    counts.set(about, count + 1);
    return { key: `${about}${count}`, change, blocks: blocks[at]! };
  });
}

/** The text at some places, with an empty line between two blocks. None at no place. */
function textAt(
  text: string | undefined,
  places: readonly (BlockPlace | undefined)[],
): string | undefined {
  const blocks = places.filter((place) => place !== undefined);
  return text === undefined || blocks.length === 0
    ? undefined
    : blocks.map(({ start, end }) => text.slice(start, end)).join('\n\n');
}

/** Gives where a block of an item's text stands in it. The block starts in a paragraph of the item. */
function placesIn({ text, marks }: BoundText) {
  const paragraphs = Map.groupBy(
    marks.filter(ofKind('source')).toSorted((one, other) => one.start - other.start),
    ({ item }) => item,
  );
  const words = ({ start, end }: MarkOf<'source'>) => text.slice(start, end).trim();
  return ({ start, end }: BlockPlace, item: string): PlaceInItem => {
    const own = paragraphs.get(item)!;
    const at = firstPast(own.length - 1, (each) => own[each]!.end > start);
    const after = firstPast(own.length, (each) => own[each]!.start >= end);
    let before = at - 1;
    while (before > 0 && words(own[before]!) === '') {
      before -= 1;
    }
    let next = after;
    while (next < own.length - 1 && words(own[next]!) === '') {
      next += 1;
    }
    const said = (mark: MarkOf<'source'> | undefined) => (mark === undefined ? '' : words(mark));
    return {
      paragraph: own[at]!.paragraph,
      previous: said(own[before]).slice(-TELLING),
      next: said(own[next]).slice(0, TELLING),
    };
  };
}

/** Gives an item by its title in the project, or at the last commit where the project lacks it. */
function itemsOf({ model, committed }: Record<'model' | 'committed', ScrivenerModel>) {
  const [now, was] = [model, committed].map(({ project, documents }) => ({
    byId: indexBinder(project.binder).byId,
    documents: documents.promises,
  }));
  return async (id: string): Promise<ChangedItem> => {
    const { byId, documents } = now!.byId.has(id) ? now! : was!;
    return { id, title: await adaptiveTitleAsync(byId.get(id)!, documents) };
  };
}

/** A line of a file, without the file that it can start with. */
function ofFile(file: string, line: string): ShownLine {
  const start = `${file}: `;
  return line.startsWith(start) ? { words: line.slice(start.length), of: file } : { words: line };
}

/** The lines of a look, each by the file that a screen shows it at. */
class LinesByFile {
  readonly #lines = new Map<string, ShownLine[]>();

  /** Puts a line at a file. It can start with the file's path at the last commit. */
  say(at: string, line: string, more: Partial<ShownLine> = {}, file = at) {
    this.#lines.set(at, [...this.of(at), { ...ofFile(file, line), ...more }]);
  }

  of(file: string): ShownLine[] {
    return this.#lines.get(file) ?? [];
  }
}

/** What the lines of a look go by. */
interface Shows {
  found: LookChanges;
  /** The files that the screen shows, by their paths, in order. */
  files: readonly string[];
  /** Gives the lines that the command prints of a part of the report. */
  print: (part: Partial<DriftReport>) => Promise<string[]>;
  itemOf: (id: string) => Promise<ChangedItem>;
}

/** What a line says of a file that moved or went, or of its item, with why it can't map back. */
const factsOf = (
  kind: LineFacts['kind'],
  { reasons, targetFile }: { reasons?: string[]; targetFile?: string },
): LineFacts => ({
  kind,
  ...(targetFile === undefined ? {} : { targetFile }),
  ...(reasons === undefined ? {} : { why: reasons.join(' ') }),
});

/** The items of a file that moved or went. */
const itemsIn = async ({ itemOf }: Shows, { items }: DriftFile) =>
  await Promise.all(items.map(({ item }) => itemOf(item)));

/** Puts the lines of the files that moved, came and went at them, with their items and texts. */
async function sayFiles(shows: Shows, lines: LinesByFile) {
  const { report, from } = shows.found;
  for (const moved of report.moved) {
    const [first, ...own] = await shows.print({ moved: [moved] });
    lines.say(moved.file, first!, { facts: factsOf('moved', moved) }, moved.from);
    for (const [at, item] of (await itemsIn(shows, moved)).entries()) {
      const facts = factsOf('path', moved.items[at]!);
      lines.say(moved.file, own[at]!, { items: [item], facts });
    }
  }
  const stays = whyFilesStay(shows.found);
  for (const [at, line] of (await shows.print({ newFiles: report.newFiles })).entries()) {
    const { file } = report.newFiles[at]!;
    // The report says where the items of the file come in, which is not so of one that stays out.
    const [first = line, ...rest] = (stays.get(file) ?? []).map((why) => cannotComeIn(file, why));
    lines.say(file, first, { after: (await from.input.read(file))! });
    rest.forEach((why) => lines.say(file, why));
  }
  for (const [at, line] of (await shows.print({ gone: report.gone })).entries()) {
    const gone = report.gone[at]!;
    const facts = factsOf('gone', gone);
    lines.say(gone.file, line, { items: await itemsIn(shows, gone), facts });
  }
}

/** Puts the lines about an item, a link, a comment or the metadata at the file that they are about. */
async function sayRest({ found, files, print }: Shows, lines: LinesByFile) {
  const { set, report } = found;
  const first = files[0]!;
  const byItem = new Map<string, string>();
  for (const { file, changes } of set.files) {
    for (const { part } of changes) {
      const owner = part.kind === 'metadata' ? part.kind : ownerOf(part);
      if (owner !== undefined && !byItem.has(owner)) {
        byItem.set(owner, file);
      }
    }
  }
  const isShown = new Set(files);
  const sayAt = (file: string | undefined, line: string) =>
    lines.say(file !== undefined && isShown.has(file) ? file : first, line);
  const { conflicts } = report;
  for (const [at, line] of (await print({ conflicts })).entries()) {
    sayAt(byItem.get(conflicts[at]!.item ?? 'metadata'), line);
  }
  const { linksLeft, linksOut, commentsMoved, commentsOut } = report;
  // The report leaves out the lines that wait for the person.
  const said = new Set([linksLeft, linksOut, commentsMoved, commentsOut].flat());
  const { wordLinks, commentMoves, commentsOut: out } = set;
  const about = [
    [wordLinks?.left, wordLinks?.out]
      .flat()
      .map((link) => link && { line: link.line, file: byItem.get(link.item) }),
    commentMoves?.map((move) => ({ line: commentMoveLine(move), file: move.from })),
    out?.map((each) => ({ line: commentOutLine(each), file: each.file })),
  ]
    .flat()
    .filter((each) => each !== undefined);
  for (const { line, file } of about.filter((each) => said.has(each.line))) {
    sayAt(file, line);
  }
}

/** The changes of each file, as a screen shows them. */
async function shownChanges({ found, print, itemOf }: Shows): Promise<Map<string, ShownChange[]>> {
  const { set, report } = found;
  const written = new Map(
    set.was.map(({ name, marked }) => [name, { text: marked.text, placeOf: placesIn(marked) }]),
  );
  const movedFrom = new Map(report.moved.map((each) => [each.file, each.from!]));
  const lines = await print({ changes: report.changes });
  const shown = new Map<string, ShownChange[]>();
  for (const [at, { key, change, blocks }] of namedChanges(found).entries()) {
    const { file, part, item, maps, title, reasons, otherwise } = change;
    const last = written.get(movedFrom.get(file) ?? file)!;
    const before = textAt(
      last.text,
      blocks.map(({ was }) => was),
    );
    const after = textAt(
      set.now.texts.get(file),
      blocks.map(({ now }) => now),
    );
    // A block that came, such as a new heading, has no place at the last commit.
    const was = blocks.find((block) => block.was !== undefined)?.was;
    const place = part === 'text' && was !== undefined ? last.placeOf(was, item!) : undefined;
    const one: ShownChange = {
      key,
      words: ofFile(file, lines[at]!).words,
      part,
      ...(before === undefined ? {} : { before }),
      ...(after === undefined ? {} : { after }),
      ...(place === undefined ? {} : { place }),
      ...(item === undefined || maps === 'document' ? {} : { item: await itemOf(item) }),
      maps,
      ...(title === undefined ? {} : { newTitle: title }),
      ...(reasons === undefined ? {} : { why: reasons.join(' ') }),
      ...(otherwise === undefined ? {} : { otherwise: otherwise.join(' ') }),
    };
    const others = shown.get(file);
    if (others === undefined) {
      shown.set(file, [one]);
    } else {
      others.push(one);
    }
  }
  return shown;
}

/**
 * The files that differ, each with its changes.
 *
 * @param found - What the uncompile found.
 * @param files - The files to give, by their paths, in order.
 * @param otherwise - The line of each file that the project then compiles otherwise than.
 */
export async function changedFiles(
  found: LookChanges,
  files: readonly string[],
  otherwise: ReadonlyMap<string, string>,
): Promise<ChangedFile[]> {
  if (files.length === 0) {
    return [];
  }
  const { from, report } = found;
  const { model, committed } = from.models;
  const print = async (part: Partial<DriftReport>) =>
    await driftLines({ ...NOTHING, ...part }, model.project.binder, model.documents.promises);
  const shows = { found, files, print, itemOf: itemsOf({ model, committed }) };
  const lines = new LinesByFile();
  await sayFiles(shows, lines);
  await sayRest(shows, lines);
  for (const file of from.toolFiles) {
    lines.say(file, toolFileLine(file));
  }
  for (const [file, line] of otherwise) {
    lines.say(file, line);
  }
  const changes = await shownChanges(shows);
  const movedFrom = new Map(report.moved.map((each) => [each.file, each.from!]));
  const named = namedChanges(found);
  const choices = choicesAt(shownChoices(found, named), files, named);
  const whole = await wholeChanges(found);
  const byFile = Map.groupBy(named, ({ change }) => change.file);
  const shown: ChangedFile[] = [];
  for (const file of files) {
    const was = movedFrom.get(file);
    const own = whole.get(file);
    shown.push({
      file,
      ...(was === undefined ? {} : { from: was }),
      changes: changes.get(file) ?? [],
      lines: lines.of(file),
      choices: choices.get(file) ?? [],
      ...(own === undefined ? {} : { whole: own }),
      together: await togetherIn(found, file, byFile.get(file) ?? []),
    });
  }
  return shown;
}
