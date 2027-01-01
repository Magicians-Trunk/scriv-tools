/** The definitions of footnotes, put beside the piece of a text that holds their markers. */
import { markdownTree } from '../markdown/markdown-tree.ts';
import { blockPlace } from './compiled-changes.ts';
import type { BlockPlace } from './compiled-changes.ts';

/** The text at a place in a text. */
const textAt = (text: string, { start, end }: BlockPlace) => text.slice(start, end);

/** The definitions of the footnotes in a text, each with the marker that it is of. */
export const definitionsIn = (text: string) =>
  markdownTree(text).children.flatMap((node) =>
    node.type === 'footnoteDefinition'
      ? [{ marker: `[^${node.label}]`, text: textAt(text, blockPlace(node)) }]
      : [],
  );

/**
 * A piece of a text with the definitions that its footnotes have in another piece after it.
 * Markdown reads a marker as a footnote only beside its definition.
 */
export const withDefinitions = (piece: string, definitions: ReturnType<typeof definitionsIn>) =>
  [
    piece,
    ...definitions
      .filter(({ marker, text }) => piece.includes(marker) && !piece.includes(text))
      .map(({ text }) => text),
  ].join('\n\n');
