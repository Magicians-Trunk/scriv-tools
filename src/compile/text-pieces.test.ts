import { expect, it } from 'vite-plus/test';
import { rawPieces } from './text-pieces.ts';

const TEXT = '<b>a</b>\n\n<p>\na\n</p>\n\n<!-- a -->\n';

it('takes an element of an MDX file as raw markup, and no comment', () => {
  const pieces = rawPieces(TEXT, { mdxCode: (code) => code });
  expect([...pieces.values()].map(({ raw }) => raw)).toEqual(['<p>\na\n</p>']);
});

it('takes no element of a Markdown file as raw markup', () => {
  expect(rawPieces(TEXT, { rawAlert: (alert) => alert }).size).toBe(0);
});
