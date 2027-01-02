/** Markdown read as the blocks of a project's text, with what stops a read. */
import type { AsTyped } from './typed-text.ts';
import { NOT_AS_COMPILED } from './markdown-refusals.ts';
import type { RootContent } from 'mdast';
import { withListEnd } from './list-gaps.ts';
import { heldPlace, splitLists } from './split-lists.ts';
import type { LostWords } from './split-lists.ts';
import { blocksOf, MarkdownError, orStop, parsedTree } from './markdown-tree.ts';
import { notesIn } from './notes-in.ts';
import type { Block, TextBlock } from './markdown-tree.ts';
import { tagPlaces } from './tag-places.ts';
import { spanOf } from './typed-places.ts';
import { standsAsCompiled } from './one-row-tables.ts';
import type { StyledMarkdown, StyleRun } from './styled-text.ts';

/** How a read takes the text. */
export interface ReadOptions extends Pick<StyledMarkdown, 'codeAsText' | 'looks'> {
  /** Whether the text is as typed, as `markdownTree` reads it with `asTyped`. */
  asTyped?: AsTyped;
  /** The character style of the HTML tags in a sentence. A tag stops the read without one. */
  tagStyle?: string | undefined;
  /** Whether the text goes on in a line, so its first line starts no block. */
  begun?: boolean;
  /** Whether a table stops where its rows don't stand as the compile writes them. */
  tablesAsCompiled?: boolean;
  /** The blocks of the nodes that are read already, by where each node starts. */
  given?: ReadonlyMap<number, TextBlock[]>;
  /** What reads the parts of a list that a project can't hold, as raw markup. */
  rawItems?: RawItems;
}

/** What reads the parts of a list that a project can't hold, where an item of a project holds some. */
export interface RawItems {
  /** What a project can't hold of the words of the items of some blocks. */
  lostIn: (nodes: readonly RootContent[], markdown: string) => LostWords;
  /** A part of a list as raw markup, or none where a project can hold it. */
  blocksOf: (node: RootContent) => TextBlock[] | undefined;
}

/**
 * Markdown as blocks, which the parser reads, with the runs of text in a character style. With
 * `asTyped`, the text is as typed. With `codeAsText`, inline code
 * is text with its backticks. No block starts where a run does, since the text that its style writes was before it.
 */
export function readMarkdown(
  markdown: string,
  runs: readonly StyleRun[] = [],
  options: ReadOptions = {},
): Block[] {
  const {
    asTyped = false,
    begun,
    codeAsText,
    looks,
    tablesAsCompiled,
    tagStyle,
    given,
    rawItems,
  } = options;
  const parsed = parsedTree(markdown, asTyped, [
    ...(begun ? [0] : []),
    ...runs.map(({ start }) => start),
  ]);
  const { children } = splitLists(parsed, rawItems?.lostIn(parsed.children, markdown));
  if (
    tablesAsCompiled &&
    children.some(
      (node) => node.type === 'table' && heldPlace(node) === undefined && !standsAsCompiled(node),
    )
  ) {
    throw new MarkdownError(NOT_AS_COMPILED);
  }
  const notes = notesIn(children);
  const tags = tagStyle === undefined ? [] : tagPlaces(markdown, children, runs);
  const tagRuns = tags.map((place) => ({ ...place, style: tagStyle! }));
  const styled = {
    markdown,
    runs: [...runs, ...tagRuns],
    typed: tags,
    looks,
    ...(codeAsText && { codeAsText }),
    keepsCellBreaks: asTyped !== false,
  };
  return children.flatMap((node, at) => {
    const blocks: Block[] =
      given?.get(spanOf(node).start) ?? rawItems?.blocksOf(node) ?? blocksOf(node, notes, styled);
    return withListEnd(blocks, node, children[at + 1]);
  });
}

/**
 * Markdown read as blocks, with what stops its read, or none when it reads. Each run of text in a
 * character style gives its atoms that style. The options read as for `readMarkdown`.
 */
export function markdownBlocks(
  markdown: string,
  runs: readonly StyleRun[] = [],
  options: ReadOptions = {},
): { blocks: Block[]; problems: string[] } {
  const read: { blocks: Block[]; problems: string[] } = { blocks: [], problems: [] };
  orStop(
    () => {
      read.blocks = readMarkdown(markdown, runs, options);
    },
    (problem) => read.problems.push(problem),
  );
  return read;
}
