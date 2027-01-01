/** Where a line's own text stands, inside the text that a style of the format writes around it. */
import { rowsBack } from '../compile/text-steps-back.ts';
import type { ClassifyReading } from './classify-constructs.ts';
import { holdsBoth } from './classify-steps.ts';
import type { Opening } from './classify-steps.ts';
import { placeAtBack, placesBack } from './places-back.ts';
import type { LineStyle } from './prefix-styles.ts';

/**
 * Where a line's own text starts and ends, between the text that a style writes before and after
 * it, once the text steps run back. A replacement can run across an edge, so that no place of the
 * line falls there. Then the line has no start, or no end.
 */
export function ownRange(
  reading: ClassifyReading,
  line: string,
  opening: Opening,
): Pick<LineStyle, 'taken' | 'ends'> {
  const { back, backOf } = placesBack(line, rowsBack(reading.chain, reading.model));
  const taken = placeAtBack(backOf, line.length, opening.text.length, 'first');
  const ends =
    opening.closing !== '' && holdsBoth(back, opening)
      ? placeAtBack(backOf, line.length, back.length - opening.closing.length, 'last')
      : undefined;
  return { ...(taken === undefined ? {} : { taken }), ...(ends === undefined ? {} : { ends }) };
}

/** A line's own text in the line without some characters that the read put before it. */
export const movedBack = (
  { taken, ends }: ReturnType<typeof ownRange>,
  added: number,
): ReturnType<typeof ownRange> => ({
  ...(taken === undefined ? {} : { taken: taken - added }),
  ...(ends === undefined ? {} : { ends: ends - added }),
});
