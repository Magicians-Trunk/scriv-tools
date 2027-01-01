/** What a file loses as it comes in with no classification, in words. */
import type { List, Nodes, RootContent } from 'mdast';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { numberLosses } from './list-losses.ts';
import { markdownTree } from './markdown-tree.ts';
import { joinsBefore, notesReferredTo } from './meaning-kept.ts';
import { linksReferredTo } from './raw-with.ts';
import type { NumberLoss } from './list-losses.ts';
import { heldPlace } from './split-lists.ts';
import { spanOf } from './typed-places.ts';

/** What the text of a footnote loses in a project, which holds a footnote as plain words. */
const LOST_IN_NOTE: ReadonlySet<Nodes['type']> = new Set([
  'strong',
  'emphasis',
  'delete',
  'inlineCode',
]);

/** Whether a node, or a node in it, is one that `is` finds. */
const holds = (node: Nodes, is: (node: Nodes) => boolean): boolean =>
  is(node) || ('children' in node && node.children.some((child) => holds(child, is)));

/** Whether a link has a title, which a project has no place for. */
const hasTitle = (node: Nodes) => node.type === 'link' && Boolean(node.title);

/** What a block of a kind is called. */
const NAMES: Partial<Record<RootContent['type'], string>> = {
  blockquote: 'quote',
  list: 'list',
  code: 'code block',
};

/** What a list loses of its numbers, by its line. */
const NUMBERS: Record<NumberLoss, (line: number) => string> = {
  listStart: (line) =>
    `A numbered list in the block on line ${line} starts at a number other than 1. The compile numbers it from 1.`,
  listNumbers: (line) =>
    `A second numbered list inside the list on line ${line} goes on from the numbers of the one before it.`,
};

/** Each number that a list, or a list in it, loses in a compile that writes lists in a style. */
export const numbersLost = (list: List, style: MarkdownStyle): string[] =>
  numberLosses(list, style).map((reason) => NUMBERS[reason](list.position!.start.line));

/** Whether the compile writes a block as one with the block before it. Tables, and quotes in a list, stand apart. */
const joins = (node: RootContent, before: RootContent | undefined): boolean =>
  node.type !== 'table' &&
  (node.type !== 'blockquote' || heldPlace(node) === undefined) &&
  joinsBefore(node, before);

/** What the losses of a file's blocks are read from. */
interface LossReading {
  /** The footnotes and the link definitions that the text refers to, by identifier. */
  notes: ReadonlySet<string>;
  links: ReadonlySet<string>;
  /** How the compile writes lists. */
  style: MarkdownStyle;
}

/** What one block loses, each loss as a sentence about the block on its line. */
function lossesOf(
  node: RootContent,
  before: RootContent | undefined,
  { notes, links, style }: LossReading,
  line: number,
): string[] {
  const losses: string[] = [];
  if (node.type === 'definition' && !links.has(node.identifier)) {
    return [`The link definition on line ${line} does not come in, since no text refers to it.`];
  }
  if (node.type === 'footnoteDefinition') {
    if (!notes.has(node.identifier)) {
      return [`The footnote on line ${line} does not come in, since no text refers to it.`];
    }
    if (holds(node, ({ type }) => LOST_IN_NOTE.has(type))) {
      losses.push(
        `The footnote on line ${line} comes in as plain words, without its bold, italics, code or struck text.`,
      );
    }
  }
  if (node.type === 'heading' && holds(node, ({ type }) => type === 'strong')) {
    losses.push(`The heading on line ${line} comes in without the marks of its bold text.`);
  }
  if (holds(node, hasTitle)) {
    losses.push(`A link in the block on line ${line} comes in without its title.`);
  }
  if (node.type === 'list') {
    losses.push(...numbersLost(node, style));
  }
  if (joins(node, before)) {
    losses.push(`The ${NAMES[node.type]} on line ${line} joins the one before it.`);
  }
  return losses;
}

/**
 * What a file loses as it comes in with no classification.
 *
 * @param text - The file's text.
 * @param given - The blocks that come in as raw markup or in a style of their own, by where each
 *   starts in the text. They lose nothing.
 * @param style - How the compile writes lists.
 * @returns Each loss, in the order of the text.
 */
export function plainLosses(
  text: string,
  given: ReadonlyMap<number, unknown>,
  style: MarkdownStyle,
): string[] {
  const { children } = markdownTree(text);
  const reading = {
    style,
    notes: new Set(notesReferredTo(children)),
    links: new Set(children.flatMap(linksReferredTo)),
  };
  const isGiven = (node: RootContent) => given.has(spanOf(node).start);
  return children.flatMap((node, at) => {
    const before = children[at - 1];
    return isGiven(node)
      ? []
      : lossesOf(
          node,
          before && isGiven(before) ? undefined : before,
          reading,
          node.position!.start.line,
        );
  });
}
