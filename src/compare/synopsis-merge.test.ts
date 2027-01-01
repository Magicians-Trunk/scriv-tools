/** A merge, and the edits between two versions, where a synopsis file holds bytes that are not UTF-8. */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { projectDocuments, synopsisFile } from '../document/document.ts';
import { projectEdits } from '../edit/project-edits.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { conflictLine } from './compare-lines.ts';
import { mergeProjects } from './project-merge.ts';

const FILE = 'Files/Data/A/synopsis.txt';

/** `A`, one byte in Latin-1, which is no UTF-8, and `B`. */
const latin1 = (letter: number) => Uint8Array.from([0x41, letter, 0x42]);
const E_ACUTE = latin1(0xe9);
const E_GRAVE = latin1(0xe8);

const utf8 = (text: string) => new TextEncoder().encode(text);

/** A version of a project of one item, A, with these bytes as its synopsis file, or none. */
async function version(synopsis?: Uint8Array): Promise<ProjectVersion> {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  if (synopsis) {
    await files.writeAll([[synopsisFile(dir, 'A'), synopsis]]);
  }
  return { project: await openInMemory(dir, files), documents: projectDocuments(dir, files) };
}

/** Merges three versions and saves ours. Gives the conflicts, and the synopsis file of ours. */
async function merged(base?: Uint8Array, ours?: Uint8Array, theirs?: Uint8Array) {
  const into = await version(ours);
  const { project, changes, conflicts } = await mergeProjects(
    await version(base),
    into,
    await version(theirs),
  );
  await saveProject(project, changes);
  const file = path.join(project.dir, FILE);
  return { conflicts, synopsis: await bytesIfThere(project.files.promises, file) };
}

const conflict = (side: 'ours' | 'theirs') => ({
  kind: 'synopsis bytes',
  item: 'A',
  file: FILE,
  side,
});

describe('a merge of a synopsis that is not UTF-8', () => {
  it.each([
    ['theirs changed', utf8('Fine.'), utf8('Fine.'), E_ACUTE, 'theirs'],
    ['theirs added', undefined, undefined, E_ACUTE, 'theirs'],
    ['theirs changed from one like it', E_GRAVE, E_GRAVE, E_ACUTE, 'theirs'],
    ['both changed', utf8('Fine.'), utf8('Good.'), E_ACUTE, 'theirs'],
    ['ours holds, and theirs changed', E_ACUTE, E_ACUTE, utf8('Fine.'), 'ours'],
    ['ours holds, and theirs took out', E_ACUTE, E_ACUTE, undefined, 'ours'],
  ] as const)('that %s is a conflict, and ours keeps its bytes', async (...row) => {
    const [, base, ours, theirs, side] = row;
    const made = await merged(base, ours, theirs);
    expect(made.conflicts).toEqual([conflict(side)]);
    expect(made.synopsis).toEqual(ours);
  });

  it.each([
    ['no side changed', E_ACUTE, E_ACUTE, E_ACUTE],
    ['only ours changed', utf8('Fine.'), E_ACUTE, utf8('Fine.')],
    ['both sides changed the same way', utf8('Fine.'), E_ACUTE, E_ACUTE],
  ])('that %s is no conflict, and its bytes stay', async (_name, base, ours, theirs) => {
    expect(await merged(base, ours, theirs)).toEqual({ conflicts: [], synopsis: E_ACUTE });
  });

  it('takes a synopsis in UTF-8 that holds the mark for a bad byte itself', async () => {
    const marked = utf8('A\uFFFDB');
    expect(await merged(undefined, undefined, marked)).toEqual({ conflicts: [], synopsis: marked });
  });

  it('is a line for a person to read, which names the file', () => {
    expect(conflictLine({ kind: 'synopsis bytes', item: 'A', file: FILE, side: 'theirs' })).toBe(
      `Synopsis of A: the file ${FILE} of theirs holds bytes that are not UTF-8, so ours stays`,
    );
  });
});

describe('the edits between two versions', () => {
  it('stop where one is a synopsis that is not UTF-8, and name the file', async () => {
    await expect(projectEdits(await version(E_GRAVE), await version(E_ACUTE))).rejects.toThrow(
      `Unsupported: the synopsis file ${FILE} with bytes that are not UTF-8. Save the file in UTF-8`,
    );
  });

  it('leave out a synopsis that is not UTF-8 where it did not change', async () => {
    expect(await projectEdits(await version(E_ACUTE), await version(E_ACUTE))).toEqual([]);
  });
});
