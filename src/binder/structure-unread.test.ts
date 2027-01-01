/**
 * The binder's structure and an item's notes, over files held by their paths alone: each reads only
 * the files that it needs.
 */
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { adaptiveTitleAsync, flatten } from '../project/project.ts';
import type { BinderItem } from './binder-item.ts';
import { readNotesAsync } from './binder-edit.ts';
import { projectStructureAsync } from './structure.ts';

/** A folder F with a titled A and an untitled B in it, then an untitled C. */
const fixture = () =>
  fixtureFiles({
    items: [
      {
        id: 'F',
        title: 'Folder',
        type: 'Folder',
        children: [
          { id: 'A', title: 'One', text: 'one', notes: String.raw`noted\par and more` },
          { id: 'B', text: 'named by its text' },
        ],
      },
      { id: 'C', synopsis: 'Named by its synopsis' },
    ],
  });

describe('projectStructureAsync', () => {
  it('gives the titles in binder order, and reads untitled items alone', async () => {
    const { project, documents, asked } = await unreadVersion(fixture());
    const [draft] = await projectStructureAsync(project, documents.promises);
    expect(flatten(draft!.children).map(({ title }) => title)).toEqual([
      'Folder',
      'One',
      'named by its text',
      'Named by its synopsis',
    ]);
    expect(asked.map((file) => file.split('/')[2])).toEqual(['B', 'C']);
  });

  it('goes on past a read that fails where its caller gives another title', async () => {
    const { project, documents, locked } = await unreadVersion(fixture());
    locked.add('Files/Data/B/content.rtf');
    const titleOf = (item: BinderItem) =>
      adaptiveTitleAsync(item, documents.promises).catch(() => 'Not read');
    const [draft] = await projectStructureAsync(project, documents.promises, titleOf);
    expect(flatten(draft!.children).map(({ title }) => title)).toEqual([
      'Folder',
      'One',
      'Not read',
      'Named by its synopsis',
    ]);
  });

  it('stops on a read that fails, and calls no item untitled for it', async () => {
    const { project, documents, locked } = await unreadVersion(fixture());
    locked.add('Files/Data/B/content.rtf');
    await expect(projectStructureAsync(project, documents.promises)).rejects.toThrow(
      refusalOf('Files/Data/B/content.rtf'),
    );
  });
});

describe('readNotesAsync', () => {
  it("gives an item's notes, a paragraph to a line, and reads them alone", async () => {
    const { project, documents, asked } = await unreadVersion(fixture());
    const notes = await readNotesAsync(project, documents.promises, 'A');
    expect(notes).toBe('noted\nand more');
    expect(asked).toEqual(['Files/Data/A/notes.rtf']);
    expect(await readNotesAsync(project, documents.promises, 'B')).toBe('');
  });
});
