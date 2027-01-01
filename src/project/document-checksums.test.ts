import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { documentChecksums, savedChecksums } from './document-checksums.ts';
import { openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { checksumOf } from './search-index.ts';
import { textBytes } from './files.ts';

const sumOf = async ({ dir, files }: FixtureFiles, file: string) =>
  checksumOf(await files.promises.readFile(path.join(dir, 'Files', 'Data', file)));

describe("a project's document checksums", () => {
  it('sums each file of each item the checksums cover, as its files hold it, in binder order', async () => {
    const fixture = fixtureFiles({
      items: [
        { id: 'B', title: 'B', text: 'two', children: [{ id: 'C', title: 'C', text: 'three' }] },
        { id: 'A', title: 'A', text: 'one' },
      ],
    });
    const { dir, files } = fixture;
    await files.writeAll([
      [path.join(dir, 'Files', 'Data', 'A', 'synopsis.txt'), textBytes('short')],
    ]);
    await files.writeAll([
      [path.join(dir, 'Files', 'Data', 'A', 'notes.rtf'), textBytes('{\\rtf1 notes}')],
    ]);
    const sums = await documentChecksums(await openInMemory(dir, files));
    expect([...sums]).toEqual([
      ['b/content.rtf', await sumOf(fixture, 'B/content.rtf')],
      ['c/content.rtf', await sumOf(fixture, 'C/content.rtf')],
      ['a/content.rtf', await sumOf(fixture, 'A/content.rtf')],
      ['a/notes.rtf', await sumOf(fixture, 'A/notes.rtf')],
      ['a/synopsis.txt', await sumOf(fixture, 'A/synopsis.txt')],
    ]);
  });
});

/** A project with two items in memory, and what `docs.checksum` holds for it. */
async function held() {
  const { dir, files } = fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two' },
    ],
  });
  const sums = new Map([
    ['a/content.rtf', 'stale'],
    ['a/notes.rtf', 'gone'],
    ['a/content.comments', 'theirs'],
    ['z/content.rtf', 'another app’s'],
  ]);
  const sumOfHeld = async (file: string) =>
    checksumOf(await files.promises.readFile(path.join(dir, 'Files', 'Data', file)));
  return { project: await openInMemory(dir, files), sums, sumOfHeld };
}

/** The bytes of a project's files, as a save read them. */
const bytesIn =
  ({ files }: Pick<Project, 'files'>) =>
  (file: string) =>
    files.all().get(file);

describe('the checksums a save changes', () => {
  it('puts each stale line of an item right when told to, and keeps the lines of items the binder lacks', async () => {
    const { project, sums, sumOfHeld } = await held();
    sums.set('b/content.rtf', await sumOfHeld('B/content.rtf'));
    const changed = savedChecksums(
      project,
      sums,
      () => 'kept',
      { takenOut: [], repair: true },
      bytesIn(project),
    );
    expect(changed).toEqual(
      new Map([
        ['a/content.rtf', await sumOfHeld('A/content.rtf')],
        ['a/notes.rtf', undefined],
      ]),
    );
  });

  it('sums what the save writes, takes out what it removes, and leaves a kept file’s line as it is', async () => {
    const { project, sums } = await held();
    const written = new Uint8Array([1, 2]);
    const changed = savedChecksums(
      project,
      sums,
      (file) => {
        if (file.endsWith(path.join('A', 'content.rtf'))) {
          return undefined;
        }
        return file.endsWith(path.join('B', 'synopsis.txt')) ? written : 'kept';
      },
      { takenOut: [], repair: false },
      bytesIn(project),
    );
    expect(changed).toEqual(
      new Map([
        ['a/content.rtf', undefined],
        ['b/synopsis.txt', checksumOf(written)],
      ]),
    );
  });

  it('takes out each line of an item the save takes out, and keeps its lines the checksums do not cover', async () => {
    const { project, sums } = await held();
    const [taken] = project.binder[0]!.children.splice(0, 1);
    sums.set('a/synopsis.txt', 'short');
    const changed = savedChecksums(
      project,
      sums,
      () => 'kept',
      { takenOut: [taken!], repair: false },
      bytesIn(project),
    );
    expect(changed).toEqual(
      new Map([
        ['a/content.rtf', undefined],
        ['a/notes.rtf', undefined],
        ['a/synopsis.txt', undefined],
      ]),
    );
  });
});
