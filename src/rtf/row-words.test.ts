import { describe, expect, it } from 'vite-plus/test';
import type { Tables } from './rich-text-header.ts';
import { rowWords } from './row-words.ts';

const RED = { red: 255, green: 0, blue: 0 };
const tables: Tables = { fonts: [], colors: [null, RED], faces: [] };

describe('rowWords', () => {
  it("writes a row's words, then each cell's to its right edge", () => {
    const words = rowWords(
      {
        depth: 1,
        flags: 1,
        gap: 108,
        left: 0,
        autofit: true,
        lastRow: true,
        borders: { top: { style: 'brdrs', width: 20, color: RED } },
        cells: [
          {
            right: 2000,
            verticalAlign: 'center',
            background: RED,
            noShading: true,
            merge: 'first',
            borders: { left: { style: 'brdrnil' } },
            padding: { left: 10 },
            width: { value: 100, units: 3 },
            gap: true,
            other: { clxyz: true },
          },
          { right: 4000, borders: {}, padding: {} },
        ],
      },
      tables,
    );
    expect(words).toBe(
      '\\itap1\\trowd \\taflags1 \\trgaph108\\trleft0 \\trautofit1 \\lastrow ' +
        '\\trbrdrt\\brdrs\\brdrw20\\brdrcf1 ' +
        '\n\\clvertalc \\clcbpat1 \\clshdrawnil \\clmgf \\clbrdrl\\brdrnil \\clpadl10 ' +
        '\\clwWidth100\\clftsWidth3 \\clxyz \\gaph\\cellx2000' +
        '\n\\cellx4000\n',
    );
  });
});
