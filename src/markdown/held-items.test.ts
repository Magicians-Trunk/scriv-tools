import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import { openInMemory } from '../project/project.ts';
import { heldItems, hold, placeFor } from './held-items.ts';

/** A folder with an item under it, and a second item with the same path in the custom field. */
const ITEMS: ItemSpec[] = [
  { id: 'F', type: 'Folder', children: [{ id: 'A', custom: { place: 'one.md' } }] },
  { id: 'B', custom: { place: 'one.md' } },
];

/** The project of ITEMS, and its items as held. */
async function opened() {
  const { dir, files } = fixtureFiles({
    items: ITEMS,
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });
  const project = await openInMemory(dir, files);
  return { project, items: heldItems(project, 'place') };
}

describe('the held items of a binder', () => {
  it('give the first item in binder order with an ID or a path', async () => {
    const { items } = await opened();
    expect(items.byPath.get('one.md')).toBe(items.byId.get('A'));
    const first = items.byId.get('B');
    hold(items, { ...newBinderItem('Text'), id: 'B' });
    expect(items.byId.get('B')).toBe(first);
  });

  it('hold no path with no custom field', async () => {
    const { project } = await opened();
    expect(heldItems(project).byPath.size).toBe(0);
  });

  it('place an item under another, beside one in a folder, and beside one at the root level', async () => {
    const { project, items } = await opened();
    const item = newBinderItem('Text');
    const [folder, inside] = [items.byId.get('F')!, items.byId.get('A')!];
    const draft = items.byId.get('DRAFT')!;
    expect(placeFor(project, items, { item, parent: folder })).toEqual({ parent: folder });
    expect(placeFor(project, items, { item, beside: inside, zone: 'after' })).toEqual({
      parent: folder,
      index: 1,
    });
    expect(placeFor(project, items, { item, beside: inside, zone: 'before' })).toEqual({
      parent: folder,
      index: 0,
    });
    const at = project.binder.indexOf(draft);
    expect(placeFor(project, items, { item, beside: draft, zone: 'after' })).toEqual({
      parent: undefined,
      index: at + 1,
    });
  });
});
