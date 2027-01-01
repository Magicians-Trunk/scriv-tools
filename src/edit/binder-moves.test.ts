import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { draftFolder, openInMemory } from '../project/project.ts';
import { putItem, takeItem } from './binder-moves.ts';

/** A project in memory whose Draft holds a folder A, with B in it, and C. */
async function project() {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', type: 'Folder', children: [{ id: 'B' }] }, { id: 'C' }],
  });
  return await openInMemory(dir, files);
}

const ids = (items: { id: string }[]) => items.map(({ id }) => id);

describe('takeItem', () => {
  it('takes an item from where it is, and gives it back', async () => {
    const held = await project();
    expect(takeItem(held, 'B').id).toBe('B');
    expect(ids(draftFolder(held).children[0]!.children)).toEqual([]);
  });

  it('stops on an item the binder does not have', async () => {
    const held = await project();
    expect(() => takeItem(held, 'NONE')).toThrow('The binder has no item NONE.');
  });
});

describe('putItem', () => {
  it('puts an item at a place under a parent, or at the top of the binder', async () => {
    const held = await project();
    const draft = draftFolder(held);
    putItem(held, takeItem(held, 'C'), 'A', 0);
    expect(ids(draft.children[0]!.children)).toEqual(['C', 'B']);
    putItem(held, takeItem(held, 'B'), undefined, 0);
    expect(held.binder[0]!.id).toBe('B');
  });

  it('stops on a parent the binder does not have', async () => {
    const held = await project();
    expect(() => putItem(held, takeItem(held, 'C'), 'NONE', 0)).toThrow(
      'The binder has no item NONE.',
    );
  });
});
