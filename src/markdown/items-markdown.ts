/**
 * Items in one Markdown file: each starts with the comment that names it, then its own words,
 * then its compiled text in a block of its own between two comments. The CLI reads the compiled
 * block back only to see that it is as written. It never becomes the item's text.
 */
import type { RootContent } from 'mdast';
import { sealOf } from '../compile/item-compile.ts';
import type { CompiledText } from '../compile/item-compile.ts';
import { blocksOf, MarkdownError, markdownTree } from './markdown-tree.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import { ALERT_OVER_TEXT } from './alert-line.ts';
import { alertStyle } from './block-style.ts';
import { NOT_AN_ALERT } from './markdown-refusals.ts';
import { isAlert } from './meaning-kept.ts';
import { notesIn } from './notes-in.ts';
import { numbersLost } from './plain-losses.ts';
import { withListEnd } from './list-gaps.ts';
import { heldPlace } from './split-lists.ts';
import { PART_START, partComment, readPartComment } from './item-part.ts';
import type { ItemPart } from './item-part.ts';
import type { StyleRoles } from './style-mapping.ts';
import { treeMarkdown } from './tree-markdown.ts';
import type { TextBlock } from './markdown-tree.ts';
import { markdownRoot } from './markdown-write.ts';

/** One item as a Markdown file holds it. */
export interface ItemMarkdown {
  item: string;
  /** The seal of the item's own words as export wrote them, unless its comment has none. */
  seal?: string;
  /** The item's own words. */
  blocks: TextBlock[];
  /** Each list whose items take other numbers in the compile of a `.scriv`, in words. */
  renumbered: string[];
  /** The mark of a part, where the words are only a part of the item. */
  part?: ItemPart;
  /** The compiled text its block holds, unless it has none. */
  compiled?: CompiledText;
  /** Why its compiled block is not as written, when it is not. */
  broken?: string;
}

/** What each kind of compiled block's comment says after the item's ID. */
const SAYS: Record<CompiledText['kind'], string> = {
  text: 'read only, as the compile writes this item; import refuses the item if it changes',
  'left out': 'the compile leaves this item out',
  stopped: 'none, as the compile stops',
};
const KINDS = new Map<string, CompiledText['kind']>([
  [SAYS.text, 'text'],
  [SAYS['left out'], 'left out'],
  [SAYS.stopped, 'stopped'],
]);

/** The comment that opens an item's compiled block, its seal in it when it has text. */
const COMPILED_COMMENT = /^<!-- compiled (?<item>\S+?)(?: (?<seal>[0-9a-f]+))?: (?<says>.*) -->$/s;
/** The comment that closes an item's compiled text. */
const endComment = (item: string) => `<!-- end of compiled ${item} -->`;

const START = 'The Markdown must start with the comment that names its item.';
const NOT_AS_WRITTEN =
  "Its compiled block is not as export writes it. The compiled text is reference only: change the item's own words instead.";
const NOT_A_PART =
  'The comment that says which part of it the file shows is not as export writes it. Export it again and make the edit there.';
const TEXT_AFTER =
  "Text follows its compiled block: an item's own words go before its compiled block.";

/** What the Markdown of an export has for an item. */
interface WrittenItem {
  item: string;
  seal: string;
  blocks: TextBlock[];
  part?: ItemPart;
  compiled: CompiledText;
}

/** An item's compiled block as nodes: its comment, and with text, a fence for each piece. */
function compiledNodes(item: string, compiled: CompiledText): RootContent[] {
  if (compiled.kind !== 'text') {
    return [{ type: 'html', value: `<!-- compiled ${item}: ${SAYS[compiled.kind]} -->` }];
  }
  return [
    { type: 'html', value: `<!-- compiled ${item} ${compiled.seal}: ${SAYS.text} -->` },
    ...compiled.pieces.map((value): RootContent => ({ type: 'code', value })),
    { type: 'html', value: endComment(item) },
  ];
}

/** The comment that ends the Markdown of an export, with the seal of all the text before it. */
const EXPORTED_COMMENT = /^<!-- exported [0-9a-f]+ -->$/;

/** The Markdown of an export, with the comment that seals it, so that an edit of the file shows. */
export const sealedMarkdown = (markdown: string): string =>
  `${markdown}\n<!-- exported ${sealOf(markdown)} -->\n`;

/** Whether a text is the sealed Markdown of an export, as the export wrote it. */
export const isSealedMarkdown = (text: string): boolean =>
  sealedMarkdown(text.slice(0, Math.max(text.lastIndexOf('\n<!-- exported '), 0))) === text;

/** Items as Markdown, each its comment, its own words, its compiled block, and the mark of a part. */
export const writeItemsMarkdown = (items: readonly WrittenItem[]): string =>
  treeMarkdown(
    markdownRoot(
      items.map(({ item, seal, blocks, part, compiled }) => ({
        blocks: [{ kind: 'item', item, seal }, ...blocks],
        after: [
          ...compiledNodes(item, compiled),
          ...(part ? [{ type: 'html' as const, value: partComment(item, part) }] : []),
        ],
      })),
    ),
  );

/**
 * Reads the compiled block whose comment is at `index` into its item, or why it is not as
 * written, and returns the index of its last node.
 */
function readCompiled(
  children: RootContent[],
  index: number,
  comment: string,
  into: ItemMarkdown,
): number {
  const broken = (why: string) => {
    into.broken ??= why;
  };
  if (into.compiled) {
    broken('It has more than one compiled block.');
  }
  const opened = COMPILED_COMMENT.exec(comment)?.groups;
  const kind = opened && KINDS.get(opened.says!);
  // A seal goes with compiled text, and only with it.
  const sealed = opened?.seal !== undefined;
  if (!opened || opened.item !== into.item || !kind || sealed !== (kind === 'text')) {
    broken(NOT_AS_WRITTEN);
    return index;
  }
  const done = (compiled: CompiledText) => {
    if (!into.broken) {
      into.compiled = compiled;
    }
  };
  if (kind !== 'text') {
    done(kind === 'stopped' ? { kind: 'stopped' } : { kind: 'left out' });
    return index;
  }
  const pieces: string[] = [];
  for (let next = index + 1; next < children.length; next += 1) {
    const node = children[next]!;
    if (node.type === 'code') {
      pieces.push(node.value);
      continue;
    }
    if (node.type === 'html' && node.value === endComment(into.item)) {
      done({ kind, pieces, seal: opened.seal! });
      return next;
    }
    broken(NOT_AS_WRITTEN);
    return next - 1;
  }
  broken(NOT_AS_WRITTEN);
  return children.length - 1;
}

/** How a compiled block's comments start, however the rest of them reads. */
const COMPILED_START = /^<!-- (?:end of )?compiled /;

/** Whether a block is an alert with text under its first line, which the project holds in no style. */
function isLostAlert(node: RootContent, markdown: string, roles: StyleRoles): boolean {
  if (!isAlert(node, markdown)) {
    return false;
  }
  const [first] = node.children;
  const { start, end } = first!.position!;
  const { alert } = ALERT_OVER_TEXT.exec(markdown.slice(start.offset, end.offset))?.groups ?? {};
  const isHeld = node.children.length === 1 && heldPlace(node) === undefined;
  const hasText = start.line < end.line || node.children.length > 1;
  return hasText && !(isHeld && alertStyle(alert, roles) !== undefined);
}

/**
 * Items read from Markdown. Markdown with no place in a project stops. So does an alert that the styles
 * of the roles don't write, whose first line would become words of its text.
 */
export function readItemsMarkdown(markdown: string, roles: StyleRoles): ItemMarkdown[] {
  const { children } = markdownTree(markdown);
  const notes = notesIn(children);
  const items: ItemMarkdown[] = [];
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!;
    const current = items.at(-1);
    if (node.type === 'html' && EXPORTED_COMMENT.test(node.value)) {
      continue;
    }
    if (node.type === 'html' && COMPILED_START.test(node.value)) {
      if (!current) {
        throw new MarkdownError(START);
      }
      index = readCompiled(children, index, node.value, current);
      continue;
    }
    if (node.type === 'html' && current && PART_START.test(node.value)) {
      const part = readPartComment(current.item, node.value);
      if (part && !current.part) {
        current.part = part;
      } else {
        current.broken ??= NOT_A_PART;
      }
      continue;
    }
    if (isLostAlert(node, markdown, roles)) {
      throw new MarkdownError(NOT_AN_ALERT);
    }
    if (node.type === 'list') {
      current?.renumbered.push(...numbersLost(node, SCRIVENER_STYLE));
    }
    for (const block of withListEnd(blocksOf(node, notes), node, children[index + 1])) {
      if (block.kind === 'item') {
        const { item, seal } = block;
        items.push({ item, ...(seal === undefined ? {} : { seal }), blocks: [], renumbered: [] });
      } else if (!current) {
        throw new MarkdownError(START);
      } else if (current.compiled || current.broken) {
        current.broken ??= TEXT_AFTER;
      } else {
        current.blocks.push(block);
      }
    }
  }
  return items;
}
