import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { writtenOn } from '../../test/written-on.ts';
import { textBytes } from './files.ts';
import { openInMemory } from './project.ts';
import { saveProject } from './save.ts';

const { dir, held } = heldFixture('basic.scriv');
const PROJECT_FILE = path.join(dir, 'basic.scrivx');
const MACHINE = "Ada Lovelace's MacBook Pro";

/** The fixture's files, its project file saved by Scrivener on Ada's machine. */
async function savedOnAdasMachine() {
  const files = held();
  await files.writeAll([
    [PROJECT_FILE, textBytes(writtenOn(await openInMemory(dir, files), MACHINE))],
  ]);
  return files;
}

describe('the device a saved project file names', () => {
  it('is left as Scrivener wrote it by a save that changes nothing', async () => {
    const files = await savedOnAdasMachine();
    expect((await saveProject(await openInMemory(dir, files))).written).toEqual([]);
    expect((await openInMemory(dir, files)).device).toBe(MACHINE);
  });

  it('is kept as the project file named it when a save writes the file', async () => {
    const files = await savedOnAdasMachine();
    const project = await openInMemory(dir, files);
    project.binder[0]!.title = 'Manuscript';
    expect((await saveProject(project)).written).toEqual([PROJECT_FILE]);
    expect((await openInMemory(dir, files)).device).toBe(MACHINE);
  });
});
