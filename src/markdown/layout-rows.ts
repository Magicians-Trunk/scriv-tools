/** What a layout writes around an item's parts, as rows of parts that a section's text is read by. */
import { HASHES } from './layout-pieces.ts';
import type { Piece } from './layout-pieces.ts';
import { farthest, lineBreaksEnd, partsAt, runsBefore, stepsOf, textEnd } from './text-parts.ts';
import type { CanEnd, Places, Steps, TextPart } from './text-parts.ts';

/** The parts of pieces that hold neither the item's parts nor the hashes that close a heading. */
export const ownParts = (pieces: readonly Piece[]): TextPart[] =>
  pieces.flatMap(({ part }) => (part.kind === 'parts' || part.kind === 'again' ? [] : [part]));

/** Where a row of parts stands from the start of a text. */
export type LayoutRow = (text: string, canEnd: CanEnd) => ReturnType<typeof partsAt>;

/** Whether a part is the hashes that start a heading, as many as its level. */
const isOpenHashes = ({ part }: Piece) => part.kind === 'some' && part.of === 'hashes';

/** The parts of a heading and what follows it, where one number of hashes starts and closes it. */
const closedWith = (pieces: readonly Piece[], count: number): TextPart[] =>
  pieces.flatMap((piece): TextPart[] => {
    const text = '#'.repeat(count);
    if (isOpenHashes(piece)) {
      return [{ kind: 'text', text, name: HASHES }];
    }
    return piece.part.kind === 'again' ? [{ kind: 'text', text }] : ownParts([piece]);
  });

/** The most hashes that stand side by side in a text. */
const mostHashes = (text: string) =>
  [...text.matchAll(/#+/g)].reduce((most, [hashes]) => Math.max(most, hashes.length), 0);

/** A row that a layout writes from the start of a section. */
export function layoutRow(pieces: readonly Piece[]): LayoutRow {
  const steps = stepsOf(ownParts(pieces));
  const hashes = pieces.findIndex(isOpenHashes);
  if (hashes < 0 || !pieces.some(({ part }) => part.kind === 'again')) {
    return (text, canEnd) => partsAt(steps, text, 0, canEnd);
  }
  // As many hashes close the heading as start it, so each number of them is a way of its own.
  const start = ownParts(pieces.slice(0, hashes));
  const byCount = new Map<number, Steps>();
  return (text, canEnd) => {
    const most = mostHashes(text.slice(0, farthest(steps.parts, text, 0)));
    if (most === 0) {
      return undefined;
    }
    const ways = () =>
      Array.from({ length: most }, (_, less) => closedWith(pieces.slice(hashes), most - less));
    const closed = byCount.get(most) ?? stepsOf([...start, { kind: 'either', ways: ways() }]);
    byCount.set(most, closed);
    return partsAt(closed, text, 0, canEnd);
  };
}

/** The suffixes that wait until after an item's subdocuments, which can close any section. */
export interface LateSuffixes {
  /** Each place where only such suffixes, and line breaks, stand from there to the end of a text. */
  toEnd: (text: string) => Places;
  /** Each place where only such suffixes stand from there to the end, with no line break last. */
  toLast: (text: string) => Places;
}

/** The answer to the last text asked. The layouts of a section all ask of the same one. */
function ofLast<Answer>(read: (text: string) => Answer): (text: string) => Answer {
  let last: { text: string; answer: Answer } | undefined;
  return (text) => {
    if (last?.text !== text) {
      last = { text, answer: read(text) };
    }
    return last.answer;
  };
}

/** The late suffixes of some layouts, each after any line breaks and in any order. */
export function lateSuffixes(late: readonly (readonly TextPart[])[]): LateSuffixes {
  const once = new Map(late.map((parts) => [JSON.stringify(parts), parts]));
  const closings = [...once.values()].map(stepsOf);
  return {
    toEnd: ofLast((text) => runsBefore(closings, text, lineBreaksEnd(text))),
    toLast: ofLast((text) => runsBefore(closings, text, textEnd(text))),
  };
}
