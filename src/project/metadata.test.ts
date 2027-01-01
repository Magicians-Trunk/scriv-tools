import { describe, expect, it } from 'vite-plus/test';
import { writesMetadataBlock } from './metadata.ts';

const TITLE = { key: 'Title', value: [] };

/** Whether the compile writes a block, from the format's keys, the settings and the document. */
const writes = (
  format: (typeof TITLE | undefined)[],
  settings: (typeof TITLE)[],
  document = false,
) => writesMetadataBlock({ metadata: format }, { metadata: settings }, () => document);

describe('writesMetadataBlock', () => {
  it("writes a block for the format's own keys", () => {
    expect(writes([TITLE], [])).toBe(true);
  });

  it("writes a block where the format's place for project metadata has some to fill it", () => {
    expect(writes([undefined], [TITLE])).toBe(true);
    expect(writes([undefined], [], true)).toBe(true);
    expect(writes([undefined], [])).toBe(false);
  });

  it('writes no block for a format with no keys and no place for project metadata', () => {
    expect(writes([], [TITLE], true)).toBe(false);
  });
});
