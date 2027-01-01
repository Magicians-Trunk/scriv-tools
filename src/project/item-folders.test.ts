import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { compileModel } from '../compile/compile.ts';
import { projectDocuments } from '../document/document.ts';
import { keptDocuments } from '../document/kept-documents.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { documentFileOf, itemFolder, mediaFile, snapshotsFolder } from './item-folders.ts';
import { readModel } from './model.ts';
import { takeSnapshot } from './snapshots.ts';
import { readTextAsync, textBytes } from './files.ts';
import { openInMemory } from './project.ts';
import { isThere } from './file-reads.ts';

const STRANGE = '../../../evil';
const refusal = new EditError(`"${STRANGE}" is not a binder item's ID.`);

/** A project whose one item's ID climbs out of it, to a folder beside it that holds text. */
async function crafted() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'inside' }] });
  const scrivx = path.join(
    dir,
    (await files.promises.readdir(dir)).find((name) => name.endsWith('.scrivx'))!,
  );
  await files.writeAll([
    [
      scrivx,
      textBytes(
        (await readTextAsync(files.promises, scrivx)).replace('UUID="A"', `UUID="${STRANGE}"`),
      ),
    ],
  ]);
  const outside = path.join(dir, 'Files', 'Data', STRANGE);
  await files.writeAll([[path.join(outside, 'content.rtf'), textBytes('{\\rtf1 outside}')]]);
  await files.writeAll([[path.join(outside, 'synopsis.txt'), textBytes('outside')]]);
  return { dir, files };
}

describe("an item's folders", () => {
  it('are in the project, named by its ID', () => {
    expect(itemFolder('/p.scriv', 'A-1')).toBe('/p.scriv/Files/Data/A-1');
    expect(snapshotsFolder('/p.scriv', 'A-1')).toBe('/p.scriv/Snapshots/A-1.snapshots');
  });

  it("are never named by an ID that is not a binder item's", () => {
    for (const id of [STRANGE, '..', 'a/b', 'a\\b', '', 'A.B']) {
      const refused = new EditError(`"${id}" is not a binder item's ID.`);
      expect(() => itemFolder('/p.scriv', id)).toThrow(refused);
      expect(() => snapshotsFolder('/p.scriv', id)).toThrow(refused);
    }
  });

  it("hold a media item's file, named by an extension that holds no slash", () => {
    expect(mediaFile('pdf')).toBe('content.pdf');
    expect(mediaFile('tar.gz')).toBe('content.tar.gz');
    for (const extension of ['x/../../K/content.rtf', 'x\\y']) {
      expect(() => mediaFile(extension)).toThrow(
        new EditError(`"${extension}" is not a file extension.`),
      );
    }
  });

  it('so no read follows a crafted ID out of the project', async () => {
    const { dir, files } = await crafted();
    const model = await readModel(await openInMemory(dir, files));
    for (const documents of [projectDocuments(dir, files), keptDocuments(dir, files)]) {
      await expect(documents.promises.text(STRANGE)).rejects.toThrow(refusal);
      await expect(documents.promises.synopsis(STRANGE)).rejects.toThrow(refusal);
      await expect(() => compileModel({ ...model, documents })).rejects.toThrow(refusal);
    }
    await expect(takeSnapshot(dir, STRANGE, 'Taken', undefined, files.promises)).rejects.toThrow(
      refusal,
    );
    expect(await isThere(files.promises, path.join(dir, 'Snapshots'))).toBe(false);
  });
});

describe('documentFileOf', () => {
  it("is the document and extension of a file in an item's folder, and nothing for another file", () => {
    expect(documentFileOf('notes.comments')).toEqual({ part: 'notes', extension: 'comments' });
    expect(documentFileOf('synopsis.txt')).toBeUndefined();
    expect(documentFileOf('content')).toBeUndefined();
  });
});
