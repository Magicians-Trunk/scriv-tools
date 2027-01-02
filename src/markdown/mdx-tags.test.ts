import { expect, it } from 'vite-plus/test';
import { CodeReader } from './code-depth.ts';
import { TagReader } from './mdx-tags.ts';

const tagAt = (text: string, start: number) => new TagReader(new CodeReader(text)).tagAt(start);

it.each([
  ['a string with a tag in it', '<A b="<c> /> {" d=\'"\'>', false],
  ['a template string over lines', '<A\n  b={`\n  c >\n\n  /> ${d}`}\n/>', true],
  ['a mark of the end in braces', '<A b={c > "}>"}>', false],
  ['attributes in braces', '<A {...b} {...{ c: 1 }} d />', true],
  ['an empty line in a string', '<A b="c\n\nd" />', true],
  ['comments between its attributes', '<A /* b > c */ d="e" // f > g\n/>', true],
  ['a comment in braces', '<A b={/* } > */ 1}>', false],
  ['the name of a member', '<A.b-c . d>', false],
  ['a name and a value with a prefix', '<a:b c:d="e" />', true],
  ['a value without marks', '<a href=b/c?d>', false],
  ['no name', '<>', false],
  ['spaces at its end', '<a / >', true],
])('ends at its own mark, past %s', (_, tag, isClosed) => {
  expect(tagAt(`a ${tag} > />`, 2)).toEqual({ end: 2 + tag.length, isClosed });
});

it('is an end tag, which closes no element of its own', () => {
  expect(tagAt('</ a.b >', 0)).toEqual({ end: 8, isClosed: false });
  expect(tagAt('</>', 0)).toEqual({ end: 3, isClosed: false });
});

it.each([
  ['a space after the mark', '< a>'],
  ['a number', '<1>'],
  ['an address', '<https://a.b>'],
  ['a comment in HTML', '<!-- a -->'],
  ['an attribute with no value after its mark', '<a b= >'],
  ['a string that never closes', '<a b="c>'],
  ['braces that never close', '<a b={c>'],
  ['a tag that never ends', '<a b'],
  ['an address with a mark of a tag after it', '<https://a.b>\n\nfoo > bar'],
  ['a comment that never closes', '<a /* b>'],
  ['a comment right after a name', '<a//b\n>'],
  ['words', 'a'],
])('is no tag: %s', (_, text) => {
  expect(tagAt(text, 0)).toBeUndefined();
});
