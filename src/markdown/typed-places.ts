/**
 * The text of a file in a style that keeps its text as typed: raw markup, a code span or a code
 * block. The compile writes that text as it stands, so it comes in as the file has it, with each
 * escape, character reference and mark in it.
 */
import type { Nodes, Parent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import type { CompileWriting } from './compile-writing.ts';

/** The style that a construct has, by its Markdown or by what gives it one. */
const styleOf = ({ style }: ClassifiedConstruct) => ('style' in style ? style.style : undefined);

/**
 * The places of the text that constructs have in styles that keep it as typed.
 *
 * @param constructs - The constructs, whose places the result goes by.
 * @param writing - How the compile writes text.
 * @param side - Whether each place is of the `own` text, or of the text of its style around it too.
 * @param from - What the places go from: the start of the file, or a place in it.
 */
export const typedPlaces = (
  constructs: Iterable<ClassifiedConstruct>,
  { keepsAsTyped }: Pick<CompileWriting, 'keepsAsTyped'>,
  side: 'own' | 'all',
  from = 0,
): BlockPlace[] =>
  [...constructs]
    .filter(({ kind }) => kind === 'paragraph' || kind === 'heading' || kind === 'text')
    .flatMap((construct) => {
      const { place, textFrom = place.start, textTo = place.end, more = [] } = construct;
      const first =
        side === 'own'
          ? { start: textFrom, end: textTo }
          : { start: Math.min(place.start, textFrom), end: more.length > 0 ? textTo : place.end };
      return [{ ...first, style: styleOf(construct) }, ...more]
        .filter(({ style }) => keepsAsTyped(style))
        .map(({ start, end }) => ({ start: start - from, end: end - from }));
    });

/** A run of text in a character style: its place, and the place of its own text. */
export interface StyledRun {
  place: BlockPlace;
  own: BlockPlace;
}

/** The runs of text in a character style that constructs are, by their places from `from`. */
export const styledRuns = (constructs: readonly ClassifiedConstruct[], from: number): StyledRun[] =>
  constructs
    .filter(({ kind }) => kind === 'text')
    .map(({ place, textFrom, textTo }) => ({
      place: { start: place.start - from, end: place.end - from },
      own: { start: textFrom! - from, end: textTo! - from },
    }));

/** Whether two places have text in common. */
export const meets = (one: BlockPlace, other: BlockPlace) =>
  one.start < other.end && other.start < one.end;

/** Whether a place stands in another. */
export const isIn = (inner: BlockPlace, outer: BlockPlace) =>
  inner.start >= outer.start && inner.end <= outer.end;

/** Where a node stands in its Markdown. */
export const spanOf = ({ position }: Pick<Nodes, 'position'>): BlockPlace => ({
  start: position!.start.offset!,
  end: position!.end.offset!,
});

/** Whether a node is or holds a footnote's place or a line break, which a project holds as no text. */
const holdsNoText = (node: Nodes): boolean =>
  node.type === 'footnoteReference' ||
  node.type === 'break' ||
  ('children' in node && node.children.some(holdsNoText));

/** Whether a place stands in text as typed. */
export const isInTyped = (at: BlockPlace, places: readonly BlockPlace[]): boolean =>
  places.some((place) => isIn(at, place));

/** Whether an inline node comes in as the text that its Markdown is. */
export const isAsTyped = (node: Nodes, places: readonly BlockPlace[]): boolean =>
  isInTyped(spanOf(node), places) && !holdsNoText(node);

/** The place of what a node holds, between its marks. */
export const insideOf = ({ children }: Pick<Parent, 'children'>): BlockPlace => ({
  start: spanOf(children[0]!).start,
  end: spanOf(children.at(-1)!).end,
});

/** Whether an inline node starts or ends inside text as typed, so that its marks are text too. */
export function isCrossed(node: Nodes, places: readonly BlockPlace[]): boolean {
  if (!('children' in node) || node.children.length === 0 || holdsNoText(node)) {
    return false;
  }
  const at = spanOf(node);
  const inside = insideOf(node);
  return places.some((place) => meets(at, place) && !isIn(place, inside));
}

/** The pieces of a place that stand in text as typed, and those between them. */
export function piecesOf(
  { start, end }: BlockPlace,
  places: readonly BlockPlace[],
): (BlockPlace & { isTyped: boolean })[] {
  const edges = places
    .flatMap((place) => [place.start, place.end])
    .filter((edge) => edge > start && edge < end)
    .toSorted((a, b) => a - b);
  const starts = [...new Set([start, ...edges])];
  return starts.map((from, at) => {
    const piece = { start: from, end: starts[at + 1] ?? end };
    return { ...piece, isTyped: isInTyped(piece, places) };
  });
}
