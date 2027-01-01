import { describe, expect, it } from 'vite-plus/test';
import { keepsAround, readsTheSame, staysAsItIs } from '../../test/rewrite-checks.ts';
import { SCRIVENER_RTF } from '../../test/scrivener-rtf.ts';

describe.each(Object.entries(SCRIVENER_RTF))('%s', (_, source) => {
  it('is the same text after a write that changes nothing', () => {
    expect(staysAsItIs(source)).toBe(true);
  });

  it('reads the same once written from its model', () => {
    expect(readsTheSame(source)).toBe(true);
  });

  it('stays around a paragraph put in', () => {
    expect(keepsAround(source)).toBe(true);
  });
});
