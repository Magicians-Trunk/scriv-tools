/** How the lists of a document count, from one paragraph to the next. */
import { heldStyle } from '../markdown/held-styles.ts';
import type { OutputNode } from '../compile/output.ts';
import type { RtfListItem } from './grouping.ts';
import { columnsUnder, isNumbered, listItemNodes, writtenLevel } from './list-items.ts';
import type { ListCount } from './list-items.ts';
import { isEvenIndent } from './markdown-style.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import type { TextInput } from './document-text.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { LIST_ITEM_BREAK } from './resolve-markup.ts';

/** An item's text, where each paragraph after its first goes in by some columns, and not by a tab. */
function breaksIndented(nodes: readonly OutputNode[], columns: number): OutputNode[] {
  const indented = (node: OutputNode): OutputNode => {
    if (node.kind === 'text' && node.text === LIST_ITEM_BREAK) {
      return { ...node, text: `\n\n${' '.repeat(columns)}` };
    }
    return node.kind === 'run'
      ? { ...node, children: breaksIndented(node.children, columns) }
      : node;
  };
  return nodes.map(indented);
}

/** The count at each level of the list that a document's paragraphs are in. */
export class ListCounts {
  /** The levels of the list so far, the outer one first. None outside a list. */
  levels: ListCount[] = [];
  private readonly style: MarkdownStyle;

  constructor(style: MarkdownStyle = {}) {
    this.style = style;
  }

  /**
   * A list item's text after its mark. Its list goes on where an item stands right before it. After a
   * block that an item holds, each level keeps its marks. Where the compile writes no list's own number, it
   * counts from 1 there, and an inner item counts once at each level of its kind above it.
   */
  item(list: RtfListItem, run: BuiltParagraph, goesOn: boolean): OutputNode[] {
    if (!goesOn && this.style.listNumbers !== 'own') {
      const numbered = isNumbered(list);
      this.levels = this.levels.map((each, level) => ({
        ...each,
        count: level < list.level && each.numbered === numbered ? 1 : 0,
      }));
    }
    const nodes = listItemNodes(list, run, this.levels, this.style);
    return isEvenIndent(this.style)
      ? nodes
      : breaksIndented(nodes, columnsUnder(this.levels.slice(0, list.level + 1), this.style));
  }

  /**
   * Takes a paragraph that is no list item. It ends the list, unless an item holds it, or it `canStand`
   * in a list, as raw markup and an empty paragraph can.
   */
  block(style: string | undefined, canStand: boolean): void {
    if (!canStand && heldStyle(style) === undefined) {
      this.end();
    }
  }

  /** Ends the list. */
  end(): void {
    this.levels = [];
  }
}

/** What a list item reads of the text that it is in. */
type ItemInput = Pick<TextInput, 'project' | 'leftOut' | 'format'>;

/** A list item at the level that the list style of its text leaves it. */
export function writtenItem(
  list: RtfListItem,
  run: BuiltParagraph,
  { project, leftOut, format: { markdown } }: ItemInput,
): RtfListItem {
  const styled = project.styles.find(({ name }) => name === run.style);
  const level = writtenLevel(list.level, styled?.lists, markdown);
  if (level < list.level) {
    leftOut?.add('text-to-markdown/inner-list-item');
  }
  return { ...list, level };
}
