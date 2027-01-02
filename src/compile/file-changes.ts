/**
 * The changes to one compiled file, and what they give the change set: the edit of each item, the
 * new documents, the metadata, and why each change that stays out does.
 */
import { stylesOfFile } from './file-styles.ts';
import type { ThereFile } from './there-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { ChangeSet, ItemBack, UncompiledChange } from './change-set.ts';
import type { MarkedFile } from './compile-files.ts';
import { compiledChanges, ofItem } from './compiled-changes.ts';
import { TABLE_END, takesTableEnd } from './table-end.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { alignedFile } from './file-sections.ts';
import { withDocuments, withoutItems } from './document-places.ts';
import { joinedNumbers, overlap } from './list-numbers.ts';
import { startsInFile } from './list-sections.ts';
import { goneSections } from './gone-sections.ts';
import type { GoneSections, OtherFile } from './gone-sections.ts';
import { binderIndex } from '../project/held-index.ts';
import type { SectionAnswer } from './section-fixes.ts';
import type { UnsureHeading } from './heading-rules.ts';
import { itemsBack } from './items-back.ts';
import { metadataBack } from './metadata-back.ts';
import { newDocuments } from './new-documents.ts';
import { shareStyles } from './style-reasons.ts';
import type { Places } from './new-documents.ts';
import { changesGaps, SPACING_REASON } from './list-reasons.ts';
import { layoutReasons } from './no-map-back.ts';
import type { NoMapBack } from './no-map-back.ts';
import { METADATA_KEY, sectionKey } from './other-halves.ts';
import { titlesIn } from './recompile.ts';
import type { Committed, NamedFile, ReadFile } from './recompile.ts';
import { moreApart, takingOf } from './refused-moves.ts';
import type { Apart } from './refused-moves.ts';
import { heldOut, sureDocuments } from './sure-documents.ts';
import type { Fresh } from './title-text-back.ts';
import type { LeftChange, OwnText } from './tool-words.ts';
import { unsureIn, unsureInto } from './uncompile-links.ts';
import { unsureBorders } from './unsure-places.ts';
import { changesInFront, sectionsOut, refusedBy } from './refused-changes.ts';

/** Where a change is in the compiled text, to order changes: where its block was, or where one came. */
const readingAt = ({ was, at }: CompiledChange) => was?.start ?? at!;

/**
 * The changes to what a layout writes, each with why it has no place in the project. The empty lines
 * between the items of a list are no text of an item either.
 */
const layoutChanges = (changes: CompiledChange[], marked: BoundText, markdown: string) =>
  changes.flatMap((change): { change: CompiledChange; reasons: NoMapBack[] }[] => {
    if (change.part.kind !== 'layout') {
      return [];
    }
    const reasons: NoMapBack[] = changesGaps(change, marked, markdown)
      ? [SPACING_REASON]
      : layoutReasons(change.part);
    return [{ change, reasons }];
  });

/**
 * Puts the changes to the metadata block into the change set, and each reason of one that cannot
 * map back into `noMapBack`.
 */
async function metadataInto(
  set: ChangeSet,
  noMapBack: Map<CompiledChange, NoMapBack[]>,
  ...block: Parameters<typeof metadataBack>
): Promise<void> {
  const rows = await metadataBack(...block);
  for (const [change, why] of rows.noMapBack) {
    noMapBack.set(change, why);
  }
  if (rows.metadata !== undefined) {
    // Only a compile to one file writes the block.
    set.metadata = rows.metadata;
  }
}

/** The last change to each item whose table the changes put at its end, and what to say of it. */
async function tablesSetApart(
  { documents }: ScrivenerModel,
  items: readonly ItemBack[],
  changes: readonly CompiledChange[],
): Promise<ReturnType<typeof joinedNumbers>> {
  const found: ReturnType<typeof joinedNumbers> = [];
  for (const { item, text } of items) {
    const now = changes.findLast((change) => change.now !== undefined && ofItem(change, item))?.now;
    if (
      text !== undefined &&
      now !== undefined &&
      takesTableEnd(text.document, await documents.promises.text(item))
    ) {
      found.push({ ...now, lines: [TABLE_END] });
    }
  }
  return found;
}

/** A change with why it cannot map back, or with the new document of the set that makes it. */
function outcome(
  change: CompiledChange,
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  first: number,
  documents: ReadonlyMap<CompiledChange, number>,
  joined: ReturnType<typeof joinedNumbers>,
  section: number | undefined,
): UncompiledChange {
  const made = documents.get(change);
  const reasons = made === undefined ? noMapBack.get(change) : undefined;
  if (reasons !== undefined) {
    return { ...change, noMapBack: reasons };
  }
  if (section !== undefined && made === undefined) {
    return { ...change, section };
  }
  const { now } = change;
  const otherwise =
    now === undefined
      ? []
      : joined.filter((place) => overlap(now, place)).flatMap(({ lines }) => lines);
  return {
    ...change,
    ...(made === undefined ? {} : { document: first + made }),
    ...(otherwise.length === 0 ? {} : { otherwise }),
  };
}

/**
 * Puts a file's changes into the change set, with those that `ownTexts` left out, each with why. A
 * file with neither has no place there.
 */
function leftInto(
  set: ChangeSet,
  file: string,
  left: readonly LeftChange[],
  changes: readonly UncompiledChange[],
  script?: string,
): void {
  const by = script === undefined ? {} : { script };
  if (changes.length === 0 && left.length === 0) {
    return;
  }
  const out = left.map(({ change, reasons }) => ({
    ...change,
    noMapBack: reasons.map((each) => (each.reason === 'tool-words' ? { ...each, ...by } : each)),
  }));
  for (const each of left.flatMap(({ reasons }) => reasons)) {
    if (each.reason === 'tool-words') {
      set.unsureWords.push({ file, tool: each.tool, now: each.now, ...by });
    }
  }
  unsureInto(set, changes.flatMap(({ noMapBack = [] }) => noMapBack).flatMap(unsureIn));
  set.files.push({
    file,
    changes: [...changes, ...out].toSorted((a, b) => readingAt(a) - readingAt(b)),
  });
}

/**
 * The new headings of a file that the person can say more of, in reading order. A new heading that
 * stays out can leave the pairs of the headings around it unsure, its own too. Then what the first
 * pass found of it counts.
 */
function headingsToAsk(
  first: ReadonlyMap<CompiledChange, UnsureHeading>,
  second: ReadonlyMap<CompiledChange, UnsureHeading>,
  changes: readonly CompiledChange[],
): UnsureHeading[] {
  const unsure = new Set(changes.filter((change) => change.unsure).map(({ now }) => now?.start));
  return [...[...first].filter(([{ now }]) => unsure.has(now!.start)), ...second]
    .toSorted(([a], [b]) => a.now!.start - b.now!.start)
    .map(([, heading]) => heading);
}

/** The line ends between two lines with words. */
const LINES = /\s*\n\s*/;

/** What to say of new text that can be the end of one item or the start of the next. */
function borderLines({ project }: ScrivenerModel, marked: BoundText, markdown: string) {
  const { byId } = binderIndex(project.binder);
  const named = (item: string) => `"${byId.get(item)?.title ?? ''}" [${item}]`;
  return unsureBorders(alignedFile(marked, markdown)).map(({ now, items: [above, below] }) => {
    const words = markdown.slice(now.start, now.end).split(LINES);
    const it = words.length === 1 ? 'it is' : 'they are';
    return {
      // The line goes with the first change there alone.
      start: now.start,
      end: now.start + 1,
      lines: [
        `${words.map((line) => `"${line.trim()}"`).join(', ')} can be the end of ${named(above)} or the start of ${named(below)}, and nothing there tells which. If ${it} in the wrong one, move ${words.length === 1 ? 'it' : 'them'} in the project.`,
      ],
    };
  });
}

/** Each place of a file that a line says more of, where its changes come in. */
const placesToName = async (
  model: ScrivenerModel,
  items: readonly ItemBack[],
  changes: readonly CompiledChange[],
  marked: BoundText,
  markdown: string,
) => [
  ...joinedNumbers(markdown, startsInFile(marked, markdown)),
  ...(await tablesSetApart(model, items, changes)),
  ...borderLines(model, marked, markdown),
];

/**
 * Puts the picked fixes of the sections that go in into the change set. Gives each change that
 * comes with them the place of its fix in the set's `sections`.
 */
function sectionsInto(
  set: ChangeSet,
  { changes, picked }: GoneSections,
  out: ReadonlyMap<CompiledChange, NoMapBack[]>,
): Map<CompiledChange, number> {
  const goesIn = [...changes].filter(([change]) => !out.has(change));
  const items = new Set(goesIn.flatMap(([, ids]) => ids));
  const first = set.sections.length;
  const fixes = picked.filter(({ item }) => items.has(item));
  set.sections.push(...fixes);
  return new Map(
    goesIn.map(([change, ids]) => [
      change,
      first + fixes.findIndex(({ item }) => ids.includes(item)),
    ]),
  );
}

/** Puts what a file's changes give into the change set. */
function foundInto(
  set: ChangeSet,
  found: Pick<ChangeSet, 'items' | 'ties' | 'unsureHeadings' | 'documents'> & {
    unsureMoves: Apart['unsure'];
  },
): void {
  set.items.push(...found.items);
  set.ties.push(...found.ties);
  set.unsureMoves.push(...found.unsureMoves);
  set.unsureHeadings.push(...found.unsureHeadings);
  set.documents.push(...found.documents);
}

/** What a compiled file holds now, and what the person says of it. */
type FileTexts = OwnText &
  Pick<NamedFile, 'links' | 'headings'> &
  Pick<ThereFile, 'notes'> & {
    now: string;
    script?: string | undefined;
    /** The fixes that the person picked for the sections that went. */
    sections: readonly SectionAnswer[];
    /** The other compiled files. */
    others: readonly OtherFile[];
  };

/** Keeps out the rows of the metadata where another half of a move with them stays out. */
function holdRows(
  { held }: Pick<Apart, 'held'>,
  changes: readonly CompiledChange[],
  noMapBack: Map<CompiledChange, NoMapBack[]>,
): boolean {
  const why = held.get(METADATA_KEY);
  if (why === undefined) {
    return false;
  }
  for (const change of changes.filter(({ part }) => part.kind === 'metadata')) {
    noMapBack.set(change, why);
  }
  return true;
}

/** The changes to a file at a first look, or none where it is as the compile wrote it. */
const changedAtFirst = (
  { marked }: MarkedFile,
  markdown: string,
  styles: Committed['styles'],
): CompiledChange[] =>
  marked.text === markdown ? [] : compiledChanges(marked, markdown, { first: true }, styles);

/**
 * The changes to one compiled file, and the edits and new documents they give. `markdown` is the
 * file now, without the words of the tools after Write, and `left` the changes it leaves out. Where
 * a footnote, or a paragraph with placeholders, moved between two items and only one half of the
 * move maps back, the changes run again with both halves refused, as `apart` gives them.
 */
export async function fileChanges(
  whole: Committed,
  project: ScrivenerModel,
  compiled: MarkedFile,
  texts: FileTexts,
  set: ChangeSet,
  apart: Apart,
): Promise<void> {
  const styles = await stylesOfFile(whole, compiled.name, texts.markdown);
  const committed = { ...whole, styles };
  const { now, notes, links, headings, markdown, left: leftOut } = texts;
  const firstPass = changedAtFirst(compiled, markdown, styles);
  if (firstPass.length === 0) {
    leftInto(set, now, leftOut, [], texts.script);
    return;
  }
  const file: NamedFile = { ...compiled, notes: notes(), links, headings, halves: apart.notes };
  const places: Places = new Map();
  const sure = await sureDocuments(committed, file, markdown, firstPass, places);
  const { placed, held, went } = sure;
  const shared = withDocuments(withoutItems(committed.model, went), placed, new Map());
  const titleAt =
    placed.length === 0 && went.size === 0
      ? undefined
      : await titlesIn(committed, shared, file.name);
  const taking = takingOf(firstPass, apart, markdown);
  const read: ReadFile = { ...file, reading: { titleAt, held }, ...taking };
  const changes = compiledChanges(file.marked, markdown, read.reading, styles);
  const sections = await goneSections(committed, read, now, markdown, went, changes, texts);
  // The new headings find their places, and are checked, in the project with the fix that
  // explains the file.
  const base = withoutItems(sections.model, new Set(heldOut(held)));
  const gone = new Set(sections.changes.keys());
  const fresh = await newDocuments(
    committed,
    base,
    project,
    read,
    now,
    markdown,
    changes,
    places,
    gone,
  );
  const inFront = changesInFront(file.notes.inFront, markdown, changes);
  const sectionOut = sectionsOut(sections, project, apart.held.get(sectionKey(now)));
  const noMapBack = refusedBy(sectionOut, fresh, changes, inFront, file.marked, markdown);
  const kept = changes.filter(
    (change) => !fresh.made.has(change) && !noMapBack.has(change) && !gone.has(change),
  );
  const rest = [...kept, ...fresh.moved].toSorted((a, b) => readingAt(a) - readingAt(b));
  const left: Fresh = { split: new Set(fresh.moved), model: fresh.model, changes };
  for (const { change, reasons } of layoutChanges(rest, read.marked, markdown)) {
    noMapBack.set(change, reasons);
  }
  const first = set.documents.length;
  const { items, ties } = await itemsBack(
    { committed, project, file: read, now, markdown },
    rest,
    left,
    noMapBack,
    { documents: fresh.documents, first, ties: set.ties.length },
  );
  const more = moreApart(committed, apart, read, now, markdown, changes, noMapBack, fresh);
  if (more !== undefined) {
    await fileChanges(committed, project, compiled, texts, set, more);
    return;
  }
  if (!holdRows(apart, rest, noMapBack)) {
    await metadataInto(set, noMapBack, committed, project, read, markdown, rest);
  }
  shareStyles(changes, markdown, noMapBack);
  const sectionOf = sectionsInto(set, sections, sectionOut);
  const { documents } = fresh;
  const unsureHeadings = headingsToAsk(sure.unsureHeadings, fresh.unsureHeadings, changes);
  foundInto(set, { items, ties, unsureMoves: apart.unsure, unsureHeadings, documents });
  const otherwise = await placesToName(committed.model, items, changes, file.marked, markdown);
  leftInto(
    set,
    now,
    leftOut,
    changes.map((change) =>
      outcome(change, noMapBack, first, fresh.made, otherwise, sectionOf.get(change)),
    ),
    texts.script,
  );
}
