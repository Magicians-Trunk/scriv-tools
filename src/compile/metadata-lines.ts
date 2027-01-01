/**
 * The changes to the metadata block of a compiled file. The block is no Markdown, so it reads as
 * entries: a key with its value, over one line or more. Two entries are one where their keys are
 * the same, or else where their values are, so an entry that moved or took another key stays the
 * one that it was. Each belongs to what wrote it: a row of the project's metadata, a line of the
 * metadata document, or the format.
 */
import { alignParagraphs } from '../compare/align.ts';
import type { AlignedLine } from '../compare/align.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace, CompiledChange, CompiledPart } from './compiled-changes.ts';
import {
  innerLines,
  isFenced,
  keyAs,
  keyedLine,
  linesOf,
  metadataEnd,
  metadataPlace,
  wentWhole,
} from './metadata-place.ts';
import type { TextLine } from './metadata-place.ts';
import { BLANK_LINE } from './section-layout.ts';

/** An entry of the block, with the lines that it is on. */
interface Entry extends BlockPlace {
  /** Its lines, each without the spaces that end it. */
  text: string;
  /** Its key, as the syntax writes it. None for a line with no key. */
  key?: string;
  /** The value on its first line. */
  value: string;
  /** Its first line's place among the block's lines. */
  line: number;
}

/** An entry of the block that the compile wrote, and what wrote it. */
interface OldEntry extends Entry {
  part: CompiledPart;
}

/** A line that goes on with the entry above it: it starts with spaces, or is an item of a list. */
const GOES_ON = /^(?:\s|-\s)/;

/** Lines side by side as an entry. */
function entryOf(lines: readonly TextLine[], line: number, fenced: boolean): Entry {
  const first = lines[0]!;
  const pair = keyedLine(first.text);
  return {
    start: first.start,
    end: lines.at(-1)!.end,
    text: lines.map(({ text }) => text).join('\n'),
    ...(pair === undefined ? {} : { key: keyAs(pair.key, fenced) }),
    value: pair?.value ?? '',
    line,
  };
}

/** The entry's key as the block has it, or its whole first line where it has none. */
const namedBy = (text: string) => keyedLine(text.split('\n', 1)[0]!)?.key ?? text;

/** The entries that the compile wrote: a row's lines as one, and each other line on its own. */
function oldEntries(compiled: BoundText, lines: readonly TextLine[], fenced: boolean): OldEntry[] {
  const rows = compiled.marks.filter(ofKind('metadata-row'));
  const sources = compiled.marks.filter(ofKind('source'));
  return lines.flatMap((line, at): OldEntry[] => {
    const here = (mark: BlockPlace) => mark.start < line.end && line.start < mark.end;
    const row = rows.find(here);
    if (line.text === '' || (row !== undefined && row.start < line.start)) {
      return [];
    }
    if (row === undefined) {
      const source = sources.find(here);
      const part: CompiledPart =
        source === undefined
          ? { kind: 'layout', from: 'metadata' }
          : { kind: 'text', item: source.item };
      return [{ ...entryOf([line], at, fenced), part }];
    }
    const own = lines.filter(({ start }) => row.start <= start && start < row.end);
    const entry = entryOf(own, at, fenced);
    return [{ ...entry, part: { kind: 'metadata', row: row.row, key: namedBy(entry.text) } }];
  });
}

/** What each line of the changed block was, by its place: the old line it pairs with, if any. */
function linePairs(was: readonly TextLine[], now: readonly TextLine[]): Map<number, number> {
  const lines = alignParagraphs(
    was.map(({ text }) => text),
    now.map(({ text }) => text),
  );
  return new Map(
    lines.flatMap((line) =>
      line.was === undefined || line.now === undefined ? [] : [[line.now, line.was] as const],
    ),
  );
}

/**
 * The entries of the changed block. A line goes on with the entry above it where it reads so, or
 * where it stands for a later line of a row that had more than one.
 */
function newEntries(
  old: readonly OldEntry[],
  lines: readonly TextLine[],
  pairs: ReadonlyMap<number, number>,
  fenced: boolean,
): Entry[] {
  const rowOf = (line: number) => old.findLast((entry) => entry.line <= line);
  const groups: { at: number; lines: TextLine[]; was: OldEntry | undefined }[] = [];
  for (const [at, line] of lines.entries()) {
    if (line.text === '') {
      continue;
    }
    const open = groups.at(-1);
    const paired = pairs.get(at);
    const entry = paired === undefined ? undefined : rowOf(paired);
    const later = entry !== undefined && entry.line !== paired! && open?.was === entry;
    // A row of more lines than one keeps a line that came in the place of one that went, but not a
    // key with lines of its own, such as a list.
    const heads = keyedLine(line.text) !== undefined && GOES_ON.test(lines[at + 1]?.text ?? '');
    const length = open?.was?.text.split('\n').length ?? 1;
    const replaces =
      paired === undefined &&
      open !== undefined &&
      open.lines.length < length &&
      !open.lines.at(-1)!.spaced &&
      !heads;
    const ofDocument = open?.was?.part.kind === 'text' || entry?.part.kind === 'text';
    if (open !== undefined && !ofDocument && (later || replaces || GOES_ON.test(line.text))) {
      open.lines.push(line);
    } else {
      const { key, value } = entryOf([line], at, fenced);
      const named = old.find((each) => key !== undefined && each.key === key);
      const valued = old.find((each) => value !== '' && each.value === value);
      groups.push({ at, lines: [line], was: named ?? entry ?? valued });
    }
  }
  return groups.map((group) => entryOf(group.lines, group.at, fenced));
}

/** The old entry of each entry of the changed block, where it was there. */
function pairedEntries(
  old: readonly OldEntry[],
  entries: readonly Entry[],
  lines: ReadonlyMap<number, number>,
): Map<Entry, OldEntry> {
  const found = new Map<Entry, OldEntry>();
  const taken = new Set<OldEntry>();
  const pair = (test: (was: OldEntry, now: Entry) => boolean) => {
    for (const entry of entries.filter((each) => !found.has(each))) {
      const was = old.find((each) => !taken.has(each) && test(each, entry));
      if (was !== undefined) {
        found.set(entry, was);
        taken.add(was);
      }
    }
  };
  pair((was, now) => was.text === now.text);
  pair((was, now) => now.key !== undefined && was.key === now.key);
  pair((was, now) => now.value !== '' && was.value === now.value);
  pair((was, now) => lines.get(now.line) === was.line);
  return found;
}

/**
 * The most of a list's numbers that go up in their order. Where the numbers are old places, in the
 * new order, these are the ones that did not move.
 */
function inOrder(places: readonly number[]): Set<number> {
  const runs: number[][] = [];
  for (const [at, place] of places.entries()) {
    const before = runs.slice(0, at).filter((run) => run.at(-1)! < place);
    const longest = before.toSorted((a, b) => b.length - a.length)[0] ?? [];
    runs.push([...longest, place]);
  }
  return new Set(runs.toSorted((a, b) => b.length - a.length)[0]);
}

/** Where a change is in the block that was, to put the changes in order. */
const readingAt = ({ was, at }: CompiledChange) => was?.start ?? at!;

/**
 * Each entry of a block that came where the compile wrote none, as a row of the project's metadata
 * that comes first.
 */
function cameRows(markdown: string, place: BlockPlace | undefined): CompiledChange[] {
  if (place === undefined) {
    return [];
  }
  const lines = innerLines(linesOf(markdown, place), true);
  return newEntries([], lines, new Map(), true).map((entry) => ({
    part: { kind: 'metadata', row: 0, key: namedBy(entry.text) },
    now: { start: entry.start, end: entry.end },
    at: 0,
  }));
}

/** The block that went from a changed file, as one change that says so. */
const lost = (end: number): CompiledChange[] => [
  { part: { kind: 'layout', from: 'metadata-lost' }, was: { start: 0, end } },
];

/** An empty line, after the line above it. */
const EMPTY_LINE = /^[ \t]*\n[ \t]*(?:\n|$)/;

/**
 * The empty line below a block with no fences, as one change that says that it went. With other text
 * right below the block, Markdown reads the two as one.
 */
function gapGone(
  compiled: BoundText,
  markdown: string,
  end: number,
  place: BlockPlace,
): CompiledChange[] {
  const below = markdown.slice(place.end);
  return isFenced(compiled) || below.trim() === '' || EMPTY_LINE.test(below)
    ? []
    : [
        {
          part: { kind: 'layout', from: 'metadata-gap' },
          was: { start: end, end: end + BLANK_LINE.length },
          now: { start: place.end, end: place.end + '\n'.length },
        },
      ];
}

/** What an entry that came belongs to: what wrote the one above it, or the row below the format's. */
function partBeside(above: CompiledPart | undefined, below: CompiledPart | undefined, key: string) {
  const part =
    above === undefined || (above.kind === 'layout' && below?.kind === 'metadata') ? below : above;
  return part?.kind === 'metadata' ? { ...part, key } : part;
}

/**
 * The changes to the metadata block, entry by entry. One that went gives no place now, and one that
 * came or moved says where it goes in the block that was.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param markdown - The compiled file, as it is now.
 * @returns A change for each entry that changed, went, came or moved, in order. One change where
 *   the file has lost the block.
 */
export function metadataChanges(compiled: BoundText, markdown: string): CompiledChange[] {
  const end = metadataEnd(compiled);
  if (end === 0) {
    return cameRows(markdown, metadataPlace(compiled, markdown));
  }
  const place = metadataPlace(compiled, markdown);
  const fenced = isFenced(compiled);
  const was = innerLines(linesOf(compiled.text, { start: 0, end }), fenced);
  if (place === undefined) {
    // Each entry of a block that went whole went with it.
    return wentWhole(compiled, markdown)
      ? oldEntries(compiled, was, fenced).map(({ part, start, end: to }) => ({
          part,
          was: { start, end: to },
        }))
      : lost(end);
  }
  const now = innerLines(linesOf(markdown, place), fenced);
  const lines = linePairs(was, now);
  const old = oldEntries(compiled, was, fenced);
  const entries = newEntries(old, now, lines, fenced);
  const pairs = pairedEntries(old, entries, lines);
  const kept = inOrder(entries.flatMap((entry) => pairs.get(entry)?.line ?? []));
  const changes: CompiledChange[] = [];
  let above: OldEntry | undefined;
  for (const entry of entries) {
    const spot = { start: entry.start, end: entry.end };
    const before = pairs.get(entry);
    const went = before && { start: before.start, end: before.end };
    if (before !== undefined && kept.has(before.line)) {
      above = before;
      if (before.text !== entry.text) {
        changes.push({ part: before.part, was: went!, now: spot });
      }
      continue;
    }
    const at = above?.end ?? old[0]!.start;
    if (before?.part.kind === 'metadata') {
      changes.push({ part: before.part, was: went!, now: spot, at });
      continue;
    }
    if (before !== undefined) {
      changes.push({ part: before.part, was: went! });
    }
    const below = old.find(({ line }) => line > (above?.line ?? -1));
    const part = partBeside(above?.part, below?.part, namedBy(entry.text))!;
    changes.push({ part, now: spot, at });
  }
  const held = new Set(pairs.values());
  const gone = old.filter((entry) => !held.has(entry));
  changes.push(...gone.map(({ part, start, end: to }) => ({ part, was: { start, end: to } })));
  changes.push(...gapGone(compiled, markdown, end, place));
  return changes.toSorted((a, b) => readingAt(a) - readingAt(b));
}

/** The metadata block, as one change that says so, where it is now below a block that was there. */
export function movedMetadata(
  compiled: BoundText,
  markdown: string,
  lines: readonly AlignedLine[],
  nowBlocks: readonly BlockPlace[],
): CompiledChange[] {
  const place = metadataPlace(compiled, markdown);
  const isBelow = ({ was, now }: AlignedLine) =>
    was !== undefined && now !== undefined && nowBlocks[now]!.end <= place!.start;
  return place !== undefined && lines.some(isBelow)
    ? [
        {
          part: { kind: 'layout', from: 'metadata-moved' },
          was: { start: 0, end: metadataEnd(compiled) },
          now: place,
        },
      ]
    : [];
}
