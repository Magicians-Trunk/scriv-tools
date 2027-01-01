import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { latin1Bytes, latin1Text, readTextAsync, textBytes } from './files.ts';
import { setItem } from '../binder/binder-edit.ts';
import { addItem, trashItem } from '../binder/binder-place.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import { compileModel } from '../compile/compile.ts';
import { readFormatFile } from '../compile/compile-format.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { insertParagraphs } from '../edit/edit.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { readModel } from './model.ts';
import { findItem, flatten, indexBinder, openInMemory } from './project.ts';
import { readProjectFiles } from './project-files.ts';
import { saveProject } from './save.ts';
import { checksumOf } from './search-index.ts';
import { isThere } from './file-reads.ts';
import type { ItemDocumentsChange } from './save-types.ts';

const NOW = new Date(2026, 10, 2, 9, 30, 15);

/** A copy in memory of a fixture project, to save into, in a made-up folder. */
async function copyOf(name: string): Promise<FixtureFiles> {
  const dir = path.join(MEMORY_FOLDER, name);
  const files = memoryFiles([]);
  await heldFixture(name).putIn(files, dir);
  return { dir, files };
}

/** Every file there, by path, with its bytes. */
const snapshot = (files: MemoryFiles) =>
  new Map([...files.all()].map(([file, bytes]) => [file, Buffer.from(bytes).toString('base64')]));

/** A fixture project whose file at `name` holds `odd` in place of `yes`, read, and its files. */
async function withOdd(name: string, yes: string, odd: string) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
  const at = path.join(dir, name);
  const held = await readTextAsync(files.promises, at);
  expect(held).toContain(yes);
  await files.writeAll([[at, textBytes(held.replace(yes, odd))]]);
  return { files, project: await openInMemory(dir, files) };
}

/** What a save that writes nothing gives back. */
const nothingSaved = {
  written: [],
  removed: [],
  warnings: [],
  records: { checksums: new Map(), index: new Map() },
};

describe('saveProject', () => {
  it('writes nothing for a project saved as it was read', async () => {
    const { dir, files } = await copyOf('basic.scriv');
    const before = snapshot(files);
    expect(await saveProject(await openInMemory(dir, files))).toEqual(nothingSaved);
    expect(snapshot(files)).toEqual(before);
  });

  it('saves with no changes named as it does with none given', async () => {
    const { dir, files } = await copyOf('basic.scriv');
    const before = snapshot(files);
    const project = await openInMemory(dir, files);
    expect(await saveProject(project, {})).toEqual(nothingSaved);
    expect(snapshot(files)).toEqual(before);
    project.binder[0]!.title = 'Manuscript';
    expect((await saveProject(project, {})).written).toEqual([project.file]);
    expect((await openInMemory(dir, files)).binder[0]!.title).toBe('Manuscript');
  });

  it('refuses text in a PDF, which keeps a file of its own, and saves its notes', async () => {
    const { dir, files } = await copyOf('media.scriv');
    const pdf = 'FFAA67F3-106A-466C-8821-F82AD89A1E74';
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    const text = await documents.promises.text(pdf);
    await insertParagraphs(project, text, 0, [{ text: 'Typed over the PDF.' }]);
    const before = snapshot(files);
    await expect(
      saveProject(project, { documents: new Map([[pdf, { content: text }]]), now: NOW }),
    ).rejects.toThrow(
      'Unsupported: text in a PDF item, which keeps a file of its own. No change to the project or its settings gets past this stop',
    );
    expect(snapshot(files)).toEqual(before);
    const notes = await documents.promises.text(pdf, 'notes');
    await insertParagraphs(project, notes, 0, [{ text: 'A note on the PDF.' }]);
    const saved = await saveProject(await openInMemory(dir, files), {
      documents: new Map([[pdf, { content: await documents.promises.text(pdf), notes }]]),
      now: NOW,
    });
    expect(saved.written).toContain(path.join(dir, 'Files', 'Data', pdf, 'notes.rtf'));
    expect(await isThere(files.promises, path.join(dir, 'Files', 'Data', pdf, 'content.rtf'))).toBe(
      false,
    );
  });

  it('writes a changed document over its RTF and stamps it, and the project, as Scrivener does', async () => {
    const { dir, files } = await copyOf('basic.scriv');
    const project = await openInMemory(dir, files);
    const chapter = project.binder[0]!.children[0]!.children[0]!;
    const documents = projectDocuments(dir, files);
    const text = await documents.promises.text(chapter.id);
    const [first] = text.paragraphs;
    first!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    const modId = project.modId;
    const result = await saveProject(project, {
      documents: new Map([[chapter.id, { content: text, synopsis: 'Now with a synopsis' }]]),
      now: NOW,
    });
    const data = path.join(dir, 'Files', 'Data', chapter.id);
    expect(result.written).toEqual(
      expect.arrayContaining([
        path.join(data, 'content.rtf'),
        path.join(data, 'synopsis.txt'),
        project.file,
      ]),
    );
    const reopened = await openInMemory(dir, files);
    const saved = findItem(indexBinder(reopened.binder), chapter.id);
    expect(saved.modified).toMatch(/^2026-11-02 09:30:15 [+-]\d{4}$/);
    expect(reopened.modified).toBe(saved.modified);
    expect(reopened.modId).not.toBe(modId);
    expect(await projectDocuments(dir, files).promises.synopsis(chapter.id)).toBe(
      'Now with a synopsis',
    );
    const compiled = await compileModel(await readModel(await openInMemory(dir, files)), {
      now: NOW,
    });
    expect(compiled).toContain('Rewritten.');
  });

  it('leaves an item’s stamp as it was when a write of its changed document fails', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const full: typeof files = {
      ...files,
      writeAll: async (changes) => {
        const made = [...changes];
        if (made.some(([file]) => file.endsWith('.scrivx'))) {
          throw new Error('The disk is full.');
        }
        await files.writeAll(made);
      },
    };
    const project = await openInMemory(dir, full);
    const item = findItem(indexBinder(project.binder), 'A');
    const { modified } = item;
    const content = await projectDocuments(dir, full).promises.text('A');
    await insertParagraphs(project, content, 0, [{ text: 'two' }]);
    const documents = new Map([['A', { content }]]);
    await expect(saveProject(project, { documents, now: NOW })).rejects.toThrow(
      'The disk is full.',
    );
    expect(item.modified).toBe(modified);
  });

  it('leaves the project’s stamps as they were when a write fails', async () => {
    const { dir, held } = heldFixture('basic.scriv');
    const files = held();
    const full: typeof files = {
      ...files,
      writeAll: async (changes) => {
        const made = [...changes];
        if (made.some(([file]) => file.endsWith('.scrivx'))) {
          throw new Error('The disk is full.');
        }
        await files.writeAll(made);
      },
    };
    const project = await openInMemory(dir, full);
    const { modified, modId } = project;
    setItem(project, project.binder[0]!, { title: 'Renamed' });
    await expect(saveProject(project, { now: NOW })).rejects.toThrow('The disk is full.');
    expect({ modified: project.modified, modId: project.modId }).toEqual({ modified, modId });
    expect((await saveProject(await openInMemory(dir, files), { now: NOW })).written).toEqual([]);
  });

  it('writes a new item’s documents into a folder of its own, and removes what is emptied', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text: 'a', synopsis: 'gone', styles: ['S-HEADING'] }],
    });
    const project = await openInMemory(dir, files);
    const draft = project.binder[0]!;
    const added = newBinderItem('Text', 'New', NOW);
    draft.children.push(added, newBinderItem('Folder'));
    expect(added).toMatchObject({
      created: added.modified,
      textSettings: { textSelection: [0, 0] },
    });
    const fresh = readDocumentText(rtfDocument('<$Scr_Ps::0>new text<!$Scr_Ps::0>'), ['S-HEADING']);
    const plain = { ...(await projectDocuments(dir, files).promises.text('A')), styleIds: [] };
    const result = await saveProject(project, {
      documents: new Map([
        [added.id, { content: fresh }],
        ['A', { content: plain, synopsis: '' }],
      ]),
      now: NOW,
    });
    const data = path.join(dir, 'Files', 'Data');
    expect(result.written).toContain(path.join(data, added.id, 'content.rtf'));
    expect(result.removed).toEqual([
      path.join(data, 'A', 'content.styles'),
      path.join(data, 'A', 'synopsis.txt'),
    ]);
    expect((await projectDocuments(dir, files).promises.text(added.id)).source).toBe(fresh.source);
    expect((await projectDocuments(dir, files).promises.text(added.id)).styleIds).toEqual([
      'S-HEADING',
    ]);
  });

  it('saves a changed compile format, and warns of a project Scrivener may have open', async () => {
    const { dir, files } = fixtureFiles({ items: [] });
    await files.writeAll([[path.join(dir, 'Files', 'user.lock'), textBytes('')]]);
    const file = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const format = await readFormatFile(file, files.promises);
    format.model.name = 'Renamed';
    const result = await saveProject(await openInMemory(dir, files), {
      formats: [format],
      now: NOW,
    });
    expect(result.written).toContain(file);
    expect(result.warnings).toEqual([
      'Scrivener may have this project open, and could save over changes made here.',
    ]);
    expect((await readFormatFile(file, files.promises)).name).toBe('Renamed');
  });

  it('says nothing of Scrivener when the save writes nothing', async () => {
    const { dir, files } = fixtureFiles({ items: [] });
    await files.writeAll([[path.join(dir, 'Files', 'user.lock'), textBytes('')]]);
    const result = await saveProject(await openInMemory(dir, files), { now: NOW });
    expect(result).toMatchObject({ written: [], removed: [], warnings: [] });
  });

  it('keeps a document’s comments and style IDs, and leaves alone what did not change', async () => {
    const { dir, files } = await copyOf('outstanding.scriv');
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    const [comments = ''] = [...files.stamps().keys()].filter(
      (file) => path.basename(file) === 'content.comments',
    );
    const commented = path.basename(path.dirname(comments));
    const text = await documents.promises.text(commented);
    text.comments[0]!.collapsed = true;
    const result = await saveProject(project, {
      documents: new Map([
        [commented, { content: text, notes: await documents.promises.text(commented, 'notes') }],
      ]),
      now: NOW,
    });
    const data = path.join(dir, 'Files', 'Data', commented);
    expect(result.written).toEqual([path.join(data, 'content.comments'), project.file]);
    expect(
      (await projectDocuments(dir, files).promises.text(commented)).comments[0]!.collapsed,
    ).toBe(true);
    const unchanged = await openInMemory(dir, files);
    const same = new Map([
      [commented, { content: await projectDocuments(dir, files).promises.text(commented) }],
    ]);
    expect((await saveProject(unchanged, { documents: same })).written).toEqual([]);
  });

  it('saves new text past comments it does not change, and refuses a change to comments with a Yes or No setting that is neither', async () => {
    const { dir, files } = await copyOf('outstanding.scriv');
    const [comments = ''] = [...files.stamps().keys()].filter(
      (file) => path.basename(file) === 'content.comments',
    );
    const held = (await readTextAsync(files.promises, comments)).replace(
      'Collapsed="No"',
      'Collapsed="no"',
    );
    await files.writeAll([[comments, textBytes(held)]]);
    const commented = path.basename(path.dirname(comments));
    const project = await openInMemory(dir, files);
    const text = await projectDocuments(dir, files).promises.text(commented);
    const said = 'the Yes or No value "no" of the Collapsed attribute of Comment';
    expect([...text.unsupported.unknown]).toEqual([said]);
    await insertParagraphs(project, text, 0, [{ text: 'New words.' }]);
    await saveProject(project, { documents: new Map([[commented, { content: text }]]), now: NOW });
    expect(await readTextAsync(files.promises, comments)).toBe(held);
    const saved = await projectDocuments(dir, files).promises.text(commented);
    const rtf = path.join(path.dirname(comments), 'content.rtf');
    expect(await readTextAsync(files.promises, rtf)).toContain('New words.');
    saved.comments[0]!.collapsed = true;
    const before = snapshot(files);
    const change = new Map([[commented, { content: saved }]]);
    await expect(saveProject(project, { documents: change, now: NOW })).rejects.toThrow(
      `Unsupported: a write of the comments file, which holds ${said}`,
    );
    expect(snapshot(files)).toEqual(before);
  });

  it('saves a project that was never compiled, and has no styles', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }], neverCompiled: true });
    await files.writeAll([[path.join(dir, 'Files', 'styles.xml'), undefined]]);
    const project = await openInMemory(dir, files);
    project.binder[0]!.children[0]!.title = 'Renamed';
    expect((await saveProject(project, { now: NOW })).written).toEqual([project.file]);
    expect(await isThere(files.promises, path.join(dir, 'Settings', 'compile.xml'))).toBe(false);
    expect(await isThere(files.promises, path.join(dir, 'Files', 'styles.xml'))).toBe(false);
  });

  it('refuses a project read with what it does not know, writing nothing', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    const file = path.join(dir, 'Fixture.scrivx');
    await files.writeAll([
      [
        file,
        textBytes(
          (await readTextAsync(files.promises, file)).replace('<Binder>', '<Binder><Odd/>'),
        ),
      ],
    ]);
    const before = snapshot(files);
    const project = await openInMemory(dir, files);
    project.binder[0]!.title = 'Changed';
    await expect(saveProject(project, { now: NOW })).rejects.toThrow(
      'Unsupported: a write of the project file, which holds a Odd element in Binder',
    );
    expect(snapshot(files)).toEqual(before);
  });

  it('reads a Yes or No setting of the project file that is neither, and refuses to write it', async () => {
    const { files, project } = await withOdd('Fixture.scrivx', 'Collates="Yes"', 'Collates="yes"');
    const said = 'the Yes or No value "yes" of the Collates attribute of PrintSettings';
    expect([...project.unsupported.scrivx.unknown]).toEqual([said]);
    const before = snapshot(files);
    project.binder[0]!.title = 'Changed';
    await expect(saveProject(project, { now: NOW })).rejects.toThrow(
      `Unsupported: a write of the project file, which holds ${said}`,
    );
    expect(snapshot(files)).toEqual(before);
  });

  it('saves past compile settings it does not change, and refuses a change to one with a Yes or No setting that is neither', async () => {
    const odd = '<IncludeTitles>1<';
    const { files, project } = await withOdd('Settings/compile.xml', '<IncludeTitles>Yes<', odd);
    const said = 'the Yes or No value "1" of the IncludeTitles element in Scriptwriting';
    expect([...project.unsupported.compileSettings.unknown]).toEqual([said]);
    const settings = path.join(project.dir, 'Settings', 'compile.xml');
    const held = await readTextAsync(files.promises, settings);
    project.binder[0]!.title = 'Changed';
    await saveProject(project, { now: NOW });
    expect((await openInMemory(project.dir, files)).binder[0]!.title).toBe('Changed');
    expect(await readTextAsync(files.promises, settings)).toBe(held);
    const before = snapshot(files);
    const { options } = project.compileSettings!.projectSettings;
    options.removeAnnotations = !options.removeAnnotations;
    await expect(saveProject(project, { now: NOW })).rejects.toThrow(
      `Unsupported: a write of the compile settings, which holds ${said}`,
    );
    expect(snapshot(files)).toEqual(before);
  });
});

describe("Scrivener's records of a changed document", () => {
  const INDEX = `<?xml version="1.0" encoding="UTF-8"?>
<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A">
            <Title>A</Title>
            <Text>old</Text>
            <Comments>said</Comments>
        </Document>
        <Document ID="B">
            <Title>B</Title>
            <Text>stale</Text>
        </Document>
    </Documents>
</SearchIndexes>`;

  async function recorded() {
    const { dir, files } = fixtureFiles({
      items: [
        { id: 'A', title: 'A', text: 'one' },
        { id: 'B', title: 'B', text: 'two' },
        { id: 'C', title: 'C', text: 'three' },
      ],
    });
    await files.writeAll([[path.join(dir, 'Files', 'search.indexes'), textBytes(INDEX)]]);
    const b = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'B', 'content.rtf'));
    await files.writeAll([
      [
        path.join(dir, 'Files', 'Data', 'docs.checksum'),
        textBytes(`b/content.rtf=${checksumOf(b)}`),
      ],
    ]);
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    return { dir, files, project, documents };
  }

  it('keeps the checksums and search index up with it, and leaves the rest', async () => {
    const { dir, files, project, documents } = await recorded();
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    await saveProject(project, { documents: new Map([['A', { content, synopsis: 'short' }]]) });
    const { checksums, searchIndex } = await readProjectFiles(dir, files);
    const rtf = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
    expect(checksums?.get('a/content.rtf')).toBe(checksumOf(rtf));
    expect(checksums?.get('a/synopsis.txt')).toBe(checksumOf(textBytes('short')));
    const b = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'B', 'content.rtf'));
    expect(checksums?.get('b/content.rtf')).toBe(checksumOf(b));
    expect(searchIndex?.documents[0]).toEqual({
      id: 'A',
      title: 'A',
      synopsis: 'short',
      text: 'Rewritten.',
      comments: 'said',
    });
    expect(searchIndex?.documents[1]?.text).toBe('stale');
  });

  it("writes only the changed text into the index, and keeps every other byte as Scrivener's", async () => {
    const { dir, files, project, documents } = await recorded();
    const file = path.join(dir, 'Files', 'search.indexes');
    const odd = INDEX.replace(
      /<Document ID="B">[^]*?<\/Document>/,
      '<Document ID="B"><Title Lang="en">B</Title>\t<Text>stale</Text></Document>',
    );
    await files.writeAll([[file, textBytes(odd)]]);
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    await saveProject(project, { documents: new Map([['A', { content }]]) });
    expect(await readTextAsync(files.promises, file)).toBe(
      odd.replace('<Text>old', '<Text>Rewritten.'),
    );
    const before = snapshot(files);
    await saveProject(await openInMemory(dir, files), { documents: new Map([['A', { content }]]) });
    expect(snapshot(files)).toEqual(before);
  });

  it('reports the checksum line and index entry of a saved document as it wrote them', async () => {
    const { dir, files, project, documents } = await recorded();
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    const { records } = await saveProject(project, { documents: new Map([['A', { content }]]) });
    const rtf = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
    expect(records.checksums).toEqual(new Map([['a/content.rtf', checksumOf(rtf)]]));
    expect(records.index).toEqual(
      new Map([['A', (await readProjectFiles(dir, files)).searchIndex?.documents[0]]]),
    );
  });

  it('reports an emptied synopsis as its checksum line taken out', async () => {
    const { project } = await recorded();
    await saveProject(project, { documents: new Map([['C', { synopsis: 'short' }]]) });
    const { records } = await saveProject(project, {
      documents: new Map([['C', { synopsis: '' }]]),
    });
    expect(records.checksums).toEqual(new Map([['c/synopsis.txt', undefined]]));
  });

  it('reports only the index entry of a renamed item, and nothing where neither record is', async () => {
    const { dir, files, project } = await recorded();
    setItem(project, findItem(indexBinder(project.binder), 'B'), { title: 'Renamed' });
    const { records } = await saveProject(project);
    expect(records).toEqual({
      checksums: new Map(),
      index: new Map([['B', { id: 'B', title: 'Renamed', text: 'stale' }]]),
    });
    await files.writeAll([[path.join(dir, 'Files', 'search.indexes'), undefined]]);
    await files.writeAll([[path.join(dir, 'Files', 'Data', 'docs.checksum'), undefined]]);
    const again = await openInMemory(dir, files);
    const content = await projectDocuments(dir, files).promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'x', format: {} }];
    setItem(again, findItem(indexBinder(again.binder), 'C'), { title: 'Other' });
    const none = await saveProject(again, { documents: new Map([['A', { content }]]) });
    expect(none.records).toEqual(nothingSaved.records);
  });

  it('leaves a search index that does not read as it is, which Scrivener rebuilds', async () => {
    const { dir, files, project, documents } = await recorded();
    const index = path.join(dir, 'Files', 'search.indexes');
    await files.writeAll([[index, textBytes('not an index')]]);
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    const { written, records } = await saveProject(project, {
      documents: new Map([['A', { content }]]),
    });
    expect(written.some((file) => file.endsWith('content.rtf'))).toBe(true);
    expect(await readTextAsync(files.promises, index)).toBe('not an index');
    expect(records.index).toEqual(new Map());
    expect(records.checksums.has('a/content.rtf')).toBe(true);
  });

  it('changes only the changed documents’ checksums, and keeps every other byte Scrivener wrote', async () => {
    const { dir, files, project, documents } = await recorded();
    const file = path.join(dir, 'Files', 'Data', 'docs.checksum');
    const theirs =
      'b/content.rtf=stale\r\nnot a checksum \xff\na/content.rtf=old\r\nc/notes.rtf=1\n';
    await files.writeAll([[file, latin1Bytes(theirs)]]);
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    await saveProject(project, { documents: new Map([['A', { content, synopsis: 'short' }]]) });
    const rtf = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
    // A save puts only the lines of the files it writes right: B's and C's stale lines stay.
    const sums = `a/content.rtf=${checksumOf(rtf)}\r\nc/notes.rtf=1\n`;
    const mine = `${sums}a/synopsis.txt=${checksumOf(textBytes('short'))}`;
    const expected = `b/content.rtf=stale\r\nnot a checksum \xff\n${mine}`;
    expect(latin1Text(await files.promises.readFile(file))).toBe(expected);
    // An empty file takes the new lines alone.
    await files.writeAll([[file, textBytes('')]]);
    await saveProject(await openInMemory(dir, files), {
      documents: new Map([['A', { synopsis: 'other' }]]),
    });
    expect(await readTextAsync(files.promises, file)).toBe(
      `a/synopsis.txt=${checksumOf(textBytes('other'))}`,
    );
  });

  it('writes no checksums, and stamps nothing, for a save that changes no document', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'docs.checksum');
    await files.writeAll([[file, textBytes('a/content.rtf=stale\nz/content.rtf=1\n')]]);
    files.takeChanges();
    const project = await openInMemory(dir, files);
    const { modified } = project;
    expect((await saveProject(project, { now: NOW })).written).toEqual([]);
    expect(project.modified).toBe(modified);
    expect(files.takeChanges().written.has(file)).toBe(false);
  });

  it('puts each stale line of an item right when told to, as a merge does', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'docs.checksum');
    await files.writeAll([
      [file, textBytes('a/content.rtf=stale\na/notes.rtf=gone\nz/content.rtf=1\n')],
    ]);
    const rtf = await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
    const { records } = await saveProject(await openInMemory(dir, files), {
      repairChecksums: true,
    });
    expect(records.checksums).toEqual(
      new Map([
        ['a/content.rtf', checksumOf(rtf)],
        ['a/notes.rtf', undefined],
      ]),
    );
    expect(new TextDecoder().decode(await files.promises.readFile(file))).toBe(
      `a/content.rtf=${checksumOf(rtf)}\nz/content.rtf=1\n`,
    );
  });

  it('adds what the index has not got, and drops what a document no longer has', async () => {
    const { dir, files, project, documents } = await recorded();
    const notes = await documents.promises.text('C', 'notes');
    await insertParagraphs(project, notes, 0, [{ text: 'noted' }]);
    await saveProject(project, { documents: new Map([['C', { notes, synopsis: 'short' }]]) });
    const entry = (await readProjectFiles(dir, files)).searchIndex?.documents.at(-1);
    expect(entry).toEqual({ id: 'C', title: 'C', synopsis: 'short', notes: 'noted' });
    const emptied = await saveProject(await openInMemory(dir, files), {
      documents: new Map([['C', { synopsis: '' }]]),
    });
    expect(emptied.removed.some((file) => file.endsWith('synopsis.txt'))).toBe(true);
    expect((await readProjectFiles(dir, files)).checksums?.has('c/synopsis.txt')).toBe(false);
  });

  it('keeps the index up with a renamed item and a new one, and leaves the rest', async () => {
    const { dir, files, project } = await recorded();
    const index = indexBinder(project.binder);
    setItem(project, findItem(index, 'A'), { title: 'Renamed' });
    project.binder[0]!.title = 'Manuscript';
    const added = addItem(project, 'Text', 'New', { parent: project.binder[0]! });
    addItem(project, 'Text', undefined, { parent: project.binder[0]! });
    await saveProject(project);
    expect((await readProjectFiles(dir, files)).searchIndex?.documents).toEqual([
      { id: 'A', title: 'Renamed', text: 'old', comments: 'said' },
      { id: 'B', title: 'B', text: 'stale' },
      { id: added.id, title: 'New' },
    ]);
    const again = await openInMemory(dir, files);
    setItem(again, findItem(indexBinder(again.binder), 'A'), { title: '' });
    await saveProject(again);
    expect((await readProjectFiles(dir, files)).searchIndex?.documents[0]).toEqual({
      id: 'A',
      text: 'old',
      comments: 'said',
    });
  });

  it('leaves the index as it is for an item moved to the Trash', async () => {
    const { dir, files } = await copyOf('basic.scriv');
    const index = path.join(dir, 'Files', 'search.indexes');
    const before = await readTextAsync(files.promises, index);
    const project = await openInMemory(dir, files);
    trashItem(project, project.binder[0]!.children[0]!);
    expect((await saveProject(project)).written).toEqual([project.file]);
    expect(await readTextAsync(files.promises, index)).toBe(before);
  });

  it('keeps the index up with a document’s comments', async () => {
    const { dir, files } = await copyOf('outstanding.scriv');
    const id = 'A0000000-0000-4000-8000-000000000138';
    const entry = async () =>
      (await readProjectFiles(dir, files)).searchIndex?.documents.find((each) => each.id === id);
    const content = await projectDocuments(dir, files).promises.text(id);
    content.comments[0]!.text.paragraphs[0]!.content = [{ kind: 'text', text: 'new', format: {} }];
    await saveProject(await openInMemory(dir, files), { documents: new Map([[id, { content }]]) });
    expect(await entry()).toMatchObject({ text: 'Some commented words here.', comments: 'new' });
    content.comments = [];
    await saveProject(await openInMemory(dir, files), { documents: new Map([[id, { content }]]) });
    expect(await entry()).toEqual({
      id,
      title: 'Comments kept',
      text: 'Some commented words here.',
    });
  });

  it('indexes an item with no title', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', text: 'one' }] });
    await files.writeAll([[path.join(dir, 'Files', 'search.indexes'), textBytes(INDEX)]]);
    const project = await openInMemory(dir, files);
    const content = await projectDocuments(dir, files).promises.text('A');
    await saveProject(project, { documents: new Map([['A', { content }]]) });
    expect((await readProjectFiles(dir, files)).searchIndex?.documents[0]?.title).toBeUndefined();
  });

  it('leaves the records as Scrivener wrote them for documents saved as they were read', async () => {
    // Scrivener indexes a table's cells in its own way, which an unchanged document keeps.
    const { dir, files } = await copyOf('tables.scriv');
    const before = snapshot(files);
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    const texts = flatten(project.binder).filter(({ type }) => type === 'Text');
    const unchanged = new Map<string, ItemDocumentsChange>();
    for (const { id } of texts) {
      unchanged.set(id, { content: await documents.promises.text(id) });
    }
    expect((await saveProject(project, { documents: unchanged })).written).toEqual([]);
    expect(snapshot(files)).toEqual(before);
  });

  it('writes neither record when a save changes no document, or there is none to write', async () => {
    const { dir, files, project, documents } = await recorded();
    const unchanged = await saveProject(project, { documents: new Map() });
    expect(unchanged.written).toEqual([]);
    await files.writeAll([[path.join(dir, 'Files', 'search.indexes'), undefined]]);
    await files.writeAll([[path.join(dir, 'Files', 'Data', 'docs.checksum'), undefined]]);
    const content = await documents.promises.text('A');
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'x', format: {} }];
    await saveProject(project, { documents: new Map([['A', { content }]]) });
    expect(await isThere(files.promises, path.join(dir, 'Files', 'search.indexes'))).toBe(false);
  });
});
