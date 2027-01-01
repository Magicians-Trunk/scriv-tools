/** How a block of a file stands in a list, so that two texts with other marks and indents compare. */
import type { List, Root, RootContent } from 'mdast';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { writtenColumns } from '../markdown/held-losses.ts';
import { goesOn, heldPlace } from '../markdown/split-lists.ts';

/** How a block stands in a list. */
export interface ListStand {
  /** How many list items it stands in. A part of a list stands in those above its first item. */
  level: number;
  /** Whether it is a part of a list that goes on after a block in it, so that its number is not its own. */
  goesOn?: true;
}

/** How the block of a change stands in a list in each text, where a list holds it. */
export interface ChangeStands {
  /** How it stood in the compiled text. None where no list holds it there. */
  was?: ListStand | undefined;
  /** How it stands in the changed Markdown. None where no list holds it there. */
  now?: ListStand | undefined;
}

/** How many items stand above the first item with words in a part of a list. */
function levelOf({ children }: List): number {
  const item = children[0]!;
  const [inner] = item.children;
  return goesOn(item) && inner?.type === 'list' ? levelOf(inner) + 1 : 0;
}

/** How a block stands in a list, or none for a block of its own. */
export function listStand(node: RootContent | undefined): ListStand | undefined {
  const held = node && heldPlace(node);
  if (held !== undefined) {
    return { level: held.level };
  }
  return node?.type === 'list' && goesOn(node) ? { level: levelOf(node), goesOn: true } : undefined;
}

/** Whether the compile writes a block at another depth of a list, or at another column, than one before. */
export function standsElsewhere(
  was: RootContent,
  now: RootContent,
  style?: MarkdownStyle,
): boolean {
  const [one, other] = [heldPlace(was), heldPlace(now)];
  return (
    one?.level !== other?.level ||
    (one !== undefined &&
      other !== undefined &&
      writtenColumns(one, style) !== writtenColumns(other, style))
  );
}

/** The spaces and tabs before the first line of a text. */
const INDENT = /^[ \t]*/;

/** The text of a block without the indent that its place in a list gives it. */
export function standsAlone(text: string, stand: ListStand | undefined): string {
  if (stand === undefined || stand.level === 0) {
    return text;
  }
  const [{ length }] = INDENT.exec(text)!;
  return text.replaceAll(new RegExp(`^[ \\t]{0,${length}}`, 'gm'), '');
}

/** The tree of a block's text, where the first number of a list that goes on says nothing. */
export const withoutNumber = (tree: Root, stand: ListStand | undefined): Root =>
  stand?.goesOn === true
    ? {
        ...tree,
        children: tree.children.map((node) =>
          node.type === 'list' && node.ordered === true ? { ...node, start: 1 } : node,
        ),
      }
    : tree;
