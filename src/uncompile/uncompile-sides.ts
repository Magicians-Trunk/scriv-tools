/**
 * The files of an uncompile by what the record has of them. An uncompile compares each file with the last
 * commit. A compile since then can have written the text that differs, and the project can have another
 * text again. So a place that is as the record has it reads as the commit has it: the file has no change
 * there. A place where the record can't prove what the project had is a question.
 */
import * as path from 'pathe';
import { targetFileField } from '../compile/target-file.ts';
import { markedFiles } from '../compile/compile-files.ts';
import { writingOf } from '../markdown/compile-writing.ts';
import { markdownText } from '../markdown/markdown-files.ts';
import { comparedSides } from '../both-sides/compared-sides.ts';
import type { SidesStep } from '../both-sides/compared-sides.ts';
import { withEnd } from '../both-sides/settled-sides.ts';
import type { SidesSource, WrittenItem } from '../both-sides/settled-sides.ts';
import type { SideQuestion } from '../both-sides/side-questions.ts';
import {
  causeOf,
  frontStep,
  itemsAt,
  pageItems,
  SidesAsker,
  takenPage,
} from '../both-sides/sides-asker.ts';
import type { CausedStep, ComparedPage, PageItems, PageSteps } from '../both-sides/sides-asker.ts';
import { frontIn, partHashes, sharedParts } from '../both-sides/text-parts.ts';
import type { TextPart } from '../both-sides/text-parts.ts';
import { isUnsure } from '../both-sides/text-records.ts';
import type { TextRecord, TextRecords } from '../both-sides/text-records.ts';
import { writtenTexts } from './compile-check.ts';
import type { UncompileRead } from './read-uncompile.ts';

/** What says which side of each file changed since the record. */
export interface UncompileSides extends Pick<SidesSource, 'answers' | 'picksSide'> {
  /** The files as they last came in or went out, by their paths from the output folder. */
  last: TextRecords;
}

/** What an uncompile reads by the record. */
export interface ReadBySides {
  read: UncompileRead;
  /** Each place that nothing proves, with the side that the person chose. */
  questions: SideQuestion[];
  /** Each item that takes a change of a file, and that something wrote since the record. */
  written: WrittenItem[];
}

/** A page as the last commit and the file have it, with what the project did to it since the commit. */
interface CommittedPage extends ComparedPage {
  record: TextRecord;
  /** Whether the project has a part of the commit in another way now. */
  isChanged: (part: TextPart) => boolean;
  /** The items that the project changed since the commit. */
  changed: ReadonlySet<string>;
}

/** What each compile of a page wrote, before the tools after Write. */
interface WrittenPage {
  marked: Parameters<typeof pageItems>[0];
  committed: string;
  now: string;
}

/** The parts of the commit that the project no longer has as they were, and the items that hold them. */
function changedSince(name: string, { marked, committed, now }: WrittenPage, isPlain: boolean) {
  const { versions } = sharedParts(name, { project: committed, file: now }, undefined, isPlain);
  const { ofParts } = pageItems(marked, versions.project.parts);
  const held = partHashes(name, now, isPlain);
  const itemOf = new Map(versions.project.parts.map(({ hash }, at) => [hash, ofParts[at]!]));
  const gone = versions.project.parts.filter(({ hash }) => !held.has(hash));
  return {
    itemOf,
    isChanged: ({ hash }: TextPart) => itemOf.has(hash) && !held.has(hash),
    changed: new Set(gone.map(({ hash }) => itemOf.get(hash)!)),
  };
}

/** The item of each part of a page. A part that a tool wrote after Write is of the item above it. */
function itemsOf(
  parts: readonly TextPart[],
  itemOf: ReadonlyMap<string, string>,
  marked: WrittenPage['marked'],
): PageItems {
  const { first, last } = pageItems(marked, []);
  let above = first;
  const ofParts = parts.map(({ hash }) => (above = itemOf.get(hash) ?? above));
  return { ofParts, first, last };
}

/**
 * The stretches of a page. `project` stands for the text of the commit. The uncompile takes the text of the
 * file where the stretch says so, and compares it with the project by itself. It would take it with no
 * word where the project has the text of the commit. So such a place asks where the record does not prove
 * that the project had this text all along.
 */
function provenSteps(page: CommittedPage, asker: SidesAsker): PageSteps {
  const { record, versions, was, isChanged, changed } = page;
  const proven = (step: SidesStep, parts: readonly TextPart[], items: string[]): CausedStep => {
    const cause = causeOf(page, step);
    const isCompared = parts.some(isChanged);
    if (step.isAlike || (step.takes === 'project' && record.unsure === undefined)) {
      return { ...step, cause };
    }
    // A commit that changed both sides is newer than the record, so the uncompile goes by the commit.
    const isCommitted = record.unsure !== 'all' && items.some((id) => isUnsure(record, id));
    if (isCompared || isCommitted) {
      return { ...step, takes: 'file', cause };
    }
    if (record.unsure === 'all') {
      return { ...step, takes: 'asks', cause: 'unknown' };
    }
    const isBack = items.some((id) => !changed.has(id) && asker.isWritten(page, id));
    return step.takes === 'file' && isBack
      ? { ...step, takes: 'asks', cause: 'written' }
      : { ...step, cause };
  };
  return {
    front: proven(frontStep(page), [], [page.items.first]),
    steps: comparedSides(versions.project, versions.file, was).map((step) =>
      proven(
        step,
        versions.project.parts.slice(step.project.start, step.project.end),
        itemsAt(page, step.project),
      ),
    ),
  };
}

/**
 * What an uncompile reads, by the record of its files. A file that the record does not have reads as it is,
 * and so does one that moved, is new or went.
 *
 * @param read - What `readUncompile` read.
 * @param sides - The record, with the answers of the person.
 */
export async function readBySides(
  read: UncompileRead,
  { last, ...asking }: UncompileSides,
): Promise<ReadBySides> {
  const { input, models, given } = read;
  const { committed, model, options } = models;
  const field = committed.order?.source?.field ?? targetFileField(committed.project);
  const names = Object.keys(last.files).filter((name) =>
    models.written.has(path.join(given.output, name)),
  );
  if (field === undefined || names.length === 0) {
    return { read, questions: [], written: [] };
  }
  const writing = await writingOf(committed);
  const now = await writtenTexts(model, given.output, options);
  const marked = new Map(
    (await markedFiles(committed, field, options)).map((each) => [each.name, each.marked]),
  );
  const asker = new SidesAsker({ model: committed, last, ...asking }, model);
  const texts = new Map<string, string>();
  for (const name of names) {
    const full = path.join(given.output, name);
    const before = models.written.get(full)!;
    // With no tool after Write, the uncompile compares with the text of Write.
    const base = input.base?.(full) ?? before;
    const [inFile, marks] = [await input.read(full), marked.get(name)];
    if (inFile === undefined || marks === undefined || inFile === base) {
      continue;
    }
    const pages = { project: markdownText(base), file: markdownText(inFile) };
    const written = {
      marked: marks,
      committed: markdownText(before),
      now: markdownText(now.get(full) ?? ''),
    };
    const isPlain = writing.straightQuotes;
    const { itemOf, ...since } = changedSince(name, written, isPlain);
    const record = last.files[name]!;
    const shared = sharedParts(name, pages, record.text, isPlain);
    const page: CommittedPage = {
      file: name,
      ...shared,
      ...since,
      fronts: { project: withEnd(frontIn(pages.project)), file: withEnd(frontIn(pages.file)) },
      isInLines: writing.ownLines(undefined),
      items: itemsOf(shared.versions.project.parts, itemOf, marks),
      record,
    };
    const taken = await takenPage(page, provenSteps(page, asker), asker);
    if (taken !== undefined) {
      texts.set(full, taken.text);
    }
  }
  return {
    read:
      texts.size === 0
        ? read
        : {
            ...read,
            input: { ...input, read: async (file) => texts.get(file) ?? input.read(file) },
            readsDisk: input.read,
          },
    questions: asker.questions,
    written: asker.written,
  };
}
