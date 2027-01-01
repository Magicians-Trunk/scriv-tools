/**
 * A list item that a person has only begun, under the words of another item. Markdown reads one dash
 * on the line under some words as the line that makes them a heading (CommonMark, Setext headings). A
 * list item in a project holds no heading. Other marks, such as `*`, stay as text there until the new
 * item has words, since an item with none can't interrupt a paragraph (CommonMark, List items). So one
 * dash stays as text too.
 */
import type { List, ListItem, Paragraph, Root } from 'mdast';

/** One dash alone on the line after some words, with the spaces and tabs around it. */
const DASH_UNDER = /^[ \t]*\n[ \t]*(?<dash>-[ \t]*)$/;

/** What a list item holds, with each heading that one dash makes as the words and the dash. */
function readAsBegun(item: ListItem, markdown: string): ListItem['children'] {
  return item.children.map((child) => {
    if (child.type === 'list') {
      keepBegun(child, markdown);
    }
    if (child.type !== 'heading') {
      return child;
    }
    const last = child.children.at(-1);
    if (!last) {
      return child;
    }
    const [start, end] = [last.position!.end, child.position!.end];
    const under = DASH_UNDER.exec(markdown.slice(start.offset, end.offset));
    if (!under) {
      return child;
    }
    const dash = `\n${under.groups!.dash!}`;
    const words: Paragraph['children'] = [
      ...child.children,
      { type: 'text', value: dash, position: { start, end } },
    ];
    return { type: 'paragraph', children: words, position: child.position! };
  });
}

/** Keeps each item begun with one dash in a list, and in the lists inside it, as text. */
function keepBegun(list: List, markdown: string): void {
  for (const item of list.children) {
    item.children = readAsBegun(item, markdown);
  }
}

/** A tree whose list items hold each item begun with one dash under their words as text. */
export function begunItems(tree: Root, markdown: string): Root {
  for (const node of tree.children) {
    if (node.type === 'list') {
      keepBegun(node, markdown);
    }
  }
  return tree;
}
