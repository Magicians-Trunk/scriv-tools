/** The blocks of a compiled file and of its changed copy, lined up, where no block of one section is one of another. */
import { alignParagraphs } from '../compare/align.ts';
import type { AlignedLine } from '../compare/align.ts';
import { sectionCuts } from './file-sections.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { firstPast } from '../rtf/mark-index.ts';
import { oldFrom, pairedByKind } from './compiled-pairing.ts';
import type { Blocks } from './compiled-pairing.ts';
import type { BlockPlace } from './compiled-change.ts';

/** Some blocks of both texts, by the places of the first and of the one after the last. */
interface BlocksPart {
  was: BlockPlace;
  now: BlockPlace;
  other: BlockPlace | undefined;
}

/** How many blocks start before a place. */
const countBefore = (blocks: readonly BlockPlace[], place: number): number =>
  firstPast(blocks.length, (at) => blocks[at]!.start >= place);

/** The blocks of both texts, and those of another copy, in the parts that the breaks between sections end. */
function partsBetween(
  compiled: BoundText,
  markdown: string,
  {
    was,
    now,
    other,
  }: {
    was: readonly BlockPlace[];
    now: readonly BlockPlace[];
    other: { text: string; blocks: readonly BlockPlace[] } | undefined;
  },
): BlocksPart[] {
  const others =
    other && new Map(sectionCuts(compiled, other.text).map((cut) => [cut.was, cut.now]));
  const ends = sectionCuts(compiled, markdown)
    .filter((cut) => others === undefined || others.has(cut.was))
    .map((cut) => ({
      was: countBefore(was, cut.was),
      now: countBefore(now, cut.now),
      other: other && countBefore(other.blocks, others!.get(cut.was)!),
    }));
  const last = { was: was.length, now: now.length, other: other?.blocks.length };
  return [...ends, last].map((end, at) => {
    const start = ends[at - 1];
    return {
      was: { start: start?.was ?? 0, end: end.was },
      now: { start: start?.now ?? 0, end: end.now },
      other: end.other === undefined ? undefined : { start: start?.other ?? 0, end: end.other },
    };
  });
}

/** The texts of the blocks of a compile, of a file and of another copy. */
interface BlockTexts {
  was: readonly string[];
  now: readonly string[];
  key: { was: readonly string[]; now: readonly string[] };
  other:
    | { text: string; now: readonly string[]; key: readonly string[]; blocks: BlockPlace[] }
    | undefined;
}

/** The texts of one part. */
const of = (texts: readonly string[], { start, end }: BlockPlace): readonly string[] =>
  texts.slice(start, end);

/** The blocks of one part of both texts, lined up. */
function alignedPart({ was, now, other: own }: BlocksPart, texts: BlockTexts): AlignedLine[] {
  const { key, other } = texts;
  const both = { was: of(texts.was, was), now: of(texts.now, now) };
  const keys = { was: of(key.was, was), now: of(key.now, now) };
  const isSame =
    both.was.length === both.now.length &&
    both.was.every((text, at) => text === both.now[at] && keys.was[at] === keys.now[at]);
  if (isSame) {
    return both.was.map((_, at) => ({ was: was.start + at, now: now.start + at }));
  }
  const beside = other && own && { now: of(other.now, own), key: of(other.key, own) };
  const lines = alignParagraphs(both.was, both.now, keys, beside);
  return lines.map((line) => ({
    ...(line.was === undefined ? {} : { was: line.was + was.start }),
    ...(line.now === undefined ? {} : { now: line.now + now.start }),
  }));
}

/** The blocks of both texts, lined up, where no block of one section is a block of another. */
interface LinedUp {
  lines: AlignedLine[];
  /** Where a part starts that has a block of the compile, by which what comes first in it goes. */
  starts: Set<number>;
  /** The next block of the compile after each line, if there is one. */
  nextOld: (number | undefined)[];
}

/** Lines the blocks of both texts up, each part between two sections on its own. */
export function linedUp(
  compiled: BoundText,
  markdown: string,
  blocks: Blocks,
  texts: BlockTexts,
  places: { was: readonly BlockPlace[]; now: readonly BlockPlace[] },
): LinedUp {
  const parts = partsBetween(compiled, markdown, { ...places, other: texts.other });
  const paired = pairedByKind(
    parts.map((part) => alignedPart(part, texts)),
    blocks,
  );
  const lines = paired.flat();
  const next = oldFrom(lines);
  const starts = new Set<number>();
  let count = 0;
  const nextOld = paired.flatMap((part) => {
    const own = oldFrom(part);
    if (own[0] !== undefined) {
      starts.add(count);
    }
    const from = count;
    count += part.length;
    return own.map((each, index) => each ?? next[from + index]);
  });
  return { lines, starts, nextOld };
}
