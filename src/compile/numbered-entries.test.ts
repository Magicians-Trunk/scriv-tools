import { describe, expect, it } from 'vite-plus/test';
import { numberingTag } from './numbered-entries.ts';

describe('numberingTag', () => {
  it('finds the hierarchical numbering a text uses, inside other placeholders too', () => {
    expect(numberingTag('\\<$hn> <$n:x:<$ahn>> <$aon>')).toBe('ahn');
    expect(numberingTag('<$aon> <$hn>')).toBe('aon');
    expect(numberingTag('<$hn_level1> <$hn> <$ahn>')).toBe('ahn');
    expect(numberingTag('<$n> plain')).toBeUndefined();
  });
});
