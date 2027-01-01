/** The merge of three versions of a binder, over made-up versions that a seed gives. */
import { describe, expect, it, vi } from 'vite-plus/test';
import { versionsOf } from '../../test/seeded-binders.ts';
import { emptyMetadata, newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem, ItemMetadata } from '../binder/binder-item.ts';
import { mergeBinder } from './binder-merge.ts';
import type { BinderConflict } from './binder-merge.ts';
import type { ValueConflict } from './value-compare.ts';

/** Merges the versions of a seed: the binder, and each conflict in the order that the merge lists them. */
function mergedOf(seed: number, size: number) {
  const { base, ours, theirs } = versionsOf(seed, size);
  const conflicts: BinderConflict[] = [];
  const values: ValueConflict[] = [];
  const binder = mergeBinder(base, ours, theirs, conflicts, values);
  return { binder, conflicts, values };
}

/** The titles of items, in order, each with those inside it in brackets. */
const outline = (items: BinderItem[]): string =>
  items
    .map(({ title, children }) => (children.length > 0 ? `${title}(${outline(children)})` : title))
    .join(' ');

/** How often a merge of a binder of this size goes through a map, or through a list for one value. */
function looks(size: number): number {
  const iterated = vi.spyOn(Map.prototype, Symbol.iterator);
  const searched = vi.spyOn(Array.prototype, 'includes');
  mergedOf(1, size);
  const count = iterated.mock.calls.length + searched.mock.calls.length;
  iterated.mockRestore();
  searched.mockRestore();
  return count;
}

/** How many items the base of each made-up binder has. */
const SIZE = 7;

/** What each seed's merge gives: ours edited it `by o`, and theirs `by t`. */
const MERGED: [seed: number, binder: string, conflicts: string[]][] = [
  [3, 'b0 by o b1(o2 b2 o1 b3(b4 o5)) b6 t3 b5 o0', ['removed b0']],
  [4, 'o3 b4 by t b0 by o b1 b2 b3(b5) b6', ['removed b5', 'moved b4']],
  [11, 'b5(b6 by t by t) b4(b3) b1(b2 by t(b0 by o by o))', ['order', 'value binder.b0.title']],
  [13, 'b0(t1) b1(b2) b6 by t t5 b3(b4)', ['removed b1', 'moved b4']],
  [14, 'b5 b4 by t by t b0(b6(b2 by t o5)) b3 b1 by t', ['order']],
  [41, 'b0(b5 b3(b4 by t t3)) b2 by o(b6 t0)', ['loop b0']],
  [79, 'b5 b0 b1 by t(b2) b3 by o(b4 b6)', ['value binder.b3.title']],
  [286, 't4 b4 b1 by t(b2 b3(b6)) t2(b5)', ['removed b5', 'loop b3']],
];

describe('a merge of a binder that both sides edited', () => {
  it.each(MERGED)('puts each item in its place, from seed %i', (seed, expected, listed) => {
    const { binder, conflicts, values } = mergedOf(seed, SIZE);
    expect(outline(binder)).toBe(expected);
    expect([
      ...conflicts.map(({ reason, item }) => `${reason} ${item}`.trim()),
      ...values.map(({ path }) => `value ${path.join('.')}`),
    ]).toEqual(listed);
  });

  it('goes through the lists of the items no more often for a large binder', () => {
    expect(looks(80)).toBe(looks(8));
  });
});

/** The metadata that a merge gives an item, from that of each side. */
function metadataOf(...sides: [ItemMetadata?, ItemMetadata?, ItemMetadata?]) {
  const { metadata: _new, ...bare } = newBinderItem('Text', 'One');
  const [base, ours, theirs] = [0, 1, 2].map((at): BinderItem[] => {
    const metadata = sides[at];
    return [metadata === undefined ? bare : { ...bare, metadata }];
  });
  const [merged] = mergeBinder(base!, ours!, theirs!, [], []);
  return merged!.metadata;
}

describe('the metadata of a merged item', () => {
  const labelled = { ...emptyMetadata(), labelId: '1' };

  it('is none where one side took the last of it', () => {
    expect(metadataOf(labelled, undefined, labelled)).toBeUndefined();
    expect(metadataOf(labelled, labelled, undefined)).toBeUndefined();
  });

  it('stays as our side has it where nothing changed', () => {
    expect(metadataOf(emptyMetadata(), emptyMetadata(), emptyMetadata())).toEqual(emptyMetadata());
    expect(metadataOf()).toBeUndefined();
  });

  it('is what a side gave an item that had none', () => {
    expect(metadataOf(undefined, undefined, labelled)).toEqual(labelled);
  });
});
