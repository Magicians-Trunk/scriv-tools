import { describe, expect, it } from 'vite-plus/test';
import { wordsIn } from './count-words.ts';

describe('the words of a text', () => {
  it.each([
    ['nothing', '', 0],
    ['words parted by spaces and line breaks', 'One two\nthree\tfour', 4],
    ['a mark inside a word', "4:00 sitting-5 don't 1,200.50 a_b me@example.org", 6],
    ['marks that part words', 'a/b c—d e--f', 6],
    ['marks alone', '* • - …', 0],
    [
      'a script with no spaces',
      '日本語です',
      [...new Intl.Segmenter('ja', { granularity: 'word' }).segment('日本語です')].length,
    ],
  ])('counts %s', (_, text, words) => {
    expect(wordsIn(text, 'ja')).toBe(words);
  });
});
