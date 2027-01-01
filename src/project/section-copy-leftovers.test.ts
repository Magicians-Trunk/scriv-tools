import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { draftFolder, openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { copySection } from './section-copy.ts';
import { LeftoverWritesError, WRITING } from './sitting-files.ts';
import { isThere } from './file-reads.ts';

/** A source with one item, and a target in memory with a file a cut-short write left beside it. */
async function leftInTarget() {
  const source = fixtureFiles({ items: [{ id: 'S', title: 'Section', text: 'copied' }] });
  const target = fixtureFiles(
    { items: [{ id: 'T', title: 'Kept', text: 'kept' }] },
    path.join('/memory', 'Target.scriv'),
  );
  const left = `${target.dir}.0f1e${WRITING}`;
  await target.files.writeAll([[left, new Uint8Array([1])]]);
  target.files.takeChanges();
  const into = await openInMemory(target.dir, target.files);
  return { from: await openInMemory(source.dir, source.files), into, files: target.files, left };
}

describe('a section copied into a project that writes cut short left files beside', () => {
  it('stops before it writes a file, and names each one', async () => {
    const { from, into, files, left } = await leftInTarget();
    await expect(() => copySection(from, 'S', into, { parent: draftFolder(into) })).rejects.toThrow(
      new LeftoverWritesError([left]),
    );
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });

  it('goes ahead when told to, for its save to remove them', async () => {
    const { from, into, files, left } = await leftInTarget();
    const removeLeftovers = true;
    const where = { parent: draftFolder(into) };
    const { documents, formats } = await copySection(from, 'S', into, where, { removeLeftovers });
    const { removed } = await saveProject(into, { documents, formats, removeLeftovers });
    expect(removed).toContain(left);
    expect(await isThere(files.promises, left)).toBe(false);
  });
});
