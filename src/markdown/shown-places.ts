/** Which paragraphs of a document its Markdown shows. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { isCodeStyle } from './code-styles.ts';
import { keptBlock } from './paragraph-blocks.ts';
import type { StyleRoles } from './style-mapping.ts';

/**
 * On how many sides each place is an empty line of code: empty, in code, with code that holds
 * something the nearest on that side, past other empty places. Markdown writes one with code on
 * either side in that code's fence, its first or last line with code on one side only.
 */
export function codeSides(places: readonly { code: boolean; empty: boolean }[]): number[] {
  const codeBeside = (at: number, step: number) => {
    let beside = at + step;
    while (places[beside]?.empty) {
      beside += step;
    }
    return places[beside]?.code === true ? 1 : 0;
  };
  return places.map(({ code, empty }, at) =>
    code && empty ? codeBeside(at, -1) + codeBeside(at, 1) : 0,
  );
}

/**
 * Whether Markdown has nothing to show of a paragraph, such as one of line breaks alone. It shows such
 * a one only as a list item or inside code.
 */
const isEmpty = (paragraph: WrittenParagraph, roles: StyleRoles) =>
  paragraph.cell === undefined &&
  paragraph.list === undefined &&
  keptBlock(paragraph, roles).atoms.length === 0;

/**
 * The places of the paragraphs Markdown shows, in order: each but an empty one outside a table and a
 * list, which shows only as an empty line of code with code that holds something on a side of it. By
 * place, not paragraph: one empty paragraph may stand in several places.
 */
export function shownPlaces(paragraphs: readonly WrittenParagraph[], roles: StyleRoles): number[] {
  const inCode = codeSides(
    paragraphs.map((each) => ({
      code: isCodeStyle(each.style, roles),
      empty: isEmpty(each, roles),
    })),
  );
  return paragraphs.flatMap((paragraph, at) =>
    isEmpty(paragraph, roles) && inCode[at] === 0 ? [] : [at],
  );
}
