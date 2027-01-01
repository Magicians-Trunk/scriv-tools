/** The alerts that come in side by side, which the compile would write as one. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { shownParagraphs } from './item-forms.ts';
import type { ReadItem } from './item-forms.ts';
import type { TakenParagraph } from './item-spaces.ts';
import type { StyleRoles } from './style-mapping.ts';

/**
 * An item's paragraphs with an empty one between two that follow each other in the style of one alert.
 * The compile writes the first line of an alert once for a run of its paragraphs, so the second one
 * would lose its own. Two that already follow each other in the item, in that style, stay as they are.
 *
 * @param taken - The paragraphs that come in for the stretch of the item that the form shows.
 * @param before - The paragraphs of that stretch.
 * @param item - The item, whose paragraphs on each side of the stretch stay.
 * @param roles - Which style means what.
 */
export function alertsParted(
  taken: readonly TakenParagraph[],
  before: readonly WrittenParagraph[],
  { read, first, count }: Pick<ReadItem, 'read' | 'first' | 'count'>,
  roles: StyleRoles,
): WrittenParagraph[] {
  const { alerts = {} } = roles;
  const above = shownParagraphs(read.slice(Math.max(first - 1, 0), first), roles);
  const below = shownParagraphs(read.slice(first + count, first + count + 1), roles);
  const held = [...above, ...before, ...below];
  const outside = new Set([...above, ...below]);
  const all = [
    ...above.map((paragraph) => ({ paragraph })),
    ...taken,
    ...below.map((paragraph) => ({ paragraph })),
  ];
  const isRun = (one: TakenParagraph, next: TakenParagraph, style: string) => {
    const [from, to] = [one.was ?? one.paragraph, next.was ?? next.paragraph];
    return (
      from.style === style &&
      to.style === style &&
      held.some((each, at) => each === from && held[at + 1] === to)
    );
  };
  return all.flatMap((each, at) => {
    const { paragraph } = each;
    const { style } = paragraph;
    const last = all[at - 1];
    const joins =
      style !== undefined &&
      style in alerts &&
      last?.paragraph.style === style &&
      !isRun(last, each, style);
    return [...(joins ? [{ text: [] }] : []), ...(outside.has(paragraph) ? [] : [paragraph])];
  });
}
