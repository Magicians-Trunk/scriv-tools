import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { textBytes } from './files.ts';
import { diskCalls } from './local-files.ts';
import { memoryFiles } from './memory-files.ts';
import { OPEN_IN_SCRIVENER } from './save.ts';
import { addSnapshot, readSnapshots, takeSnapshot } from './snapshots.ts';
import { deleteSnapshot } from './snapshot-delete.ts';
import { UnsupportedError } from './unsupported.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { isThere } from './file-reads.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const ID = '9A858B28-B1DB-469C-833D-8ACA106361DA';
const TAKEN = '2026-11-11 18:59:27 -0500';
const LATER = '2026-11-12 09:30:00 -0500';
const SCRIVENER = heldFixture(`scrivener-snapshots/${ID}.snapshots`);
const dir = '/p';
const folder = path.join(dir, 'Snapshots', `${ID}.snapshots`);
const inFolder = (name: string) => path.join(folder, name);
const INDEX = inFolder('index.xml');
const SEARCHED = inFolder('snapshot.indexes');
const TAKEN_RTF = inFolder('2026-11-11-18-59-27-0500.rtf');
const LATER_RTF = inFolder('2026-11-12-09-30-00-0500.rtf');
const CONTENT = path.join(dir, 'Files', 'Data', ID, 'content.rtf');

/** Scrivener's snapshot of the item, as it wrote it, and the item's text. */
const scrivenerFiles = () =>
  memoryFiles([
    ...['index.xml', 'snapshot.indexes', '2026-11-11-18-59-27-0500.rtf'].map(
      (name) =>
        [inFolder(name), new Uint8Array(fs.readFileSync(path.join(SCRIVENER.dir, name)))] as const,
    ),
    [CONTENT, textBytes('{\\rtf1 now}')],
  ]);

/** Scrivener's search index of the snapshots, with an entry for a later one too. */
const SEARCHED_BOTH = `<?xml version="1.0" encoding="UTF-8"?>
<SnapshotIndexes Version="1.0" BinderUUID="${ID}">
    <Snapshot Date="${TAKEN}">
        <Title>Untitled (Fixture Status)</Title>
        <Text>This is a test fixture for scriv-tools.</Text>
    </Snapshot>
    <Snapshot Date="${LATER}">
        <Title>Later</Title>
        <Text>Later words.</Text>
    </Snapshot>
</SnapshotIndexes>`;

/** Every file the files hold, by path, as bytes. */
const allOf = (files: ReturnType<typeof memoryFiles>) => new Map(files.all());

describe('deleting a snapshot', () => {
  it('takes its RTF and its entries, leaving the other snapshot and the text byte for byte', async () => {
    const files = scrivenerFiles();
    const before = allOf(files);
    await addSnapshot(dir, ID, { title: 'Later', date: LATER }, '{\\rtf1 later}', files.promises);
    await files.writeAll([[SEARCHED, textBytes(SEARCHED_BOTH)]]);
    files.takeChanges();
    expect(await deleteSnapshot(dir, ID, LATER, files.promises)).toEqual({
      written: [INDEX, SEARCHED],
      removed: [LATER_RTF],
      warnings: [],
    });
    expect(allOf(files)).toEqual(before);
    expect((await readSnapshots(dir, ID, files.promises)).map(({ date }) => date)).toEqual([TAKEN]);
  });

  it('leaves the search index as it is when it has no entry for the snapshot', async () => {
    const files = scrivenerFiles();
    const before = allOf(files);
    await addSnapshot(dir, ID, { date: LATER }, '{\\rtf1 later}', files.promises);
    files.takeChanges();
    expect(await deleteSnapshot(dir, ID, LATER, files.promises)).toEqual({
      written: [INDEX],
      removed: [LATER_RTF],
      warnings: [],
    });
    expect(allOf(files)).toEqual(before);
  });

  it('takes both indexes with the last snapshot, and the indexes before the RTF', async () => {
    const files = scrivenerFiles();
    expect((await deleteSnapshot(dir, ID, TAKEN, files.promises)).removed).toEqual([
      INDEX,
      SEARCHED,
      TAKEN_RTF,
    ]);
    expect([...files.all().keys()]).toEqual([CONTENT]);
    expect(await readSnapshots(dir, ID, files.promises)).toEqual([]);
  });

  it('takes the index of one it took itself, with no search index, and warns of a lock', async () => {
    const files = memoryFiles([
      [CONTENT, textBytes('{\\rtf1 now}')],
      [path.join(dir, 'Files', 'user.lock'), textBytes('')],
    ]);
    await takeSnapshot(dir, ID, 'Mine', new Date(2026, 10, 12, 9, 30), files.promises);
    const [mine] = await readSnapshots(dir, ID, files.promises);
    const deleted = await deleteSnapshot(dir, ID, mine!.date, files.promises);
    expect(deleted.removed.map((file) => path.dirname(file))).toEqual([folder, folder]);
    expect(deleted.removed[0]).toBe(INDEX);
    expect(deleted.warnings).toEqual([OPEN_IN_SCRIVENER]);
    expect(await isThere(files.promises, folder)).toBe(false);
  });

  it('refuses a date the item has no snapshot of, and an item with none, writing nothing', async () => {
    const files = scrivenerFiles();
    await expect(deleteSnapshot(dir, ID, LATER, files.promises)).rejects.toThrow(
      new NotFoundError('snapshot', `The item ${ID} has no snapshot dated "${LATER}".`),
    );
    await expect(deleteSnapshot(dir, 'NONE', TAKEN, files.promises)).rejects.toThrow(EditError);
    await expect(deleteSnapshot(dir, '../A', TAKEN, files.promises)).rejects.toThrow(
      new EditError('"../A" is not a binder item\'s ID.'),
    );
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });

  it('refuses an index holding what it does not know, writing nothing', async () => {
    const files = scrivenerFiles();
    await addSnapshot(dir, ID, { title: 'Later', date: LATER }, '{\\rtf1 later}', files.promises);
    await files.writeAll([
      [SEARCHED, textBytes(SEARCHED_BOTH.replace('<Text>Later', '<Odd/><Text>Later'))],
    ]);
    files.takeChanges();
    await expect(deleteSnapshot(dir, ID, LATER, files.promises)).rejects.toThrow(UnsupportedError);
    const index = new TextDecoder().decode(await files.promises.readFile(INDEX));
    await files.writeAll([[INDEX, textBytes(index.replace('<Title>Later', '<Odd/><Title>Later'))]]);
    files.takeChanges();
    await expect(deleteSnapshot(dir, ID, LATER, files.promises)).rejects.toThrow(UnsupportedError);
    await expect(
      addSnapshot(dir, ID, { date: '2026-11-13 09:30:00 -0500' }, '', files.promises),
    ).rejects.toThrow(UnsupportedError);
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });
});

/** A project on the disk with Scrivener's snapshot of the item, and one more of its own. */
async function onDisk() {
  const root = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-tools-snapshots-'));
  const at = path.join(root, 'Snapshots', `${ID}.snapshots`);
  SCRIVENER.writeTo(at);
  await addSnapshot(root, ID, { date: LATER }, '{\\rtf1 later}', diskCalls);
  return { root, at };
}

describe('deleting a snapshot on the disk', () => {
  it('keeps the folder until the last delete, which leaves none', async () => {
    const { root, at } = await onDisk();
    await deleteSnapshot(root, ID, LATER, diskCalls);
    expect(fs.readdirSync(at).toSorted()).toEqual([
      '2026-11-11-18-59-27-0500.rtf',
      'index.xml',
      'snapshot.indexes',
    ]);
    await deleteSnapshot(root, ID, TAKEN, diskCalls);
    expect(fs.readdirSync(path.join(root, 'Snapshots'))).toEqual([]);
  });

  it('leaves the folder, and the file another app put there, when that is all it holds', async () => {
    const { root, at } = await onDisk();
    const theirs = path.join(at, 'notes.txt');
    fs.writeFileSync(theirs, 'Theirs.');
    await deleteSnapshot(root, ID, LATER, diskCalls);
    expect((await deleteSnapshot(root, ID, TAKEN, diskCalls)).removed).toEqual([
      path.join(at, 'index.xml'),
      path.join(at, 'snapshot.indexes'),
      path.join(at, '2026-11-11-18-59-27-0500.rtf'),
    ]);
    expect(fs.readdirSync(at)).toEqual(['notes.txt']);
    expect(fs.readFileSync(theirs, 'utf8')).toBe('Theirs.');
  });
});
