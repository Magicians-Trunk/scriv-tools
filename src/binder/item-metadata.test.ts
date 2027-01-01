import { describe, expect, it } from 'vite-plus/test';
import { emptyMetadata, newBinderItem } from './binder-item.ts';
import type { ItemMetadata } from './binder-item.ts';
import { changedMetadata, setCustomValue } from './item-metadata.ts';

const LABELLED: ItemMetadata = { ...emptyMetadata(), labelId: '1' };

/** A new item with this metadata, or with none. */
function itemWith(metadata: ItemMetadata | undefined) {
  const { metadata: _new, ...bare } = newBinderItem('Text');
  return metadata === undefined ? bare : { ...bare, metadata };
}

describe('changedMetadata', () => {
  it('is none where a change leaves none', () => {
    expect(changedMetadata(LABELLED, emptyMetadata())).toBeUndefined();
  });

  it('is what the change leaves', () => {
    expect(changedMetadata(undefined, LABELLED)).toBe(LABELLED);
  });

  it('is as the item had it where nothing changed: empty metadata, or none', () => {
    const empty = emptyMetadata();
    expect(changedMetadata(empty, emptyMetadata())).toBe(empty);
    expect(changedMetadata(undefined, emptyMetadata())).toBeUndefined();
  });
});

describe('setCustomValue', () => {
  it('gives an item with no metadata a value, and takes the metadata away with its last value', () => {
    const item = itemWith(undefined);
    setCustomValue(item, 'place', 'sea');
    expect(item).toMatchObject({ metadata: { includeInCompile: false, custom: { place: 'sea' } } });
    setCustomValue(item, 'place', undefined);
    expect(item).not.toHaveProperty('metadata');
  });

  it('keeps the other values', () => {
    const item = itemWith({ ...LABELLED, custom: { place: 'sea', time: 'noon' } });
    setCustomValue(item, 'place', undefined);
    expect(item).toHaveProperty('metadata', { ...LABELLED, custom: { time: 'noon' } });
  });
});
