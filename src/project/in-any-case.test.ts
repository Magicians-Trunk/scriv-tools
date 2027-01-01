import { describe, expect, it } from 'vite-plus/test';
import { inAnyCase } from './in-any-case.ts';

describe('inAnyCase', () => {
  it('takes two names for one when they differ in case alone, or not at all', () => {
    expect(inAnyCase('Formats/Draft.scrformat', 'formats/draft.SCRFORMAT')).toBe(true);
    expect(inAnyCase('Formats/Draft.scrformat', 'Formats/Draft.scrformat')).toBe(true);
    expect(inAnyCase('Formats/Draft.scrformat', 'Formats/Draft2.scrformat')).toBe(false);
  });
});
