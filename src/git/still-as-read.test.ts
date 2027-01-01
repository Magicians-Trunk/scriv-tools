import { describe, expect, it } from 'vite-plus/test';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { heldCalls } from '../../test/held-calls.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { ChangedSinceReadError } from '../project/changed-since-read.ts';
import { textBytes } from '../project/files.ts';
import { openProject } from '../project/open-project.ts';
import { refuseChangedProject } from './still-as-read.ts';

const DIR = '/docs/Notes.scriv';
const TEXT = `${DIR}/Files/Data/A/content.rtf`;
const NEW = `${DIR}/Files/new.rtf`;

/** A project on a disk in memory, as a sync reads it before it compiles, and the disk. */
async function read() {
  const { files } = fixtureFiles({ items: [{ id: 'A', title: 'One', text: 'Words' }] }, DIR);
  const disk = await heldCalls(files.all());
  return { disk, held: await openProject(DIR, disk) };
}

describe('the check that a project is as it was read', () => {
  it('passes while nothing changed', async () => {
    const { held } = await read();
    await expect(refuseChangedProject(held)).resolves.toBeUndefined();
  });

  it.each<[string, string, (disk: FileCalls) => Promise<void>]>([
    ['changed', TEXT, (disk) => disk.writeFile(TEXT, textBytes('theirs'))],
    ['went', TEXT, (disk) => disk.unlink(TEXT)],
    ['came', NEW, (disk) => disk.writeFile(NEW, textBytes('theirs'))],
  ])('stops the write, and names the file that %s', async (_, file, change) => {
    const { disk, held } = await read();
    await held.files.promises.readFile(TEXT);
    await change(disk);
    await expect(refuseChangedProject(held)).rejects.toThrow(new ChangedSinceReadError(file));
  });
});
