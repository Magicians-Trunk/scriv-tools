import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { dateStamp } from '../xml/dates.ts';
import {
  addSnapshot,
  readSnapshots,
  snapshotFile,
  snapshotText,
  takeSnapshot,
} from './snapshots.ts';
import { deleteSnapshot } from './snapshot-delete.ts';
import { latin1Text, readTextAsync, textBytes } from './files.ts';

const NOW = new Date(2026, 10, 12, 9, 30, 0);
/** The stamp of the moment this many seconds after `NOW`. */
const after = (seconds: number) => dateStamp(new Date(NOW.getTime() + seconds * 1000));

/** A project with one item, its text's file, and its snapshots folder. */
function project() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'first' }] });
  return {
    dir,
    files,
    content: path.join(dir, 'Files', 'Data', 'A', 'content.rtf'),
    folder: path.join(dir, 'Snapshots', 'A.snapshots'),
  };
}

describe('snapshots of one item taken in the same second', () => {
  it('each keep a file of their own: the later is dated the next second the item has none of', async () => {
    const { dir, files, content, folder } = project();
    const first = latin1Text(await files.promises.readFile(content));
    await takeSnapshot(dir, 'A', 'One', NOW, files.promises);
    await files.writeAll([[content, textBytes('{\\rtf1 second}')]]);
    await takeSnapshot(dir, 'A', 'Two', NOW, files.promises);
    await files.writeAll([[content, textBytes('{\\rtf1 third}')]]);
    await takeSnapshot(dir, 'A', 'Three', NOW, files.promises);
    expect(await readSnapshots(dir, 'A', files.promises)).toEqual([
      { title: 'One', date: after(0) },
      { title: 'Two', date: after(1) },
      { title: 'Three', date: after(2) },
    ]);
    expect((await files.promises.readdir(folder)).toSorted()).toEqual(
      [
        snapshotFile(after(0)),
        snapshotFile(after(1)),
        snapshotFile(after(2)),
        'index.xml',
      ].toSorted(),
    );
    expect(await snapshotText(dir, 'A', { date: after(0) }, files.promises)).toBe(first);
    expect(await snapshotText(dir, 'A', { date: after(1) }, files.promises)).toBe(
      '{\\rtf1 second}',
    );
    await deleteSnapshot(dir, 'A', after(0), files.promises);
    expect((await readSnapshots(dir, 'A', files.promises)).map(({ title }) => title)).toEqual([
      'Two',
      'Three',
    ]);
    expect(await snapshotText(dir, 'A', { date: after(1) }, files.promises)).toBe(
      '{\\rtf1 second}',
    );
    expect(await snapshotText(dir, 'A', { date: after(2) }, files.promises)).toBe('{\\rtf1 third}');
  });

  it('never write over a file of that date the index does not list', async () => {
    const { dir, files, folder } = project();
    const stray = path.join(folder, snapshotFile(after(0)));
    await files.writeAll([[stray, textBytes('{\\rtf1 stray}')]]);
    await takeSnapshot(dir, 'A', 'One', NOW, files.promises);
    expect(await readSnapshots(dir, 'A', files.promises)).toEqual([
      { title: 'One', date: after(1) },
    ]);
    expect(latin1Text(await files.promises.readFile(stray))).toBe('{\\rtf1 stray}');
  });

  it('are refused when added with a date the item has a snapshot of, writing nothing', async () => {
    const { dir, files, folder } = project();
    await addSnapshot(dir, 'A', { title: 'One', date: after(0) }, '{\\rtf1 one}', files.promises);
    const index = await readTextAsync(files.promises, path.join(folder, 'index.xml'));
    const refusal = new EditError(`The item A already has a snapshot dated "${after(0)}".`);
    await expect(
      addSnapshot(dir, 'A', { title: 'Two', date: after(0) }, '{\\rtf1 two}', files.promises),
    ).rejects.toThrow(refusal);
    expect(await readTextAsync(files.promises, path.join(folder, 'index.xml'))).toBe(index);
    expect(await snapshotText(dir, 'A', { date: after(0) }, files.promises)).toBe('{\\rtf1 one}');
    await files.writeAll([
      [path.join(folder, snapshotFile(after(5))), textBytes('{\\rtf1 stray}')],
    ]);
    await expect(
      addSnapshot(dir, 'A', { date: after(5) }, '{\\rtf1 two}', files.promises),
    ).rejects.toThrow(new EditError(`The item A already has a snapshot dated "${after(5)}".`));
    expect(
      latin1Text(await files.promises.readFile(path.join(folder, snapshotFile(after(5))))),
    ).toBe('{\\rtf1 stray}');
  });
});
