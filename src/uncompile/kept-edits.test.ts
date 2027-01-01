import { describe, expect, it } from 'vite-plus/test';
import { withOwnEdits } from './kept-edits.ts';

describe("a person's edits on a file that a setting changes", () => {
  it.each<[string, string, string, string, string]>([
    ['in other words', 'Part: Beta', 'Part: Bee', 'Chapter: Beta', 'Chapter: Bee'],
    ['before the words', 'one two three', 'zero one two three', 'one 2 three', 'zero one 2 three'],
    ['at the start of the words', 'a "hi" b', 'a so "hi" b', 'a “hi” b', 'a so “hi” b'],
    ['at the end of the words', 'say "hi"', 'say "hi there"', 'say “hi”', 'say “hi there”'],
    ['in the same words', 'one two three', 'one dos three', 'one 2 three', 'one dos three'],
    ['that are those of the setting', 'one two', 'one 2', 'one 2', 'one 2'],
    ['over words that the setting changes in part', 'a b c d', 'a x d', 'a b 3 d', 'a x d'],
    ['in one word', 'Pa Beta', 'Pa Bee', 'PaperBeta', 'Pa Bee'],
    ['of paragraphs', 'One\n\nTwo', 'One\n\nNew\n\nTwo', '1\n\nTwo', '1\n\nNew\n\nTwo'],
    ['at the same place', 'one two', 'one so two', 'one set two', 'one so two'],
  ])('stay %s', (_, was, now, then, both) => {
    expect(withOwnEdits(was, now, then)).toEqual({ text: both, lost: [] });
  });

  it('are named where the setting takes the words out', () => {
    expect(withOwnEdits('# One\n\nTwo', '# Uno\n\nTwo', 'Two')).toEqual({
      text: 'Two',
      lost: [{ start: 0, end: 7 }],
    });
  });
});
