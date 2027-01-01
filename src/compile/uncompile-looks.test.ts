import { describe, expect, it } from 'vite-plus/test';
import { bare, roundTrip } from '../../test/round-trip.ts';
import type { Scrformat } from './scrformat.ts';

/** The character styles that write the marks of a look, as those of the GitHub format do. */
const WRITES = [
  ['Strong', '**'],
  ['Emphasis', '*'],
  ['Strong Emphasis', '***'],
] as const;

/** Bare sections, whose styles write the marks of bold, italics and both. */
function looked(format: Scrformat) {
  bare(format);
  format.styles!.push(
    ...WRITES.map(([name, marks]) => ({
      name,
      id: `F-${name}`,
      type: 'Char' as const,
      prefix: marks,
      suffix: marks,
    })),
  );
}

const fixture = {
  format: looked,
  styles: WRITES.map(([name]) => ({ name, id: `S-${name}`, type: 'Char' as const })),
};

describe('a look that a person writes in the file', () => {
  it.each([
    ['bold and italics at once', '***now***'],
    ['bold', '**now**'],
  ])('comes back in the style of its marks, for %s', async (_, marked) => {
    const trip = await roundTrip({ fixture, change: ['One', `One ${marked} here`] });
    expect(trip.reasons.flat().filter(Boolean)).toEqual([]);
    expect(trip.text).toEqual(['One now here']);
    expect(trip.again).toBe(trip.file);
  });
});
