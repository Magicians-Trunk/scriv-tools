import { describe, expect, it } from 'vite-plus/test';
import { freeId, freeName, namedAs } from './copy-names.ts';

describe('namedAs', () => {
  it('finds a name, and the name numbered as a copy, and nothing else', () => {
    expect(namedAs('Note', 'Note')).toBe(true);
    expect(namedAs('Note (2)', 'Note')).toBe(true);
    expect(namedAs('Note (12)', 'Note')).toBe(true);
    expect(namedAs('Note (1)', 'Note')).toBe(false);
    expect(namedAs('Note 2', 'Note')).toBe(false);
    expect(namedAs('Notes', 'Note')).toBe(false);
  });
});

describe('freeName', () => {
  it('keeps a name nothing has, and numbers one taken from 2 on', () => {
    const taken = new Set(['Note', 'Note (2)']);
    expect(freeName((name) => taken.has(name), 'Body')).toBe('Body');
    expect(freeName((name) => taken.has(name), 'Note')).toBe('Note (3)');
  });
});

describe('freeId', () => {
  it('keeps an ID the list lacks, and makes a new one for one it holds', () => {
    expect(freeId([{ id: 'a' }], 'b')).toBe('b');
    const made = freeId([{ id: 'a' }], 'a');
    expect(made).not.toBe('a');
    expect(made).toMatch(/^[\dA-F]{8}(?:-[\dA-F]{4}){3}-[\dA-F]{12}$/);
  });
});
