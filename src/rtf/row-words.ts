/** The words of a table row's layout, as macOS writes them before the row's first paragraph. */
import { colorIndex, otherWords } from './rich-text-header.ts';
import type { Tables } from './rich-text-header.ts';
import type { Border, Borders, TableRow } from './rich-text.ts';

/** A table row's layout, as macOS writes it: the row, then each cell to its right edge. */
export function rowWords(row: TableRow, tables: Tables): string {
  const border = (name: string, value: Border | undefined) => {
    if (!value) {
      return '';
    }
    const style = value.style ? `\\${value.style}` : '';
    const width = value.width === undefined ? '' : `\\brdrw${value.width}`;
    const colour = value.color === undefined ? '' : `\\brdrcf${colorIndex(tables, value.color)}`;
    return `\\${name}${style}${width}${colour} `;
  };
  const borders = (prefix: string, value: Borders) =>
    (['top', 'left', 'bottom', 'right'] as const)
      .map((side) => border(`${prefix}brdr${side[0]}`, value[side]))
      .join('');
  let words = `\\itap${row.depth}\\trowd `;
  if (row.flags !== undefined) {
    words += `\\taflags${row.flags} `;
  }
  if (row.gap !== undefined) {
    words += `\\trgaph${row.gap}`;
  }
  if (row.left !== undefined) {
    words += `\\trleft${row.left} `;
  }
  if (row.autofit !== undefined) {
    words += `\\trautofit${row.autofit ? 1 : 0} `;
  }
  if (row.lastRow) {
    words += '\\lastrow ';
  }
  words += borders('tr', row.borders) + otherWords(row.other);
  for (const cell of row.cells) {
    words += '\n';
    if (cell.verticalAlign) {
      words += { top: '\\clvertalt ', center: '\\clvertalc ', bottom: '\\clvertalb ' }[
        cell.verticalAlign
      ];
    }
    if (cell.background !== undefined) {
      words += `\\clcbpat${colorIndex(tables, cell.background)} `;
    }
    if (cell.noShading) {
      words += '\\clshdrawnil ';
    }
    if (cell.merge) {
      words += { first: '\\clmgf ', rest: '\\clmrg ', top: '\\clvmgf ', below: '\\clvmrg ' }[
        cell.merge
      ];
    }
    words += borders('cl', cell.borders);
    for (const [side, value] of Object.entries(cell.padding)) {
      words += `\\clpad${side[0]}${value} `;
    }
    if (cell.width?.value !== undefined) {
      words += `\\clwWidth${cell.width.value}`;
    }
    if (cell.width?.units !== undefined) {
      words += `\\clftsWidth${cell.width.units} `;
    }
    words += otherWords(cell.other);
    words += `${cell.gap ? '\\gaph' : ''}\\cellx${cell.right}`;
  }
  return `${words}\n`;
}
