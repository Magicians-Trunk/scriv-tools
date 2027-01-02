/** Why the compile can't write a list as a file has it, and what to change in the file. */
import type { ListItem, RootContent } from 'mdast';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { listGaps } from '../markdown/list-gaps.ts';
import { listLoss } from '../markdown/list-losses.ts';
import { markdownTree, parsedTree } from '../markdown/markdown-tree.ts';
import type { RawReason } from '../markdown/raw-reasons.ts';
import { heldPlace } from '../markdown/split-lists.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { startsInFile, withListsParted } from './list-sections.ts';

/** A form of a list that the compile doesn't write, in words, with what to do. */
const LIST_FORMS = {
  start:
    'The compile numbers each list from 1, so a list that starts from another number has no place. To bring it in, start it from 1.',
  numbersInside:
    'The compile counts a numbered list inside a list on from the one before it, so a second one has no place. To bring it in, give the inner list bullets, or put it on its own after the outer list.',
  beside:
    'Two lists of one kind side by side become one list in a project. To bring them in, put a paragraph between them, or make them one list.',
  quote:
    'A quote in a project holds paragraphs alone, so a list inside a quote has no place. To bring it in, put the list before or after the quote.',
  innerItem:
    'The compile writes an inner item in a list style with no indent, since the style has no level for it. If the file is from a compile that kept the indents, run the command with --list-indent 4. Else take the list style off the item in the project.',
  spacing:
    'The style and spacing of the items of a list say whether the compile writes empty lines between them, so a change to those lines has no place. To change them, change the spacing of the items in the project.',
};

/** A form of a list that the compile doesn't write. */
type ListForm = keyof typeof LIST_FORMS;

/** Why a list stays out, in words, with what to do. */
const reasonOf = (form: ListForm) => ({ reason: 'refused' as const, why: LIST_FORMS[form] });

/** How many levels of lists a block holds. */
const levelsOf = (node: RootContent | ListItem): number =>
  'children' in node
    ? Math.max(0, ...node.children.map(levelsOf)) + Number(node.type === 'list')
    : 0;

/**
 * Why some changes keep the indent of an item that the compile writes with none, for the list style of
 * its text. None where the compile keeps each indent.
 *
 * @param model - The model at the last commit.
 * @param markdown - The file now.
 * @param changes - The changes that compile otherwise.
 * @param styles - The styles of the text that the changes touch.
 */
export function innerItemReasons(
  { project, format }: Pick<ScrivenerModel, 'project' | 'format'>,
  markdown: string,
  changes: readonly CompiledChange[],
  styles: ReadonlySet<string>,
): ReturnType<typeof reasonOf>[] {
  const kept = project.styles.flatMap(({ name, lists }) =>
    lists !== undefined && styles.has(name) ? [lists.length] : [],
  );
  if (format.markdown?.listIndent !== undefined || kept.length === 0) {
    return [];
  }
  const blocks = markdownTree(markdown).children.filter((block) => isChanged(block, changes));
  const isDeeper = Math.max(0, ...blocks.map(levelsOf)) > Math.min(...kept);
  return isDeeper ? [reasonOf('innerItem')] : [];
}

/** Why a change to the empty lines between the items of a list stays out. */
export const SPACING_REASON = reasonOf('spacing');

/** What the compile can't write of the numbers of a list. */
const NUMBER_FORMS: Partial<Record<RawReason, ListForm>> = {
  listStart: 'start',
  listNumbers: 'numbersInside',
};

/**
 * The forms of a top-level block that the compile doesn't write, by the blocks beside it. `starts` are the
 * places where a layout writes the number of a section, which is no list of a person.
 */
function blockForms(
  blocks: readonly RootContent[],
  at: number,
  style: MarkdownStyle,
  starts: ReadonlySet<number>,
): ListForm[] {
  const block = blocks[at]!;
  const isLayout = (each: RootContent) => starts.has(each.position!.start.offset!);
  // The read of a block in a list item says itself why it has no place.
  if (heldPlace(block) !== undefined || isLayout(block)) {
    return [];
  }
  if (block.type === 'blockquote') {
    return block.children.some(({ type }) => type === 'list') ? ['quote'] : [];
  }
  if (block.type !== 'list') {
    return [];
  }
  const isBeside = [blocks[at - 1], blocks[at + 1]].some(
    (other) =>
      other?.type === 'list' &&
      other.ordered === block.ordered &&
      heldPlace(other) === undefined &&
      !isLayout(other),
  );
  const number = NUMBER_FORMS[listLoss(block, style) ?? 'html'];
  return [...(number === undefined ? [] : [number]), ...(isBeside ? (['beside'] as const) : [])];
}

/** The gaps between the items of the only block in some Markdown, where it is a list. */
function gapsIn(markdown: string, place: BlockPlace): boolean[] | undefined {
  const [block] = parsedTree(markdown.slice(place.start, place.end)).children;
  return block?.type === 'list' ? listGaps(block) : undefined;
}

/** Whether a change puts an empty line between two items of a list, or takes one away. */
export function changesGaps(
  { was, now }: CompiledChange,
  { text }: BoundText,
  markdown: string,
): boolean {
  const old = was && gapsIn(text, was);
  const next = now && gapsIn(markdown, now);
  return old !== undefined && next !== undefined && old.includes(true) !== next.includes(true);
}

/** Whether some changes touch a block of the file. */
export const isChanged = ({ position }: RootContent, changes: readonly CompiledChange[]): boolean =>
  changes.some(
    ({ now }) =>
      now !== undefined && now.start < position!.end.offset! && position!.start.offset! < now.end,
  );

/**
 * Why the compile can't write the lists in some changes, each reason once. None where it writes them.
 *
 * @param marked - The compile at the last commit.
 * @param markdown - The file now.
 * @param changes - The changes that compile otherwise.
 * @param style - How the compile writes lists.
 */
export function listReasons(
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  style: MarkdownStyle = {},
): ReturnType<typeof reasonOf>[] {
  const starts = startsInFile(marked, markdown);
  const blocks = withListsParted(markdownTree(markdown).children, markdown, starts);
  const forms = blocks.flatMap((block, at) =>
    isChanged(block, changes) ? blockForms(blocks, at, style, starts) : [],
  );
  if (forms.length === 0 && changes.some((change) => changesGaps(change, marked, markdown))) {
    return [SPACING_REASON];
  }
  return [...new Set(forms)].map(reasonOf);
}
