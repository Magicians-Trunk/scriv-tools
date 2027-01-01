import { describe, expect, it, vi } from 'vite-plus/test';
import { pairByNotes } from './paragraph-notes.ts';

describe('pairing paragraphs by their notes', () => {
  it('pairs each with the one in its place, scoring none, where both sides have as many', () => {
    const score = vi.fn<(a: number, b: number) => number>(() => 1);
    expect(pairByNotes(3, 3, score)).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(score).not.toHaveBeenCalled();
  });

  it('leaves out of the side with more the one whose notes keep the least', () => {
    // The second of three held the note the one paragraph now holds.
    expect(pairByNotes(3, 1, (a) => (a === 1 ? 1 : 0))).toEqual([[1, 0]]);
    // The last of three now holds the note the one paragraph held.
    expect(pairByNotes(1, 3, (_a, b) => (b === 2 ? 1 : 0))).toEqual([[0, 2]]);
  });
});
