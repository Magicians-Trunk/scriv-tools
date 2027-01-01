import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { convertItem } from './binder-convert.ts';
import { ItemRefusedError } from './item-refused.ts';

async function opened() {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'F', title: 'Folder', type: 'Folder', children: [{ id: 'A', title: 'A' }] }],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
  });
  const project = await openInMemory(dir, files);
  const item = (id: string) => findItem(indexBinder(project.binder), id);
  return { dir, files, project, item };
}

describe('convertItem', () => {
  it('turns a folder into a file group and back, keeping what is under it and its text', async () => {
    const { dir, files, project, item } = await opened();
    convertItem(item('F'), 'Text');
    await saveProject(project);
    const reopened = await openInMemory(dir, files);
    const again = findItem(indexBinder(reopened.binder), 'F');
    expect(again).toMatchObject({ type: 'Text', textSettings: { textSelection: [0, 0] } });
    expect(again.children.map(({ id }) => id)).toEqual(['A']);
    convertItem(again, 'Folder');
    expect(again.type).toBe('Folder');
    expect(again.textSettings).toEqual({ textSelection: [0, 0] });
  });

  it('refuses what is neither a text nor a folder', async () => {
    const { item } = await opened();
    expect(() => convertItem(item('T'), 'Folder')).toThrow(
      new ItemRefusedError(
        item('T'),
        'is neither a text nor a folder, so scriv-tools cannot convert it.',
      ),
    );
  });
});
