/**
 * The calls that select, search, replace, copy and paste, over files held by their path alone: each
 * reads only the files that it needs, and one that fails to read changes nothing.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { link } from '../../test/rtf-builder.ts';
import { findItems, findText } from '../binder/selector.ts';
import { copyItems } from './copy-items.ts';
import { filesUnderAsync, pathsUnder } from './files.ts';
import { linksLeftBehind } from './links-left-behind.ts';
import { pasteItems } from './paste-items.ts';
import { makeReplace, planReplace } from './project-replace.ts';
import type { ProjectReplace } from './project-replace.ts';
import { searchProject } from './project-search.ts';
import { draftFolder, findItem, indexBinder } from './project.ts';
import { EVERYTHING, plainSearch } from './search-settings.ts';
import type { SearchPart } from './search-settings.ts';
import { copySection, newProjectFromSection } from './section-copy.ts';
import { newFromTemplate } from './template-items.ts';
import { MACHINE } from '../../test/written-on.ts';

/**
 * A project held by its paths alone, once open: a folder F with A and B in it, then C, which has no
 * title. It gives the reads made since, each by its path inside the project.
 *
 * @param folder - Its `.scriv` folder, for a test with two projects.
 */
async function opened(folder?: string) {
  const fixture = fixtureFiles(
    {
      items: [
        {
          id: 'F',
          title: 'Folder',
          type: 'Folder',
          children: [
            {
              id: 'A',
              title: 'Sam one',
              text: `Sam and ${link('scrivlnk://C', 'more')}`,
              notes: 'Sam noted',
              synopsis: 'About Sam',
            },
            { id: 'B', title: 'Two', text: 'Sam too' },
          ],
        },
        { id: 'C', text: 'third' },
      ],
    },
    folder,
  );
  const { documents, ...version } = await unreadVersion(fixture);
  return { ...version, documents: documents.promises };
}

const data = (...files: string[]) => files.map((file) => `Files/Data/${file}`);

/** The reads of items' own files. */
const documentsIn = (reads: string[]) => reads.filter((file) => file.startsWith('Files/Data/'));

/** A search of these parts of each item alone. */
const lookIn = (...parts: SearchPart[]) => ({ lookIn: { ...EVERYTHING, parts } });

/** A replace of Sam by Jo, in what `affect` names. */
const samByJo = (affect: ProjectReplace['affect']): ProjectReplace => ({
  settings: plainSearch('Sam'),
  with: 'Jo',
  affect,
});

describe('a selector', () => {
  it('reads an untitled item on its path alone, and no file for an ID', async () => {
    const { project, documents, asked } = await opened();
    await findItems(project, documents, { kind: 'id', id: 'A' });
    await findItems(project, documents, { kind: 'path', path: 'Draft/Folder/Two' });
    expect(asked).toEqual(data('C/content.rtf'));
    const [third] = await findItems(project, documents, { kind: 'path', path: 'Draft/third' });
    expect(third!.id).toBe('C');
    expect(asked).toEqual(data('C/content.rtf'));
  });

  it('reads the text of the items that it looks in, one after another', async () => {
    const { project, documents, asked } = await opened();
    const index = indexBinder(project.binder);
    const items = ['B', 'A'].map((id) => findItem(index, id));
    const places = await findText(items, documents, { kind: 'text', text: 'Sam' });
    expect(places.map(({ item }) => item.id)).toEqual(['B', 'A']);
    expect(asked).toEqual(data('B/content.rtf', 'A/content.rtf'));
  });

  it('stops on a read that fails, and does not say that nothing matches', async () => {
    const { project, documents, locked } = await opened();
    locked.add('Files/Data/C/content.rtf');
    const selector = { kind: 'path', path: 'Draft/third' } as const;
    await expect(findItems(project, documents, selector)).rejects.toThrow(
      refusalOf('Files/Data/C/content.rtf'),
    );
  });
});

describe('a project search', () => {
  it('reads only the files of the parts that it looks in, and lists in binder order', async () => {
    const { project, documents, asked } = await opened();
    const titles = await searchProject(project, documents, plainSearch('Sam'), lookIn('Title'));
    expect(titles.map(({ item }) => item.id)).toEqual(['A']);
    expect(asked).toEqual([]);
    const texts = await searchProject(project, documents, plainSearch('Sam'), lookIn('Text'));
    expect(texts.map(({ item }) => item.id)).toEqual(['A', 'B']);
    expect(asked).toEqual(data('A/content.rtf', 'B/content.rtf', 'C/content.rtf'));
  });

  it('stops on a read that fails', async () => {
    const { project, documents, locked } = await opened();
    locked.add('Files/Data/B/content.rtf');
    await expect(searchProject(project, documents, plainSearch('Sam'))).rejects.toThrow(
      refusalOf('Files/Data/B/content.rtf'),
    );
  });
});

describe('a project replace', () => {
  it('reads the parts that it changes alone', async () => {
    const { project, documents, asked } = await opened();
    const plan = await planReplace(project, documents, samByJo(['Title', 'Notes', 'Synopsis']));
    expect(plan.map(({ item, count }) => [item.id, count])).toEqual([['A', 3]]);
    expect(asked).toEqual(data('A/notes.rtf', 'A/synopsis.txt'));
  });

  it('changes a project whose files it holds by their path alone', async () => {
    const { project, documents } = await opened();
    const plan = await planReplace(project, documents, samByJo(['Title', 'Text']));
    const fresh = await opened();
    const done = await makeReplace(project, fresh.documents, plan);
    expect(fresh.asked).toEqual(data('A/content.rtf', 'B/content.rtf'));
    expect(done).toMatchObject({ replaced: 3, left: 0, texts: ['A', 'B'] });
    expect([...done.changes.keys()]).toEqual(['A', 'B']);
  });

  it('changes no title where a read fails', async () => {
    const { project, documents } = await opened();
    const plan = await planReplace(project, documents, samByJo(['Title', 'Text']));
    const { documents: failing, locked } = await opened();
    locked.add('Files/Data/B/content.rtf');
    const binder = structuredClone(project.binder);
    await expect(makeReplace(project, failing, plan)).rejects.toThrow(
      refusalOf('Files/Data/B/content.rtf'),
    );
    expect(project.binder).toEqual(binder);
  });
});

describe('a copy of items', () => {
  it('reads the files of the items copied alone, in binder order', async () => {
    const { project, asked } = await opened();
    const { files } = await copyItems(project, ['B', 'A']);
    const copied = files.map(([file]) => file);
    expect(copied).toEqual(data('A/content.rtf', 'A/notes.rtf', 'A/synopsis.txt', 'B/content.rtf'));
    expect(asked.slice(0, copied.length)).toEqual(copied);
    expect(asked.some((file) => file.includes('/C/'))).toBe(false);
  });

  it('stops on a read that fails, and copies no part of the items', async () => {
    const { project, locked } = await opened();
    locked.add('Files/Data/A/notes.rtf');
    await expect(copyItems(project, ['A'])).rejects.toThrow(refusalOf('Files/Data/A/notes.rtf'));
  });

  it('goes into a project with no read of its files', async () => {
    const { project: source } = await opened();
    const { project, asked } = await opened();
    const copied = await copyItems(source, ['A']);
    expect(await linksLeftBehind(copied)).toEqual([
      { id: 'A', title: 'Sam one', links: 1, words: ['more'] },
    ]);
    const pasted = await pasteItems(project, copied, { parent: draftFolder(project) });
    expect(asked).toEqual([]);
    const [id] = pasted.ids;
    expect(pasted.documents.get(id!)).toMatchObject({ synopsis: 'About Sam' });
  });

  it('changes nothing in the project where a copied document does not read', async () => {
    const { project: source, files: theirs } = await opened();
    await theirs.writeAll([
      [`${source.dir}/Files/Data/A/content.comments`, new TextEncoder().encode('<No/>')],
    ]);
    const copied = await copyItems(source, ['A']);
    const { project, files } = await opened();
    const binder = structuredClone(project.binder);
    const where = { parent: draftFolder(project) };
    await expect(pasteItems(project, copied, where)).rejects.toThrow('content.comments');
    expect(project.binder).toEqual(binder);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('makes a new item from a template, with the template’s files alone read', async () => {
    const { project, asked } = await opened();
    project.templateFolderId = 'F';
    await newFromTemplate(project, 'B', { parent: draftFolder(project) });
    expect(documentsIn(asked)).toEqual(data('B/content.rtf'));
  });
});

describe('a copy of a section', () => {
  it('takes the place of an item, and reads none of the files that it removes', async () => {
    const { project: source, asked: sourceAsked } = await opened();
    const { project: target, files, asked } = await opened('/work/Other.scriv');
    const replace = findItem(indexBinder(target.binder), 'A');
    const copied = await copySection(source, 'B', target, { replace });
    expect(copied.renamed).toHaveLength(1);
    expect(documentsIn(sourceAsked)).toEqual(data('B/content.rtf'));
    expect(documentsIn(asked)).toEqual([]);
    expect(files.takeChanges().removed.size).toBe(0);
  });

  it('puts an item back under its own ID, and removes what its copy lacks with no read', async () => {
    const { project: source } = await opened();
    await source.files.writeAll([[`${source.dir}/Files/Data/A/notes.rtf`, undefined]]);
    const { project: target, files, asked } = await opened('/work/Other.scriv');
    const replace = findItem(indexBinder(target.binder), 'A');
    const copied = await copySection(source, 'A', target, { replace });
    expect(copied.id).toBe('A');
    expect(documentsIn(asked)).toEqual([]);
    expect([...files.takeChanges().removed]).toEqual([`${target.dir}/Files/Data/A/notes.rtf`]);
  });

  it('becomes a new project, with no other document of its source read', async () => {
    const { project, asked } = await opened();
    const made = await newProjectFromSection(project, 'B', '/made', 'New', MACHINE);
    expect(made.written).toContain('/made/New.scriv/Files/Data/B/content.rtf');
    expect(documentsIn(asked)).toEqual(data('B/content.rtf'));
  });
});

describe('the files under a folder', () => {
  it('come with their bytes, folder by folder in the order of their names', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text: 'one', notes: 'two', synopsis: 'three' }],
    });
    const paths = [
      'Files/Data/A/content.rtf',
      'Files/Data/A/notes.rtf',
      'Files/Data/A/synopsis.txt',
      'Files/styles.xml',
      'Fixture.scrivx',
      'Settings/Compile Formats/Fixture-Format.scrformat',
      'Settings/compile.xml',
    ];
    expect(await pathsUnder(files.promises, dir)).toEqual(paths);
    expect(await filesUnderAsync(files.promises, dir)).toEqual(
      await Promise.all(
        paths.map(async (file) => [file, await files.promises.readFile(path.join(dir, file))]),
      ),
    );
  });

  it('leave out what the caller leaves out, with no read of it', async () => {
    const { project, files, asked } = await opened();
    const folder = path.join(project.dir, 'Files/Data/A');
    const found = await filesUnderAsync(files.promises, folder, (file) => file === 'content.rtf');
    expect(found.map(([file]) => file)).toEqual(['notes.rtf', 'synopsis.txt']);
    expect(asked).toEqual(data('A/notes.rtf', 'A/synopsis.txt'));
  });

  it('list with no read', async () => {
    const { project, files, asked } = await opened();
    expect(await pathsUnder(files.promises, path.join(project.dir, 'Files/Data/B'))).toEqual([
      'content.rtf',
    ]);
    expect(asked).toEqual([]);
  });
});
