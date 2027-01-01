/** Lists in parts around the blocks that their items hold. */
import type { List, ListItem, RootContent } from 'mdast';
import { describe, expect, it } from 'vite-plus/test';
import { parsedTree } from './markdown-tree.ts';
import type { RawReason } from './raw-reasons.ts';
import { goesOn, heldPlace, splitLists } from './split-lists.ts';

/** An item in short: its words, and each list in it. */
const shortItem = (text: string, item: ListItem): string =>
  `${goesOn(item) ? '…' : ''}${item.children
    .map((child) =>
      child.type === 'list'
        ? shortList(text, child)
        : text.slice(child.position!.start.offset, child.position!.end.offset),
    )
    .join(' ')}`;

/** A list in short: whether it goes on, the number that it starts at, and its items. */
const shortList = (text: string, list: List): string =>
  `${goesOn(list) ? '…' : ''}${list.start ?? '*'}(${list.children.map((item) => shortItem(text, item)).join('|')})`;

/** A top-level node in short, with where it stands in a list. */
function short(text: string, node: RootContent): string {
  const place = heldPlace(node);
  const shown = node.type === 'list' ? shortList(text, node) : node.type;
  if (place === undefined) {
    return shown;
  }
  const numbers = place.numbers.map((number) => number ?? '*').join('.');
  return [shown, `in ${place.level}`, numbers, place.why].filter(Boolean).join(' ');
}

/** The parts of a text's lists, in short, where some words are such as a project can't hold. */
function parts(text: string, lost: Record<string, RawReason> = {}): string[] {
  const places = Object.entries(lost).map(([words, why]) => [text.indexOf(words), why] as const);
  return splitLists(parsedTree(text), new Map(places)).children.map((node) => short(text, node));
}

const CODE = '```\nx\n```';

/** Text further in by some spaces. */
const inBy = (columns: number, text: string) => text.replaceAll(/^/gm, ' '.repeat(columns));

describe('splitLists', () => {
  it.each([
    ['a list with inner lists', '* a\n  * b\n* c\n', ['*(a *(b)|c)']],
    ['a second paragraph of an outer item', '* a\n\n  b\n* c\n', ['*(a b|c)']],
    ['an item with no words', '*\n* c\n', ['*(|c)']],
    ['a paragraph', 'a\n', ['paragraph']],
  ])('leaves %s whole', (_, text, whole) => {
    expect(parts(text)).toEqual(whole);
  });

  it('sets a block of an item apart, and goes on by the number of the next item', () => {
    expect(parts(`3. a\n\n${inBy(3, CODE)}\n\n   b\n4. c\n5. d\n`)).toEqual([
      '3(a)',
      'code in 1 3',
      'paragraph in 1 3',
      '…4(c|d)',
    ]);
  });

  it('sets a second paragraph of an inner item apart, under the items above it', () => {
    expect(parts('1. a\n   * b\n\n     c\n   * d\n   * e\n2. f\n')).toEqual([
      '1(a *(b))',
      'paragraph in 2 1.*',
      '…1(……*(d|e)|f)',
    ]);
  });

  it('keeps an item with no words in a list with a block', () => {
    expect(parts(`*\n* a\n\n${inBy(2, CODE)}\n`)).toEqual(['*(|a)', 'code in 1 *']);
  });

  it('sets an item that starts with a list apart, with all that it holds', () => {
    expect(parts('* * a\n  * b\n* c\n')).toEqual(['*(*(a|b)) in 0 itemFirst', '…*(c)']);
    expect(parts('* a\n* 1. b\n\n  c\n* d\n')).toEqual([
      '*(a)',
      '*(1(b) c) in 0 itemFirst',
      '…*(d)',
    ]);
    expect(parts('* a\n  * * b\n  * c\n')).toEqual([
      '*(a)',
      '*(*(b)) in 1 * itemFirst',
      '…*(……*(c))',
    ]);
  });

  it('starts a list after another one in the same item', () => {
    expect(parts(`* a\n  * b\n  + c\n\n${inBy(4, CODE)}\n`)).toEqual([
      '*(a *(b) *(c))',
      'code in 2 *.*',
    ]);
  });

  it('opens each list on the way down to an inner item after a block', () => {
    expect(parts(`* a\n  * b\n    * c\n\n${inBy(6, CODE)}\n    * d\n* e\n`)).toEqual([
      '*(a *(b *(c)))',
      'code in 3 *.*.*',
      '…*(……*(……*(d))|e)',
    ]);
  });

  it('sets the start of an item apart where it is a block, and the rest of its list goes on', () => {
    expect(parts('* > q\n\n  w\n* b\n')).toEqual([
      '*(> q) in 0 itemFirst',
      'paragraph in 1 *',
      '…*(b)',
    ]);
    expect(parts('* * > q\n* b\n')).toEqual(['*(*(> q)) in 0 itemFirst', '…*(b)']);
  });

  it('sets an item apart whose words are lost, and keeps its inner list where a part has the number', () => {
    const text = '1. a\n2. b\n   * c\n3. d\n';
    expect(parts(text, { '2. b': 'html' })).toEqual(['1(a)', '2(b) in 0 html', '…2(…*(c)|d)']);
    expect(parts('1. a\n   * c\n2. d\n', { '1. a': 'html' })).toEqual([
      '1(a *(c)) in 0 html',
      '…2(d)',
    ]);
  });

  it('sets a later paragraph apart whose words are lost', () => {
    expect(parts('* a\n\n  b\n\n  c\n', { b: 'html' })).toEqual([
      '*(a)',
      'paragraph in 1 *',
      'paragraph in 1 *',
    ]);
  });
});
