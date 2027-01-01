import * as path from 'pathe';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { applyProjectEdits } from '../edit/project-edits.ts';
import type { ProjectEdit } from '../edit/project-edit-types.ts';
import { readTextAsync, textBytes } from './files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { diskCalls } from './local-files.ts';
import { memoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { checksumOf, SEARCH_INDEX } from './search-index.ts';
import { addSnapshot, readSnapshots } from './snapshots.ts';
import { NO_WAY_PAST, UnsupportedError } from './unsupported.ts';
import { unreadList } from '../xml/xml-codec.ts';
import { isThere } from './file-reads.ts';

/**
 * A project with an item that has text, notes, a synopsis and a comment, a child, and a PDF, and
 * a Trash folder.
 */
const PROJECT: FixtureOptions = {
  items: [
    {
      id: 'A',
      title: 'Chapter',
      text: 'one',
      notes: 'said',
      synopsis: 'In short.',
      comment: { id: 'C', text: 'Why?' },
      children: [{ id: 'B', title: 'Scene', text: 'two' }],
    },
    { id: 'M', title: 'Scan', type: 'PDF', file: { extension: 'pdf', content: '%PDF' } },
    { id: 'K', title: 'Kept', text: 'three' },
  ],
  topLevel: [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }],
};

/** The project in memory. */
const project = () => fixtureFiles(PROJECT);

const data = (dir: string, id: string) => path.join(dir, 'Files', 'Data', id);

/** The project file of the project in `dir`. */
const scrivxOf = (dir: string, files: MemoryFiles) =>
  [...files.stamps().keys()].find(
    (file) => path.dirname(file) === dir && file.endsWith('.scrivx'),
  )!;

/** Makes edits on the project, as `apply` does, and saves it. */
async function applied(dir: string, edits: ProjectEdit[], files: MemoryFiles) {
  const opened = await openInMemory(dir, files);
  const documents = projectDocuments(dir, files);
  const changes = await applyProjectEdits({ project: opened, documents }, edits);
  return await saveProject(opened, changes);
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** The entry of an item in the search index. */
const entryOf = (id: string) =>
  `\n        <Document ID="${id}">\n            <Title>${id}</Title>\n        </Document>`;

/** A search index with an entry for each item. */
const indexOf = (...ids: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<SearchIndexes Version="1.0">\n    <Documents>${ids.map(entryOf).join('')}\n    </Documents>\n</SearchIndexes>`;

describe('a save that takes items out of the binder', () => {
  it('refuses a file extension that climbs out of its folder, removing no other item’s file', async () => {
    const { dir, files } = project();
    const opened = await openInMemory(dir, files);
    const scrivx = scrivxOf(dir, files);
    const strange = 'x/../../K/content.rtf';
    await files.writeAll([
      [
        scrivx,
        textBytes(
          (await readTextAsync(files.promises, scrivx)).replace(
            '<FileExtension>pdf</FileExtension>',
            `<FileExtension>${strange}</FileExtension>`,
          ),
        ),
      ],
    ]);
    const documents = projectDocuments(dir, files);
    const taken = await applyProjectEdits({ project: opened, documents }, [
      { kind: 'remove-item', item: 'M' },
    ]);
    const crafted = await readTextAsync(files.promises, scrivx);
    await expect(saveProject(opened, taken)).rejects.toThrow(
      new UnsupportedError(
        `a write of the project file, which on disk now holds the file extension "${strange}"`,
        NO_WAY_PAST,
      ),
    );
    expect(await readTextAsync(files.promises, scrivx)).toBe(crafted);
    // Opened as it is, it reads, with the extension as what the library does not know.
    expect(unreadList((await openInMemory(dir, files)).unsupported.scrivx)).toEqual([
      `the file extension "${strange}"`,
    ]);
    expect(await files.promises.readdir(data(dir, 'K'))).toEqual(['content.rtf']);
  });

  it('removes their folders, each file Scrivener keeps there first', async () => {
    const { dir, files } = project();
    const known = ['content.rtf', 'notes.rtf', 'synopsis.txt', 'content.comments'];
    expect((await files.promises.readdir(data(dir, 'A'))).toSorted()).toEqual(known.toSorted());
    const { removed } = await applied(
      dir,
      [
        { kind: 'remove-item', item: 'A' },
        { kind: 'remove-item', item: 'M' },
      ],
      files,
    );
    for (const id of ['A', 'B', 'M']) {
      expect(await isThere(files.promises, data(dir, id))).toBe(false);
    }
    expect(await files.promises.readdir(data(dir, 'K'))).toEqual(['content.rtf']);
    expect(removed.toSorted()).toEqual(
      [
        ...known.map((file) => path.join(data(dir, 'A'), file)),
        path.join(data(dir, 'B'), 'content.rtf'),
        path.join(data(dir, 'M'), 'content.pdf'),
      ].toSorted(),
    );
  });

  it('refuses an item ID that is not a binder ID, removing nothing outside the Data folder', async () => {
    const { dir, files } = project();
    const opened = await openInMemory(dir, files);
    const file = scrivxOf(dir, files);
    await files.writeAll([
      [
        file,
        textBytes((await readTextAsync(files.promises, file)).replace('UUID="K"', 'UUID="../K"')),
      ],
    ]);
    const refusal = 'a write of the project file, which on disk now holds the item ID "../K"';
    await expect(saveProject(opened)).rejects.toThrow(new UnsupportedError(refusal, NO_WAY_PAST));
    await expect(saveProject(await openInMemory(dir, files))).rejects.toThrow(
      /the item ID "\.\.\/K"/u,
    );
    expect(await files.promises.readdir(data(dir, 'K'))).toEqual(['content.rtf']);
  });

  it('keeps the folder of an item moved to the Trash', async () => {
    const { dir, files } = project();
    const { removed } = await applied(
      dir,
      [{ kind: 'move-item', item: 'A', parent: 'TRASH', index: 0 }],
      files,
    );
    expect(removed).toEqual([]);
    expect(await files.promises.readdir(data(dir, 'A'))).toHaveLength(4);
    expect(await files.promises.readdir(data(dir, 'B'))).toEqual(['content.rtf']);
  });

  it('leaves a file another app put in the folder, and so the folder', async () => {
    const { dir, files } = project();
    await files.writeAll([[path.join(data(dir, 'A'), 'theirs.txt'), textBytes('mine')]]);
    await applied(dir, [{ kind: 'remove-item', item: 'A' }], files);
    expect(await files.promises.readdir(data(dir, 'A'))).toEqual(['theirs.txt']);
  });

  it('removes them as the save’s own changes, for files held in memory', async () => {
    const { dir, files } = project();
    const onDisk = (['open', 'rename', 'rm', 'rmdir'] as const).map((change) =>
      vi.spyOn(diskCalls, change),
    );
    await applied(dir, [{ kind: 'remove-item', item: 'B' }], files);
    const { removed } = files.takeChanges();
    expect([...removed]).toEqual([path.join(data(dir, 'B'), 'content.rtf')]);
    expect(await isThere(files.promises, data(dir, 'B'))).toBe(false);
    for (const change of onDisk) {
      expect(change).not.toHaveBeenCalled();
    }
  });

  it('takes their docs.checksum lines out, and keeps a line of an item the binder never had', async () => {
    const { dir, files } = project();
    const sums = path.join(dir, 'Files', 'Data', 'docs.checksum');
    const kept = `k/content.rtf=${checksumOf(await files.promises.readFile(path.join(data(dir, 'K'), 'content.rtf')))}`;
    const theirs = 'z/content.rtf=11\r\n';
    const text = `a/content.rtf=1\na/content.comments=2\nb/content.rtf=3\n${kept}\n${theirs}`;
    await files.writeAll([[sums, new TextEncoder().encode(text)]]);
    await applied(dir, [{ kind: 'remove-item', item: 'A' }], files);
    expect(new TextDecoder().decode(await files.promises.readFile(sums))).toBe(
      `a/content.comments=2\n${kept}\n${theirs}`,
    );
  });

  it('takes their entries out of the search index, and goes on so in the next save', async () => {
    const { dir, files } = project();
    const index = path.join(dir, SEARCH_INDEX);
    await files.writeAll([[index, textBytes(indexOf('A', 'B', 'K', 'GONE'))]]);
    const { records } = await applied(dir, [{ kind: 'remove-item', item: 'A' }], files);
    expect([...records.index]).toEqual([
      ['A', undefined],
      ['B', undefined],
    ]);
    expect(await readTextAsync(files.promises, index)).toBe(indexOf('K', 'GONE'));
    await applied(dir, [{ kind: 'remove-item', item: 'K' }], files);
    expect(await readTextAsync(files.promises, index)).toBe(indexOf('GONE'));
  });

  it('removes their snapshots, as Empty Trash purges an item for good, and keeps a moved item’s', async () => {
    // Empty Trash takes the trashed items out of the project for good. A snapshot belongs to its
    // document, and goes with it.
    const { dir, files } = project();
    const date = '2026-10-24 22:41:10 -0400';
    for (const id of ['A', 'B', 'K']) {
      await addSnapshot(dir, id, { date }, '{\\rtf1 one}', files.promises);
    }
    const snapshots = (id: string) => path.join(dir, 'Snapshots', `${id}.snapshots`);
    await files.writeAll([[path.join(snapshots('B'), 'search.idx'), new Uint8Array([1])]]);
    await files.writeAll([[path.join(snapshots('A'), 'snapshot.indexes'), new Uint8Array([2])]]);
    files.takeChanges();
    await applied(dir, [{ kind: 'remove-item', item: 'A' }], files);
    const { removed } = files.takeChanges();
    const rtf = '2026-10-24-22-41-10-0400.rtf';
    expect([...removed]).toEqual(
      expect.arrayContaining([
        path.join(snapshots('A'), rtf),
        path.join(snapshots('A'), 'index.xml'),
        path.join(snapshots('A'), 'snapshot.indexes'),
        path.join(snapshots('B'), rtf),
        path.join(snapshots('B'), 'index.xml'),
      ]),
    );
    expect(await isThere(files.promises, snapshots('A'))).toBe(false);
    expect(await files.promises.readdir(snapshots('B'))).toEqual(['search.idx']);
    expect(await readSnapshots(dir, 'K', files.promises)).toEqual([{ date }]);
  });

  it('deletes an item whose snapshot index is unreadable, keeps its snapshots folder, and warns', async () => {
    const { dir, files } = project();
    const folder = path.join(dir, 'Snapshots', 'B.snapshots');
    const index = path.join(folder, 'index.xml');
    await files.writeAll([[index, new TextEncoder().encode('<Other/>')]]);
    files.takeChanges();
    const { removed, warnings } = await applied(dir, [{ kind: 'remove-item', item: 'B' }], files);
    expect(removed).toEqual([path.join(data(dir, 'B'), 'content.rtf')]);
    expect(await files.promises.readdir(folder)).toEqual(['index.xml']);
    expect(warnings).toContain(
      `The snapshots of the deleted item B stay in ${folder}, because scriv-tools cannot read their index: ${index} has no <Snapshots> element.`,
    );
    expect((await openInMemory(dir, files)).binder[0]!.children[0]!.children).toEqual([]);
  });

  it('keeps the snapshots of an item whose index has a snapshot with no date, and warns', async () => {
    const { dir, files } = project();
    const index = path.join(dir, 'Snapshots', 'B.snapshots', 'index.xml');
    const undated =
      '<?xml version="1.0" encoding="UTF-8"?>\n<Snapshots Version="1.0"><Snapshot><Title>Before</Title></Snapshot></Snapshots>\n';
    await files.writeAll([[index, new TextEncoder().encode(undated)]]);
    files.takeChanges();
    const { removed, warnings } = await applied(dir, [{ kind: 'remove-item', item: 'B' }], files);
    expect(removed).toEqual([path.join(data(dir, 'B'), 'content.rtf')]);
    expect(await files.promises.readdir(path.dirname(index))).toEqual(['index.xml']);
    // A snapshot with no date reads as an empty date, which no snapshot file is named for.
    expect(warnings).toContain(
      `The snapshots of the deleted item B stay in ${path.dirname(index)}, because scriv-tools cannot read their index: Unreadable snapshot date: ""`,
    );
  });

  it('keeps the snapshots of an item whose index names a date not in the form Scrivener stamps', async () => {
    const { dir, files } = project();
    await addSnapshot(
      dir,
      'B',
      { date: '2026-10-24 22:41:10 -0400' },
      '{\\rtf1 one}',
      files.promises,
    );
    const index = path.join(dir, 'Snapshots', 'B.snapshots', 'index.xml');
    const text = new TextDecoder().decode(await files.promises.readFile(index));
    await files.writeAll([
      [index, new TextEncoder().encode(text.replace('2026-10-24 22:41:10 -0400', 'Tuesday'))],
    ]);
    const { warnings } = await applied(dir, [{ kind: 'remove-item', item: 'B' }], files);
    expect(warnings).toContain(
      `The snapshots of the deleted item B stay in ${path.dirname(index)}, because scriv-tools cannot read their index: Unreadable snapshot date: "Tuesday"`,
    );
  });

  it('stops the save, writing nothing, when the disk refuses a read of a taken-out item’s snapshot index', async () => {
    const { dir, files } = project();
    await addSnapshot(
      dir,
      'B',
      { date: '2026-10-24 22:41:10 -0400' },
      '{\\rtf1 one}',
      files.promises,
    );
    const index = path.join(dir, 'Snapshots', 'B.snapshots', 'index.xml');
    files.takeChanges();
    const refused = Object.assign(new Error(`EACCES: permission denied, open '${index}'`), {
      code: 'EACCES',
    });
    const read = [...files.all()].filter(([file]) => file !== index);
    const locked = memoryFiles(read, [index], { read: () => Promise.reject(refused) });
    await expect(applied(dir, [{ kind: 'remove-item', item: 'B' }], locked)).rejects.toThrow(
      refused,
    );
    expect(locked.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });
});
