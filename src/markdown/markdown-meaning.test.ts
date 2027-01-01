import { expect, it } from 'vite-plus/test';
import { markdownMeaning } from './markdown-meaning.ts';

it('reads two links side by side to one address as the one link that they show', () => {
  const [one, two] = ['[ab](https://a.example)', '[a](https://a.example)[b](https://a.example)'];
  expect(markdownMeaning(two)).toEqual(markdownMeaning(one));
  expect(markdownMeaning('[a](https://b.example)')).not.toEqual(markdownMeaning(one));
});
