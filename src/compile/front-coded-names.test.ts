import { describe, expect, it } from 'vite-plus/test';
import { frontCodedNames } from './front-coded-names.ts';

describe('frontCodedNames', () => {
  it('codes the gaps between code points, and what each name shares with the one before', () => {
    const table = new Map([
      [0x41, 'LATIN CAPITAL LETTER A'],
      [0x42, 'LATIN CAPITAL LETTER B'],
      [0x61, 'LATIN SMALL LETTER A'],
    ]);
    expect(frontCodedNames(table)).toBe(
      '[65,1,0,1,30,1]\nALATIN CAPITAL LETTER A\nVB\nGSMALL LETTER A',
    );
  });

  it('shares at most 63 characters, as one digit counts them', () => {
    const long = 'A'.repeat(70);
    expect(
      frontCodedNames(
        new Map([
          [1, long],
          [2, `${long}B`],
        ]),
      ),
    ).toBe(`[1,1,0,1]\nA${long}\n_${'A'.repeat(7)}B`);
  });
});
