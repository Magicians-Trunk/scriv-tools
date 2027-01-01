/**
 * The spaces Markdown cannot hold where they stand, which the serialiser would keep as character
 * references, such as `&#x20;`, that show in the Markdown. Markdown has two kinds (CommonMark,
 * Characters and lines): the spaces and tabs a line ends with, which the parser leaves out of the
 * text, and the Unicode whitespace that a bold or italic mark cannot start or end with.
 *
 * At the end of a paragraph or a heading, the serialiser here writes the spaces and tabs as they
 * are, and the parser keeps them as the paragraph's text. So the Markdown shows no reference, and
 * its text still holds what the paragraph holds.
 */
import type { Heading, Paragraph, Parents, PhrasingContent, Root, RootContent, Text } from 'mdast';
import type { Info, State } from 'mdast-util-to-markdown';

/** The spaces and tabs at the end of a text, which Markdown drops at the end of a line. */
const LINE_END_SPACES = /[ \t]+$/;

/**
 * The Unicode whitespace at the start and the end of a text, around its words: what a bold or
 * italic mark cannot start or end with, a non-breaking space too.
 */
export const MARK_EDGE_SPACES = /^(?<start>\s*)(?<words>.*?)(?<end>\s*)$/s;

/** Whether a text is only spaces and tabs. */
const onlySpaces = (text: string) => text !== '' && LINE_END_SPACES.exec(text)?.index === 0;

/** A node that ends a line with its text: a paragraph or a heading. */
const endsLine = (node: Parents | RootContent | undefined): node is Paragraph | Heading =>
  node?.type === 'paragraph' || node?.type === 'heading';

/**
 * Whether spaces after this node stay on its line as written. A node that starts its line, or one
 * after a line break, leaves the line blank, and a blank line ends the paragraph.
 */
const keepsSpaces = (node: PhrasingContent | undefined): node is PhrasingContent =>
  node !== undefined && node.type !== 'break';

/**
 * A text handler that writes the spaces and tabs at the end of a paragraph or a heading as they
 * are, and the rest as `write` writes it. The rest goes as if the line ended right after it, as
 * Markdown reads it.
 */
export const lineEndText =
  (write: (node: Text, parent: Parents | undefined, state: State, info: Info) => string) =>
  (node: Text, parent: Parents | undefined, state: State, info: Info): string => {
    const spaces = LINE_END_SPACES.exec(node.value)?.[0] ?? '';
    const words = node.value.slice(0, node.value.length - spaces.length);
    const at = endsLine(parent) ? parent.children.indexOf(node) : -1;
    const kept =
      spaces !== '' &&
      endsLine(parent) &&
      at === parent.children.length - 1 &&
      (words !== '' || keepsSpaces(parent.children[at - 1]));
    if (!kept) {
      return write(node, parent, state, info);
    }
    return `${write({ ...node, value: words }, parent, state, info)}${spaces}`;
  };

/** Gives a paragraph or a heading the spaces and tabs the parser left after its last node. */
function keepSpaces(node: RootContent, markdown: string): void {
  if (!endsLine(node)) {
    return;
  }
  const last = node.children.at(-1);
  if (!keepsSpaces(last)) {
    return;
  }
  const { end } = node.position!;
  const from = last.position!.end;
  // The parser leaves the spaces out of every node, and a heading's in no token of its own, so
  // they are the source between the last node and the end of the paragraph or heading.
  const spaces = markdown.slice(from.offset, end.offset);
  if (!onlySpaces(spaces)) {
    return;
  }
  if (last.type === 'text') {
    last.value += spaces;
    last.position!.end = { ...end };
  } else {
    node.children.push({
      type: 'text',
      value: spaces,
      position: { start: { ...from }, end: { ...end } },
    });
  }
}

/** Every paragraph and heading in a tree, in quotes, lists and footnotes too, with the spaces and tabs at its end as its text. */
export function keptLineEnds(tree: Root, markdown: string): Root {
  const visit = (node: RootContent) => {
    keepSpaces(node, markdown);
    if (
      node.type === 'blockquote' ||
      node.type === 'list' ||
      node.type === 'listItem' ||
      node.type === 'footnoteDefinition'
    ) {
      node.children.forEach(visit);
    }
  };
  tree.children.forEach(visit);
  return tree;
}
