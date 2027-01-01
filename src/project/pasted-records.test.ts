import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles, FixtureOptions } from '../../test/fixture.ts';
import { documentChecksums } from './document-checksums.ts';
import { readTextAsync, textBytes } from './files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { draftFolder, findItem, indexBinder, openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { checksumOf, readChecksums, readSearchIndex } from './search-index.ts';
import type { SearchEntry } from './search-index.ts';
import { copySection } from './section-copy.ts';
import type { SectionPlace } from './section-copy.ts';
import type { Project } from './project.ts';

/** An item with each document that the checksums cover, and a comment. */
const SOURCE: FixtureOptions = {
  items: [
    {
      id: 'S',
      title: 'Section',
      text: 'copied',
      synopsis: 'In short.',
      comment: { id: 'C', text: 'Why?' },
    },
  ],
};

/** An index as Scrivener writes it, with the entries given. */
const indexOf = (entries = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<SearchIndexes Version="1.0">\n    <Documents>\n${entries}    </Documents>\n</SearchIndexes>`;

/** A target in memory, with the text of its two records. */
async function targetWith(options: FixtureOptions, checksums: string, index: string) {
  const { dir, files } = fixtureFiles(options, path.join('/memory', 'Target.scriv'));
  const records = {
    checksums: path.join(dir, 'Files/Data/docs.checksum'),
    index: path.join(dir, 'Files/search.indexes'),
  };
  await files.writeAll([
    [records.checksums, textBytes(checksums)],
    [records.index, textBytes(index)],
  ]);
  return { files, records, project: await openInMemory(dir, files) };
}

/** Copies the section of the source into a target, and saves it. */
async function copyInto(
  target: Project,
  where: SectionPlace,
  { dir, files }: FixtureFiles = fixtureFiles(SOURCE),
) {
  const { documents, formats } = await copySection(
    await openInMemory(dir, files),
    'S',
    target,
    where,
  );
  await saveProject(target, { documents, formats });
}

/** The entries of the index file, as it is now. */
async function entriesIn(files: MemoryFiles, file: string): Promise<SearchEntry[]> {
  const reading = readSearchIndex(await files.promises.readFile(file));
  return 'unread' in reading ? [] : reading.index.documents;
}

const ENTRY = {
  id: 'S',
  title: 'Section',
  synopsis: 'In short.',
  text: 'copied',
  comments: 'Why?',
};

describe('Scrivener’s records of a copied section', () => {
  it('gain a line for each file of the copy that the checksums cover, and its whole entry', async () => {
    const { files, records, project } = await targetWith(
      { items: [{ id: 'T', title: 'Kept', text: 'kept' }] },
      '',
      indexOf(),
    );
    await copyInto(project, { parent: draftFolder(project) });
    const sums = readChecksums(await readTextAsync(files.promises, records.checksums));
    const all = await documentChecksums(project);
    expect([...sums.keys()]).toEqual(['s/content.rtf', 's/synopsis.txt']);
    expect([...sums]).toEqual([...all].filter(([key]) => key.startsWith('s/')));
    expect(await entriesIn(files, records.index)).toMatchObject([ENTRY]);
  });

  it('go by the bytes of a synopsis that is not UTF-8, which the copy keeps', async () => {
    const { files, records, project } = await targetWith({ items: [] }, '', indexOf());
    const source = fixtureFiles(SOURCE);
    const synopsis = 'Files/Data/S/synopsis.txt';
    const bytes = Uint8Array.from([0x41, 0xff]);
    await source.files.writeAll([[path.join(source.dir, synopsis), bytes]]);
    await copyInto(project, { parent: draftFolder(project) }, source);
    expect(await files.promises.readFile(path.join(project.dir, synopsis))).toEqual(bytes);
    const sums = readChecksums(await readTextAsync(files.promises, records.checksums));
    expect(sums.get('s/synopsis.txt')).toBe(checksumOf(bytes));
  });

  it('keep nothing of an item that a copy with the same ID replaces', async () => {
    const { files, records, project } = await targetWith(
      { items: [{ id: 'S', title: 'Old', text: 'old', notes: 'gone' }] },
      's/content.rtf=1\ns/notes.rtf=2',
      indexOf(
        '        <Document ID="S">\n            <Title>Old</Title>\n            <Text>old</Text>\n            <Notes>gone</Notes>\n        </Document>\n',
      ),
    );
    await copyInto(project, { replace: findItem(indexBinder(project.binder), 'S') });
    const sums = readChecksums(await readTextAsync(files.promises, records.checksums));
    expect([...sums]).toEqual([...(await documentChecksums(project))]);
    const [entry, ...others] = await entriesIn(files, records.index);
    expect(others).toEqual([]);
    expect(entry).toMatchObject(ENTRY);
    expect(entry).not.toHaveProperty('notes');
  });
});
