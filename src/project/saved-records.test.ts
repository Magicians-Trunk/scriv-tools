import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { textBytes } from './files.ts';
import { openInMemory } from './project.ts';
import { readAhead } from './read-ahead.ts';
import type { SavedFile } from './save-types.ts';
import { addRecords } from './saved-records.ts';
import { checksumOf, RECORD_FILES } from './search-index.ts';

const INDEX = `<?xml version="1.0" encoding="UTF-8"?>
<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A">
            <Title>A</Title>
            <Text>old</Text>
        </Document>
    </Documents>
</SearchIndexes>`;

/** A project in memory with one document, A, and Scrivener's two records of it. */
async function recorded(index = INDEX) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  await files.writeAll([
    [path.join(dir, 'Files', 'Data', 'docs.checksum'), textBytes('a/content.rtf=old\n')],
  ]);
  await files.writeAll([[path.join(dir, 'Files', 'search.indexes'), textBytes(index)]]);
  return await openInMemory(dir, files);
}

/** The save's records when A's synopsis changes to `short`. */
async function records(index?: string) {
  const project = await recorded(index);
  const synopsis = path.join(project.dir, 'Files', 'Data', 'A', 'synopsis.txt');
  const read = readAhead({ project });
  await read.files.bring(RECORD_FILES.map((file) => path.join(project.dir, file)));
  const files = new Map<string, SavedFile>([[synopsis, { content: 'short', current: undefined }]]);
  const changes = addRecords(
    { project },
    project.binder,
    new Map([['A', { synopsis: 'short' }]]),
    files,
    {
      takenOut: [],
      repair: false,
    },
    read,
  );
  return { changes, files };
}

describe('addRecords', () => {
  it("adds the checksums and the index entry of a changed document to the save's files", async () => {
    const { changes, files } = await records();
    expect(changes.checksums).toEqual(
      new Map([['a/synopsis.txt', checksumOf(textBytes('short'))]]),
    );
    expect(changes.index).toEqual(
      new Map([['A', { id: 'A', title: 'A', synopsis: 'short', text: 'old' }]]),
    );
    expect([...files.keys()].map((file) => path.basename(file))).toEqual([
      'synopsis.txt',
      'docs.checksum',
      'search.indexes',
    ]);
  });

  it('leaves a search index that does not read as it is', async () => {
    const { changes, files } = await records('not an index');
    expect(changes.index).toEqual(new Map());
    expect(files.size).toBe(2);
  });
});
