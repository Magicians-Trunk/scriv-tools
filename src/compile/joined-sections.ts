/** The warnings of a compile about two sections that Markdown reads as one paragraph. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { PreparedSection } from './section.ts';
import { BLANK_LINE, HARD_BREAK } from './section-layout.ts';

/** The blocks that go on over a line break. */
const GOES_ON: ReadonlySet<string> = new Set(['paragraph', 'list', 'blockquote']);

/** Whether the lines around a line break are one block of Markdown. */
function isOneBlock(above: string, below: string): boolean {
  const last = above.slice(above.lastIndexOf(BLANK_LINE) + 1).trimStart();
  const [first] = below.split(BLANK_LINE, 1);
  const { children } = markdownTree(last + HARD_BREAK + first!);
  return children.length === 1 && GOES_ON.has(children[0]!.type);
}

/**
 * Says where a line break alone stands between two sections, and Markdown reads the end of the one and the
 * start of the other as one paragraph. It names the first two such sections, and gives the count.
 *
 * @param joined - The sections, joined with their separators.
 * @param sections - The sections.
 */
export function joinedWarnings(
  { text, marks }: BoundText,
  sections: readonly PreparedSection[],
): CompileWarning[] {
  const names = new Map(sections.map(({ item, name }) => [item.id, name]));
  const places = marks.filter(ofKind('section'));
  const [starts, ends] = [
    new Map(places.toReversed().map((place) => [place.start, place])),
    new Map(places.map((place) => [place.end, place])),
  ];
  const found = marks.filter(ofKind('format')).flatMap(({ start, end }) => {
    const [above, below] = [ends.get(start), starts.get(end)];
    return text.slice(start, end) === HARD_BREAK &&
      above !== undefined &&
      below !== undefined &&
      isOneBlock(text.slice(above.start, start), text.slice(end, below.end))
      ? [{ above: above.item, below: below.item }]
      : [];
  });
  const [first] = found;
  if (first === undefined) {
    return [];
  }
  const [one, other] = [first.above, first.below].map((item) => `"${names.get(item)}"`);
  const more =
    found.length === 1 ? '' : ` It does so in ${found.length} places, and this is the first.`;
  return [
    {
      item: first.below,
      message: `The compile writes a line break alone between ${one} and ${other}, so Markdown reads the end of the one and the start of the other as one paragraph.${more} To keep them apart, give the last paragraph of ${one} space after it, or choose Empty line as the separator in the format's Separators pane (L&L manual 24.4.2, Separator Settings).`,
    },
  ];
}
