import { describe, expect, it } from 'vite-plus/test';
import { MarkdownError, orStop } from './markdown-tree.ts';
import { readMarkdown } from './read-markdown.ts';
import { writeMarkdown } from './markdown-write.ts';
import type { Block } from './markdown-tree.ts';

const text = (value: string) => [{ value }];

describe('writing and reading', () => {
  it('reads back what it writes, block for block', () => {
    const blocks: Block[] = [
      { kind: 'item', item: 'A-1' },
      { kind: 'text', shape: { kind: 'heading', depth: 2 }, atoms: text('Title') },
      { kind: 'text', shape: { kind: 'paragraph' }, atoms: text('one * two [x] # y') },
      { kind: 'text', shape: { kind: 'quote' }, atoms: text('said') },
      { kind: 'text', shape: { kind: 'quote' }, atoms: text('more') },
      { kind: 'text', shape: { kind: 'list', ordered: false, level: 0 }, atoms: text('a') },
      {
        kind: 'text',
        shape: { kind: 'list', ordered: false, level: 1 },
        atoms: text('b'),
        endsList: true,
      },
      { kind: 'text', shape: { kind: 'list', ordered: true, level: 0 }, atoms: text('c') },
      { kind: 'text', shape: { kind: 'code' }, atoms: text('line `one'), fence: true },
      { kind: 'text', shape: { kind: 'code' }, atoms: text('line two') },
      {
        kind: 'text',
        shape: { kind: 'paragraph' },
        atoms: [
          { value: 'plain ' },
          { value: 'code', code: true },
          { value: ' ' },
          { value: 'loud', bold: true },
          { value: ' ' },
          { value: 'slant', italic: true },
          { value: ' ' },
          { value: 'here', link: 'https://a.example' },
          { value: '', note: true },
          { value: 'said', note: true, footnote: true },
        ],
      },
      {
        kind: 'text',
        shape: { kind: 'paragraph' },
        atoms: [{ value: 'one' }, { value: '\n', line: true }, { value: 'two' }],
      },
    ];
    expect(readMarkdown(writeMarkdown(blocks))).toEqual(blocks);
  });

  it('reads a link or picture that a link reference definition gives the address of', () => {
    const markdown =
      'See [the site][site] and [Site].\n\n> A [quote][site].\n\n![a picture][pic]\n\n' +
      '[site]: https://a.example "Its title"\n[pic]: picture.png\n';
    expect(readMarkdown(markdown)).toEqual([
      {
        kind: 'text',
        shape: { kind: 'paragraph' },
        atoms: [
          { value: 'See ' },
          { value: 'the site', link: 'https://a.example', linkTitle: 'Its title' },
          { value: ' and ' },
          { value: 'Site', link: 'https://a.example', linkTitle: 'Its title' },
          { value: '.' },
        ],
      },
      {
        kind: 'text',
        shape: { kind: 'quote' },
        atoms: [
          { value: 'A ' },
          { value: 'quote', link: 'https://a.example', linkTitle: 'Its title' },
          { value: '.' },
        ],
      },
      {
        kind: 'text',
        shape: { kind: 'paragraph' },
        atoms: [{ value: 'picture.png', image: true }],
      },
    ]);
  });

  it('reads a reference with no definition as the words it is', () => {
    expect(readMarkdown('No [such][link].')).toEqual([
      { kind: 'text', shape: { kind: 'paragraph' }, atoms: [{ value: 'No [such][link].' }] },
    ]);
  });

  it('stops on what has no place in a project', () => {
    expect(() => readMarkdown('---')).toThrow(MarkdownError);
    expect(() => readMarkdown('<div>x</div>')).toThrow('has no place');
    expect(() => readMarkdown('a <b>x</b>')).toThrow('has no place');
    expect(() => readMarkdown('* a\n\n  ---\n')).toThrow('has no place');
    expect(() => readMarkdown('* ```\n  GET x\n  ```\n')).toThrow('has its words first');
    expect(() => readMarkdown('* * a\n* b\n')).toThrow('has its words first');
    expect(() => readMarkdown('* a\n\n  > b\n  >\n  > c\n')).toThrow('is one paragraph');
    expect(() => readMarkdown('> a\n>\n> ---\n')).toThrow('inside a quote');
    expect(() => readMarkdown('a[^1]\n\n[^1]: note\n\n    * item\n')).toThrow('in a footnote');
  });
});

function bug() {
  throw new TypeError('a bug');
}

describe('orStop', () => {
  it('hands on what stopped, and lets anything else through', () => {
    const stopped: string[] = [];
    orStop(
      () => {
        throw new MarkdownError('no place');
      },
      (message) => stopped.push(message),
    );
    expect(stopped).toEqual(['no place']);
    expect(() => orStop(bug, () => {})).toThrow(TypeError);
  });
});
