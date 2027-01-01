/**
 * The changes to the project's rows of the metadata block, run back onto the rows of the Metadata
 * tab. Each row writes one entry, its key and its value. A changed entry changes its row, and one
 * that moved moves its row. One that went takes its row out, and one that came puts a row in.
 */
import type { ScrivenerModel } from '../project/model.ts';
import { readMetadataEntry } from '../project/metadata.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompiledChange, CompiledPart } from './compiled-changes.ts';
import type { MetadataBack } from './change-set.ts';
import { projectMetadata } from './compile-settings.ts';
import type { MetadataValue } from './compile-xml.ts';
import { textReasons } from './no-map-back.ts';
import type { NoMapBack } from './no-map-back.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import { isFenced, keyAs, metadataPlace } from './metadata-place.ts';
import { explained } from './recompile.ts';
import type { Committed, ReadFile } from './recompile.ts';
import { foundNow, foundText, keptWords } from './text-steps-back.ts';

/** A change to a row of the project's metadata. */
type RowChange = CompiledChange & { part: Extract<CompiledPart, { kind: 'metadata' }> };

/** Whether a change is to a row of the project's metadata. */
const isRow = (change: CompiledChange): change is RowChange => change.part.kind === 'metadata';

/** An entry of the block: its key, then its value, which can have more lines than one. */
const ENTRY = /^([^:]*):[ \t]*([\s\S]*)$/;

/** What starts a comment in the block, which is no row. */
const COMMENT = '#';

/** An entry's key and value, or none for a line with no key. */
function pairOf(entry: string) {
  const [, key, value] = ENTRY.exec(entry) ?? [];
  return key === undefined ? undefined : { key, value: value! };
}

/** How many placeholders a value holds. */
const placeholdersIn = (value: string) =>
  readPlaceholders(value).filter(({ kind }) => kind === 'placeholder').length;

/** What a change does to the rows. */
interface RowEdit {
  /** The place of the row at the last commit, from 0. None for one that came. */
  row?: number;
  /** The row that the change gives. None for one that went. */
  now?: MetadataValue;
  /** The row at the last commit that the row goes after, or -1 to go first. None to stay. */
  after?: number;
}

/** The lines of a changed entry, without the spaces that end them. */
const entryText = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n');

/** The last row at the last commit that the compile wrote before a place, or -1. */
const rowBefore = (marked: BoundText, at: number) =>
  Math.max(
    -1,
    ...marked.marks
      .filter(ofKind('metadata-row'))
      .filter(({ start }) => start < at)
      .map(({ row }) => row),
  );

/** The edit that a change to a row's entry gives, or why it cannot map back. */
function editOf(
  rows: readonly MetadataValue[],
  { marked }: ReadFile,
  markdown: string,
  { part, was, now, at }: RowChange,
): RowEdit | NoMapBack[] {
  const { row } = part;
  const after = at === undefined ? {} : { after: rowBefore(marked, at) };
  if (now === undefined) {
    return { row };
  }
  const text = entryText(markdown.slice(now.start, now.end));
  const held = was === undefined ? undefined : rows[row]!;
  if (text.includes('\n') && held?.value.includes('\n') !== true) {
    return [{ reason: 'metadata-lines' }];
  }
  if (was === undefined) {
    const came = text.startsWith(COMMENT) ? undefined : pairOf(text);
    return came === undefined ? [{ reason: 'metadata-line' }] : { now: came, ...after };
  }
  const said = pairOf(foundNow(marked, was, text));
  if (said === undefined) {
    return [{ reason: 'metadata-line' }];
  }
  const old = pairOf(foundText(marked, was))!;
  const value = keptWords(entryText(old.value), held!.value, said.value);
  if (placeholdersIn(value) < placeholdersIn(held!.value)) {
    return [{ reason: 'metadata-placeholder', key: held!.key, value: held!.value }];
  }
  const key = said.key === old.key ? held!.key : said.key;
  return { row, now: { ...held!, key, value }, ...after };
}

/** The rows at the last commit with edits made. */
function withEdits(rows: readonly MetadataValue[], edits: readonly RowEdit[]): MetadataValue[] {
  const goesAfter = (place: number) =>
    edits.flatMap(({ after, now }) => (after === place && now !== undefined ? [now] : []));
  return [
    ...goesAfter(-1),
    ...rows.flatMap((row, at) => {
      const edit = edits.find((each) => each.row === at);
      const stays = edit === undefined || (edit.after === undefined && edit.now !== undefined);
      return [...(stays ? [edit?.now ?? row] : []), ...goesAfter(at)];
    }),
  ];
}

/** A model whose compile settings hold these rows of metadata. */
const withRows = (model: ScrivenerModel, rows: readonly MetadataValue[]): ScrivenerModel => ({
  ...model,
  settings: { ...model.settings, metadata: rows.map(readMetadataEntry) },
});

/** Whether two rows have one key, as the block's syntax writes it. */
type SameKey = (a: MetadataValue, b: MetadataValue) => boolean;

/** The project's rows now, beside those at the last commit. */
interface Sides {
  was: readonly MetadataValue[];
  ours: readonly MetadataValue[];
  sameKey: SameKey;
}

/** Whether two rows say the same, with their keys as the block's syntax writes them. */
const same = (a: MetadataValue, b: MetadataValue | undefined, sameKey: SameKey) =>
  b !== undefined && sameKey(a, b) && a.value === b.value;

/** The place in the project's rows now of a row at the last commit, or -1: it, or one by its key. */
function placeNow(held: MetadataValue, { ours, sameKey }: Sides): number {
  const kept = ours.findIndex((each) => same(each, held, sameKey));
  return kept === -1 ? ours.findIndex((each) => sameKey(each, held)) : kept;
}

/** The place now that a row goes after: the nearest row above that the project still has, or -1. */
function placeAfter(after: number, sides: Sides): number {
  const above = sides.was.slice(0, after + 1).map((held) => placeNow(held, sides));
  return above.findLast((place) => place !== -1) ?? -1;
}

/**
 * An edit of the rows at the last commit as one of the project's rows now. None where the project's
 * rows hold it already, and the row's key where the project changed the same row to another.
 */
function oursOf({ row, now, after }: RowEdit, sides: Sides): RowEdit | string | undefined {
  const { was, ours, sameKey } = sides;
  const goes = after === undefined ? {} : { after: placeAfter(after, sides) };
  if (row === undefined) {
    const isNew = (each: MetadataValue) => !was.some((old) => same(old, each, sameKey));
    const own = ours.find((each) => sameKey(each, now!) && isNew(each));
    if (own === undefined) {
      return { now: now!, ...goes };
    }
    return same(own, now, sameKey) ? undefined : own.key;
  }
  const held = was[row]!;
  const at = placeNow(held, sides);
  const own = ours[at];
  if (own === undefined) {
    return now === undefined ? undefined : held.key;
  }
  const moved = now !== undefined && same(now, held, sameKey);
  if (!same(own, held, sameKey) && !moved && !same(own, now, sameKey)) {
    return held.key;
  }
  return {
    row: at,
    ...(now && { now: moved || same(own, now, sameKey) ? own : { ...own, ...now } }),
    ...goes,
  };
}

/**
 * Each edit made on the project's rows now. Where the project changed the same row to another, its
 * row stays, and the key is a conflict.
 */
function merged(edits: readonly RowEdit[], sides: Sides): MetadataBack {
  const found = edits.map((edit) => oursOf(edit, sides));
  return {
    rows: withEdits(
      sides.ours,
      found.filter((each) => typeof each === 'object'),
    ),
    conflicts: found.filter((each) => typeof each === 'string'),
  };
}

/** What the changes to the metadata block come to. */
interface RowsBack {
  /** The project's metadata, where a change maps back to it. */
  metadata?: MetadataBack;
  /** Why each change that cannot map back cannot. */
  noMapBack: Map<CompiledChange, NoMapBack[]>;
}

/**
 * The project's metadata with the changes to its rows made, and why each change that cannot map
 * back cannot. The changes count where the compile, with them all made, writes the block as the
 * file holds it. Where it does not, each counts where the compile does with it alone.
 *
 * @param committed - The compile at the last commit.
 * @param project - The project now.
 * @param file - The compiled file, as the compile at the last commit wrote it.
 * @param markdown - The file's Markdown now.
 * @param changes - The file's changes.
 */
export async function metadataBack(
  committed: Committed,
  project: ScrivenerModel,
  file: ReadFile,
  markdown: string,
  changes: readonly CompiledChange[],
): Promise<RowsBack> {
  const noMapBack = new Map<CompiledChange, NoMapBack[]>();
  const was = projectMetadata(committed.model.project);
  const edits = new Map<CompiledChange, RowEdit>();
  // Rows that go to one place go there in the file's order.
  const rows = changes.filter(isRow).toSorted((a, b) => (a.now?.start ?? 0) - (b.now?.start ?? 0));
  for (const change of rows) {
    const edit = editOf(was, file, markdown, change);
    if (Array.isArray(edit)) {
      noMapBack.set(change, edit);
    } else {
      edits.set(change, edit);
    }
  }
  // A value runs through the text steps, as an item's text does. A key doesn't.
  const whyOtherwise = (change: CompiledChange): NoMapBack[] => {
    const { row, now } = edits.get(change)!;
    return now === undefined || (row !== undefined && was[row]!.value === now.value)
      ? [{ reason: 'metadata-otherwise' }]
      : textReasons(committed, file.marked, markdown, [change]);
  };
  // A compile with no rows writes no block, so where the file holds one, a row stays.
  const holdsBlock = metadataPlace(file.marked, markdown) !== undefined;
  const fits = async (own: readonly CompiledChange[]) => {
    const edited = withEdits(
      was,
      own.map((each) => edits.get(each)!),
    );
    if (edited.length === 0 && holdsBlock) {
      return false;
    }
    const model = withRows(committed.model, edited);
    return (await explained(committed, file, markdown, model, own, own)) !== undefined;
  };
  let kept = [...edits.keys()];
  if (kept.length > 0 && !(await fits(kept))) {
    const alone: CompiledChange[] = [];
    for (const change of kept) {
      if (kept.length > 1 && (await fits([change]))) {
        alone.push(change);
      }
    }
    const together = alone.length > 0 && (await fits(alone)) ? alone : [];
    for (const change of kept.filter((each) => !together.includes(each))) {
      noMapBack.set(change, whyOtherwise(change));
    }
    kept = together;
  }
  if (kept.length === 0) {
    return { noMapBack };
  }
  const fenced = isFenced(file.marked);
  const sides: Sides = {
    was,
    ours: projectMetadata(project.project),
    sameKey: (a, b) => keyAs(a.key, fenced) === keyAs(b.key, fenced),
  };
  return {
    metadata: merged(
      kept.map((each) => edits.get(each)!),
      sides,
    ),
    noMapBack,
  };
}
