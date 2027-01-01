/** The looks that a reader of the compiled file sees on each piece of a paragraph. */
import type { Nodes } from 'mdast';
import type { FormatStyle } from '../compile/compile-format.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import { LOOKS } from '../markdown/look-styles.ts';
import type { StyledLook } from '../markdown/look-styles.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';

/** What stands in the file for a note, an image or a picture in a paragraph. */
const REFERENCE = '[^1]';

/** The look that a reader sees in each kind of Markdown node. */
const LOOK_OF: Partial<Record<Nodes['type'], StyledLook>> = {
  strong: 'bold',
  emphasis: 'italic',
  delete: 'strike',
};

/** Some text of a Markdown file, by where it starts and ends, and its looks. */
interface ShownText {
  start: number;
  end: number;
  looks: ReadonlySet<StyledLook>;
}

/** Each text of a Markdown node, with the looks of what holds it. */
function textsOf(node: Nodes, around: ReadonlySet<StyledLook>): ShownText[] {
  const own = LOOK_OF[node.type];
  const looks = own === undefined ? around : new Set([...around, own]);
  if ('children' in node) {
    return node.children.flatMap((child) => textsOf(child, looks));
  }
  const { start, end } = node.position!;
  return [{ start: start.offset!, end: end.offset!, looks }];
}

/**
 * The looks that a reader sees on each piece of a paragraph, by the marks that the styles write
 * around their text. Bold code between two bold runs is bold in the file, as their marks meet
 * around it.
 *
 * @param pieces - The paragraph's pieces.
 * @param styleOf - What the format writes for a character style.
 */
export function looksRead(
  pieces: readonly Inline[],
  styleOf: (name: string | undefined) => FormatStyle | undefined,
): ReadonlySet<StyledLook>[] {
  let markdown = '';
  const places = pieces.map(({ text, note, style }, at) => {
    const { prefix = '', suffix = '' } = styleOf(style) ?? {};
    markdown += pieces[at - 1]?.style === style ? '' : prefix;
    const start = markdown.length;
    markdown += note && note !== 'preserved' ? REFERENCE : text;
    const end = markdown.length;
    markdown += pieces[at + 1]?.style === style ? '' : suffix;
    return { start, end };
  });
  const texts = textsOf(markdownTree(markdown), new Set());
  return places.map(({ start, end }) => {
    const held = texts.filter((text) => text.start < end && start < text.end);
    return new Set(LOOKS.filter((look) => held.every(({ looks }) => looks.has(look))));
  });
}
