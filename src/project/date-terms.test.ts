import { describe, expect, it } from 'vite-plus/test';
import { matchesDateTerm } from './date-terms.ts';

/** A day at noon, in this machine's time. */
const day = (year: number, month: number, date: number) => new Date(year, month - 1, date, 12);

describe('a time back from now at the end of a month', () => {
  it('counts a month back to the last day of a shorter month', () => {
    const now = day(2026, 3, 31);
    expect(matchesDateTerm('1m', day(2026, 3, 1), now)).toBe(true);
    expect(matchesDateTerm('1m', day(2026, 2, 28), now)).toBe(true);
    expect(matchesDateTerm('1m', day(2026, 2, 27), now)).toBe(false);
    expect(matchesDateTerm('<1m', day(2026, 2, 27), now)).toBe(true);
  });

  it('counts a year back from 29 February to the 28th', () => {
    const now = day(2028, 2, 29);
    expect(matchesDateTerm('1y', day(2027, 2, 28), now)).toBe(true);
    expect(matchesDateTerm('1y', day(2027, 2, 27), now)).toBe(false);
  });
});
