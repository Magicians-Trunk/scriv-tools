import { describe, expect, it } from 'vite-plus/test';
import { canonical } from './canonical.ts';

describe('canonical', () => {
  it('writes keys in code unit order, as no locale reads them', () => {
    expect(canonical({ b: 1, a: { d: 2, c: 3 }, B: 4 })).toBe('{"B":4,"a":{"c":3,"d":2},"b":1}');
  });

  it('writes an array, and an object already in order, as JSON writes them', () => {
    expect(canonical([{ a: 1, b: 2 }, 'x'])).toBe('[{"a":1,"b":2},"x"]');
  });
});
