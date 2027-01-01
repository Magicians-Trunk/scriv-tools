/** The paragraph styles of a table's cells: what each writes there, and where it ends. */
import { settingStop } from '../compile/register/setting-stop.ts';
import { isBlank } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import type { Line } from './document-text.ts';
import type { StyleEnvironment } from './paragraph-styles.ts';
import type { ResolvedNode } from './resolve-markup.ts';

/** The stop on a paragraph style of a cell that the compile cannot write. */
const cellStyleStop = (what: string) =>
  settingStop(
    'text-to-markdown/cell-styles',
    what,
    'Take the paragraph style off the text in the table cell',
  );

/**
 * Where the suffix of a paragraph style goes: after the last paragraph of its range, which can be a
 * cell of the table that the range started in. When that paragraph is empty, Scrivener writes no
 * suffix, as a real compile shows.
 */
export class StyleEnds {
  private readonly lines: readonly Line[];
  /** The last paragraph of a cell, where the open style started in its table. */
  private cell: OutputNode[] | undefined;
  /** Whether a paragraph style from above the table goes on into it. */
  private isOpenAbove = false;
  /** Whether the next paragraph of a cell is the first of its table. */
  private isFirstCell = false;

  constructor(lines: readonly Line[]) {
    this.lines = lines;
  }

  /** Starts a table. `isOpen` says whether a paragraph style from above goes on into it. */
  startTable(isOpen: boolean): void {
    this.isOpenAbove = isOpen;
    this.isFirstCell = true;
  }

  /**
   * Stops on a style from above the table that starts or ends in one of its cells, and writes text
   * after its last paragraph there. One that ends at the start of the first cell ends above the table.
   */
  check(nodes: readonly ResolvedNode[], styleOf: StyleEnvironment['styleOf']): void {
    const isFirst = this.isFirstCell;
    this.isFirstCell = false;
    const first = nodes.findIndex((node) => node.kind !== 'style');
    for (const [at, node] of nodes.entries()) {
      if (!this.isOpenAbove || node.kind !== 'style' || node.scope !== 'paragraph') {
        continue;
      }
      const endsAbove = isFirst && node.closing && (first === -1 || at < first);
      if (endsAbove) {
        this.isOpenAbove = false;
      } else if (!node.closing || styleOf(node.name, node.scope).style.suffix !== '') {
        throw cellStyleStop('a paragraph style from above a table that ends in one of its cells');
      }
    }
  }

  /**
   * Takes a paragraph, which is a line of its own or in a cell.
   *
   * @throws UnsupportedError When it goes on in a style that started in the cell above it.
   */
  takeLine(isLine: boolean): void {
    if (isLine && this.cell) {
      throw cellStyleStop('a paragraph style of a table cell that goes on under the table');
    }
  }

  /** Takes a paragraph of a cell, which can start or end a style. */
  takeCell(resolved: readonly ResolvedNode[], written: OutputNode[]): void {
    const change = resolved.findLast((node) => node.kind === 'style' && node.scope === 'paragraph');
    const isOpen = change?.kind === 'style' ? !change.closing : this.cell !== undefined;
    this.cell = isOpen ? written : undefined;
  }

  /** Ends the open style before the paragraph that comes next. */
  end(suffix: OutputNode): void {
    const previous = this.lines.at(-1);
    if (previous) {
      delete previous.goesOn;
    }
    if (this.cell) {
      if (!isBlank(this.cell)) {
        this.cell.push(suffix);
      }
      this.cell = undefined;
    } else if (previous?.table?.caption) {
      previous.table.caption.nodes.push(suffix);
    } else if (previous && (previous.table || !isBlank(previous.nodes))) {
      previous.nodes.push(suffix);
    }
  }
}
