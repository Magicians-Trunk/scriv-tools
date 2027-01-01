import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { DISK_FOLDER, onDisk } from '../../test/memory-node-fs.ts';
import { projectAt } from './opened.ts';

vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

describe('projectAt', () => {
  it('reads the project from the disk, with the home folder of the user that runs it', async () => {
    const dir = onDisk(fixtureFiles({ items: [] }, path.join(DISK_FOLDER, 'Notes.scriv')));
    const project = await projectAt(path.join(dir, 'Fixture.scrivx'));
    expect(project.dir).toBe(dir);
    expect(project.files.home?.()).toBe(os.homedir());
  });
});
