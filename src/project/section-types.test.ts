import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { draftFolder, findItem, indexBinder, openInMemory } from './project.ts';
import { inheritedType, levelIn, sectionTypes, typeCopy } from './section-types.ts';

/** A project in memory whose Draft holds Part, a folder that gives Scene its default type, and Scene holds Beat. */
async function project() {
  const { dir, files } = fixtureFiles({
    items: [
      {
        id: 'PART',
        type: 'Folder',
        title: 'Part',
        children: [{ id: 'SCENE', children: [{ id: 'BEAT' }] }],
      },
    ],
  });
  const made = await openInMemory(dir, files);
  const part = findItem(indexBinder(made.binder), 'PART');
  part.metadata = { ...emptyMetadata(), sectionType: { id: 'OWN', childDefault: 'GIVEN' } };
  return made;
}

describe('levelIn', () => {
  it('counts the items an item is under, and -1 for none', async () => {
    const made = await project();
    const index = indexBinder(made.binder);
    expect(levelIn(index, draftFolder(made))).toBe(0);
    expect(levelIn(index, findItem(index, 'SCENE'))).toBe(2);
    expect(levelIn(index, undefined)).toBe(-1);
  });
});

describe('inheritedType', () => {
  it('gives the default of the nearest folder above, or none', async () => {
    const made = await project();
    const index = indexBinder(made.binder);
    expect(inheritedType(index, findItem(index, 'SCENE'))).toBe('GIVEN');
    expect(inheritedType(index, draftFolder(made))).toBeUndefined();
  });
});

describe('sectionTypes', () => {
  it("gives each item its level, its type, and its subdocuments' default", async () => {
    const made = await project();
    const types = sectionTypes(made, findItem(indexBinder(made.binder), 'PART'));
    expect(types.get('PART')).toEqual({ level: 1, type: 'OWN', childDefault: 'GIVEN' });
    expect(types.get('SCENE')).toEqual({ level: 2, type: 'GIVEN', childDefault: undefined });
  });
});

/** Copies of the items under `item`, as objects of their own, by the source item's ID. */
function copiesOf(item: BinderItem): Map<string, BinderItem> {
  const copies = new Map<string, BinderItem>();
  const walk = (copy: BinderItem) => {
    copies.set(copy.id, copy);
    copy.children.forEach(walk);
  };
  walk(structuredClone(item));
  return copies;
}

describe('typeCopy', () => {
  it('keeps a type set by hand, and leaves to its default a type the copy takes anyway', async () => {
    const made = await project();
    const part = findItem(indexBinder(made.binder), 'PART');
    const copies = copiesOf(part);
    const chosen = new Map([
      ['PART', { now: 1, type: 'OWN', childDefault: 'GIVEN' }],
      ['SCENE', { now: 2, type: 'GIVEN', childDefault: undefined }],
      ['BEAT', { now: 3, type: 'GIVEN', childDefault: undefined }],
    ]);
    typeCopy(made, chosen, (id) => copies.get(id)!, part, undefined);
    expect(copies.get('PART')!.metadata?.sectionType).toEqual({ id: 'OWN', childDefault: 'GIVEN' });
    expect(copies.get('SCENE')!.metadata?.sectionType).toBeUndefined();
    expect(copies.get('BEAT')!.metadata?.sectionType).toBeUndefined();
  });

  it('sets a type by hand where the copy would take another', async () => {
    const made = await project();
    const part = findItem(indexBinder(made.binder), 'PART');
    const copies = copiesOf(part);
    copies.get('SCENE')!.metadata = { ...emptyMetadata(), sectionType: { id: 'STALE' } };
    const chosen = new Map([
      ['PART', { now: 1, type: 'OWN', childDefault: 'GIVEN' }],
      ['SCENE', { now: 2, type: 'OTHER', childDefault: undefined }],
      ['BEAT', { now: 3, type: 'GIVEN', childDefault: undefined }],
    ]);
    typeCopy(made, chosen, (id) => copies.get(id)!, part, undefined);
    expect(copies.get('SCENE')!.metadata?.sectionType).toEqual({ id: 'OTHER' });
  });

  it('gives an item with no type of its own only the default for what is under it', async () => {
    const made = await project();
    const part = findItem(indexBinder(made.binder), 'PART');
    const copies = copiesOf(part);
    const chosen = new Map([
      ['PART', { now: 1, type: undefined, childDefault: 'GIVEN' }],
      ['SCENE', { now: 2, type: 'GIVEN', childDefault: undefined }],
      ['BEAT', { now: 3, type: 'GIVEN', childDefault: undefined }],
    ]);
    typeCopy(made, chosen, (id) => copies.get(id)!, part, undefined);
    expect(copies.get('PART')!.metadata?.sectionType).toEqual({ id: '', childDefault: 'GIVEN' });
  });
});
