import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { gfmTable } from 'micromark-extension-gfm-table';
import { begunHeadings } from './begun-headings.ts';
import { begunItems } from './begun-items.ts';
import { begunLines } from './begun-lines.ts';
import { keptLineEnds } from './markdown-spaces.ts';
import { keptPlaceholderSlashes } from './markdown-placeholders.ts';
import { mdxBlocks } from './mdx-blocks.ts';
import { keptAsTyped, typedBreaks } from './typed-text.ts';
import type { AsTyped } from './typed-text.ts';
import { resolvedReferences } from './link-references.ts';
import { withOneRowTables } from './one-row-tables.ts';

/** Markdown as a tree, as `markdownTree` gives it, from one read of the whole text. */
export const wholeTree = (
  markdown: string,
  asTyped: AsTyped,
  begun: readonly number[],
  isMdx = false,
): Root =>
  withOneRowTables(markdown, begun, (text, places) => gfmTree(text, asTyped, places, isMdx));

/** Markdown as a tree, with each table that GitHub's Markdown reads. */
function gfmTree(
  markdown: string,
  asTyped: AsTyped,
  begun: readonly number[],
  isMdx: boolean,
): Root {
  const tree = fromMarkdown(markdown, {
    // Two tildes strike text through, as GitHub's Markdown writes it. One is a tilde.
    extensions: [
      gfmFootnote(),
      gfmStrikethrough({ singleTilde: false }),
      gfmTable(),
      ...(isMdx ? [mdxBlocks(markdown)] : []),
      ...(begun.length > 0 ? [begunLines(begun)] : []),
    ],
    mdastExtensions: [
      gfmFootnoteFromMarkdown(),
      gfmStrikethroughFromMarkdown(),
      gfmTableFromMarkdown(),
      asTyped ? keptAsTyped(asTyped) : keptPlaceholderSlashes(markdown),
      resolvedReferences,
    ],
  });
  const read = asTyped ? typedBreaks(tree, markdown) : tree;
  return begunItems(begunHeadings(keptLineEnds(read, markdown)), markdown);
}

/** The ways to read a Markdown text, as `sectionedTree` takes them. */
const READS = {
  markdown: { name: 'markdown', read: (text: string) => wholeTree(text, false, []) },
  typed: { name: 'typed', read: (text: string) => wholeTree(text, true, []) },
  butEmphasis: {
    name: 'but-emphasis',
    read: (text: string) => wholeTree(text, 'but-emphasis', []),
  },
};

/** The way to read a Markdown text that `asTyped` says. */
export function readOf(asTyped: AsTyped) {
  if (asTyped === 'but-emphasis') {
    return READS.butEmphasis;
  }
  return asTyped ? READS.typed : READS.markdown;
}
