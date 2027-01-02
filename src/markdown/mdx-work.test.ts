import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fileTree } from './file-tree.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** How many characters the read of an MDX text goes over, in each search of a pattern and each copy. */
function charactersRead(text: string): number {
  const exec = Reflect.get(RegExp.prototype, 'exec');
  const slice = Reflect.get(String.prototype, 'slice');
  let read = 0;
  vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function execCounted(
    this: RegExp,
    searched: string,
  ) {
    const from = this.global || this.sticky ? this.lastIndex : 0;
    const match = Reflect.apply(exec, this, [searched]);
    const missed = this.sticky ? from : searched.length;
    read += (match === null ? missed : match.index + match[0].length) - from;
    return match;
  });
  vi.spyOn(String.prototype, 'slice').mockImplementation(function sliceCounted(
    this: string,
    ...place: [start?: number, end?: number]
  ) {
    const part = Reflect.apply(slice, this, place);
    read += part.length;
    return part;
  });
  fileTree('a.mdx', text);
  vi.restoreAllMocks();
  return read;
}

/** How often a form stands in the shorter text, and how many times longer the other text is. */
const [COUNT, TIMES] = [50, 4];

it.each<[name: string, form: string, end?: string]>([
  ['a tag over lines in a quote', '> See <Foo\n>  a="b"/> x\n>\n'],
  ['a tag over lines in quotes of their own', '> See <Foo\n>  a="b"/> x\n\n'],
  ['braces in a tag that never close, on one line', 'a <b c={ '],
  ['braces in a tag that never close, on lines of their own', '<Foo a={\n\n'],
  ['braces in a tag that never close, under text', 'a\n<Foo a={\n'],
  ['braces that close only at the end of a line of their own', 'a\n<Foo a={b}\n'],
  ['a template string that never closes', 'a <b c={` '],
  ['a comment that never closes', 'a <b /* c={ /* '],
  ['a comment in braces that never closes', 'a <b c={ /* '],
  ['tags that end after their sentence', 'a <b c={ ', '}/>'],
  ['a comment to the end of the line', 'a <b // c={ // '],
  ['a comment in HTML that never closes', '<!-- a\n\n'],
  ['an element that never closes', '<pre>\n\n'],
  ['a fence that never closes', '<Foo>\n```js\n\n'],
  ['braces on lines of their own in an element', '<Foo>\n{\n}\n{\n}\n'],
  ['a module', 'import a\n\n'],
  ['a module whose brackets never close', 'import {\n\n'],
])('reads the characters of a text only a few times: %s', (_, form, end = '') => {
  const textOf = (count: number) => `${form.repeat(count)}\n\n# T\n\n${end.repeat(count)}\n`;
  const few = charactersRead(textOf(COUNT));
  const more = charactersRead(textOf(COUNT * TIMES));
  expect(more / few).toBeLessThan(TIMES * 1.25);
});
