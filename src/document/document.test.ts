import * as fs from 'node:fs';
import { heldFolder } from '../../test/held-fixture.ts';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import {
  commentText,
  documentRichText,
  NEW_COMMENT_COLOR,
  newComment,
  projectDocuments,
  writeComments,
} from './document.ts';
import { keptDocuments } from './kept-documents.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { same } from '../rtf/rich-text.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { newUnread, unreadList } from '../xml/xml-codec.ts';
import { textBytes } from '../project/files.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');

/** The folder of a project's documents. */
const DATA = path.join('Files', 'Data');

/** The most documents that one test reads. */
const MOST_READ = 40;

/** The documents of a fixture, in parts that one test each reads. */
function partsOf(name: string) {
  const dir = path.join(FIXTURES, name);
  const texts = fs
    .readdirSync(path.join(dir, DATA), { recursive: true, encoding: 'utf8' })
    .filter((file) => /^[^/\\]+[/\\](?:content|notes)\.rtf$/.test(file))
    .toSorted();
  return Array.from({ length: Math.ceil(texts.length / MOST_READ) }, (_, at) => ({
    name,
    dir,
    first: at * MOST_READ + 1,
    files: texts.slice(at * MOST_READ, (at + 1) * MOST_READ),
  }));
}

/** The documents of every fixture. */
const WHOLE = fs
  .readdirSync(FIXTURES)
  .filter((file) => file.endsWith('.scriv'))
  .flatMap(partsOf);

describe('projectDocuments', () => {
  it.each(WHOLE)(
    'reads the documents of $name whole, from $first: each model gives back the rich text it was read from',
    async ({ dir, files }) => {
      const documents = projectDocuments(dir, heldFolder(dir).held());
      const incomplete: string[] = [];
      for (const file of files) {
        const [id, rtfFile] = file.split(path.sep);
        const source = fs.readFileSync(path.join(dir, DATA, file), 'latin1');
        const part = rtfFile === 'notes.rtf' ? 'notes' : 'content';
        const document = await documents.promises.text(id!, part);
        if (!same(documentRichText(document), readRichText(source)) || document.source !== source) {
          incomplete.push(file);
        }
        expect(await documents.promises.text(id!, part)).toEqual(document);
      }
      expect(incomplete).toEqual([]);
    },
  );

  it("reads the style IDs a document's markers number, its synopsis, and nothing for no files", async () => {
    const { dir, files } = fixtureFiles({
      items: [
        { id: 'A', text: '<$Scr_Cs::1>a<!$Scr_Cs::1>', styles: [STYLES.codeSpan, 'GONE'] },
        { id: 'B', text: 'b', synopsis: 'first' },
        { id: 'C' },
      ],
    });
    const documents = projectDocuments(dir, files);
    const [paragraph] = (await documents.promises.text('A')).paragraphs;
    expect((await documents.promises.text('A')).styleIds).toEqual([STYLES.codeSpan, 'GONE']);
    expect(paragraph!.content[0]).toMatchObject({ kind: 'style', index: 1 });
    expect((await documents.promises.text('B')).styleIds).toEqual([]);
    expect(await documents.promises.synopsis('B')).toBe('first');
    expect(await documents.promises.synopsis('C')).toBe('');
    expect(await documents.promises.text('C')).toMatchObject({ paragraphs: [], source: '' });
  });
});

/** A project of item A alone, its files held by their paths, with each read that one asks for. */
function heldByPath() {
  const { dir, files: whole } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text: 'one', synopsis: 'first' }],
  });
  const asked: string[] = [];
  const refused = { error: undefined as Error | undefined };
  const files = memoryFiles([], whole.all().keys(), {
    async read(file) {
      asked.push(path.basename(file));
      if (refused.error) {
        throw refused.error;
      }
      return await whole.promises.readFile(file);
    },
  });
  return { dir, files, asked, refused };
}

describe("a project's documents as promises", () => {
  it('wait for each file that the files hold by its path alone, and read no other', async () => {
    const { dir, files, asked } = heldByPath();
    const { promises } = projectDocuments(dir, files);
    expect(await promises.synopsis('A')).toBe('first');
    expect((await promises.text('A')).source).toContain('one');
    expect(asked).toEqual(['synopsis.txt', 'content.rtf']);
  });

  it('are empty for an item with no files', async () => {
    const { dir, files } = heldByPath();
    const { promises } = projectDocuments(dir, files);
    expect(await promises.synopsis('B')).toBe('');
    expect(await promises.text('A', 'notes')).toMatchObject({ paragraphs: [], source: '' });
  });

  it('stop on a read that fails, and are never empty for it', async () => {
    const { dir, files, refused } = heldByPath();
    refused.error = new Error('EACCES: permission denied, open content.rtf');
    const { promises } = projectDocuments(dir, files);
    await expect(promises.text('A')).rejects.toBe(refused.error);
    await expect(promises.synopsis('A')).rejects.toBe(refused.error);
  });
});

describe('a comments file as current Scrivener writes it', () => {
  it('reads and writes it back in that form, a linked footnote included', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.comments');
    const text = rtfDocument('note');
    await files.writeAll([
      [
        file,
        textBytes(
          `<?xml version="1.0" encoding="UTF-8"?>\n<Comments>\n    <Comment ID="C" Footnote="Yes" Color="0.1 0.2 0.3"><![CDATA[${text}]]></Comment>\n</Comments>\n`,
        ),
      ],
    ]);
    const document = await projectDocuments(dir, files).promises.text('A');
    expect(document.comments[0]).toMatchObject({ id: 'C', footnote: true });
    expect(document.commentsVersion).toBeUndefined();
    expect(unreadList(document.unsupported)).toEqual([]);
    const written = writeComments(document);
    expect(written).toContain('<Comments>');
    expect(written).toContain('Footnote="Yes"');
    expect(written).not.toContain('Collapsed');
    expect(written.endsWith('</Comments>')).toBe(true);
  });

  it('reads a Yes or No setting of a comment that is neither, and refuses to write the file', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.comments');
    const held = `<?xml version="1.0" encoding="UTF-8"?>\n<Comments>\n    <Comment ID="C" Footnote="yes" Color="0.1 0.2 0.3"><![CDATA[${rtfDocument('note')}]]></Comment>\n</Comments>`;
    await files.writeAll([[file, textBytes(held)]]);
    const document = await projectDocuments(dir, files).promises.text('A');
    expect(unreadList(document.unsupported)).toEqual([
      'the Yes or No value "yes" of the Footnote attribute of Comment',
    ]);
    expect(() => writeComments(document)).toThrow(
      'Unsupported: a write of the comments file, which holds the Yes or No value "yes" of the Footnote attribute of Comment',
    );
  });

  it("reads a comment's author, and writes it back where it was", async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.comments');
    const held = `<?xml version="1.0" encoding="UTF-8"?>\n<Comments>\n    <Comment ID="C" Author="Ann" Color="0.1 0.2 0.3"><![CDATA[${rtfDocument('note')}]]></Comment>\n</Comments>`;
    await files.writeAll([[file, textBytes(held)]]);
    const document = await projectDocuments(dir, files).promises.text('A');
    expect(document.comments[0]).toMatchObject({ id: 'C', author: 'Ann' });
    expect(unreadList(document.unsupported)).toEqual([]);
    expect(writeComments(document)).toBe(held);
  });

  it('keeps an older file in the form it was read', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.comments');
    const text = rtfDocument('note');
    await files.writeAll([
      [
        file,
        textBytes(
          `<Comments Version="1.0"><Comment ID="C" Collapsed="No" Color="0.1 0.2 0.3"><![CDATA[${text}]]></Comment></Comments>`,
        ),
      ],
    ]);
    const written = writeComments(await projectDocuments(dir, files).promises.text('A'));
    expect(written).toContain('Version="1.0"');
    expect(written).toContain('Collapsed="No"');
  });
});

describe('keptDocuments', () => {
  it('reads a document once while its files hold the same bytes, and again once they change', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const { dir } = fixture;
    const data = path.join(dir, 'Files', 'Data', 'A');
    const files = memoryFiles(
      await Promise.all(
        (await fixture.files.promises.readdir(data)).map(
          async (name): Promise<[string, Uint8Array]> => [
            path.join(data, name),
            await fixture.files.promises.readFile(path.join(data, name)),
          ],
        ),
      ),
    );
    const documents = keptDocuments(dir, files);
    const first = await documents.promises.text('A');
    expect(await documents.promises.text('A')).toBe(first);
    expect(await documents.promises.text('A', 'notes')).not.toBe(first);
    await files.writeAll([
      [path.join(data, 'content.rtf'), new TextEncoder().encode(rtfDocument('two'))],
    ]);
    const again = await documents.promises.text('A');
    expect(again).not.toBe(first);
    expect(again.paragraphs).toHaveLength(1);
    expect(await documents.promises.synopsis('A')).toBe('');
  });

  it('goes by the stamps of the files, so a document that did not change reads no file', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const rtf = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const documents = keptDocuments(dir, files);
    const first = await documents.promises.text('A');
    const read = vi.spyOn(files.promises, 'readFile');
    expect(await documents.promises.text('A')).toBe(first);
    expect(await documents.promises.text('A')).toBe(first);
    const goBack = files.checkpoint();
    await files.writeAll([[rtf, textBytes(rtfDocument('two'))]]);
    goBack();
    expect(await documents.promises.text('A')).toBe(first);
    expect(read).not.toHaveBeenCalled();
    files.takeIn(rtf, textBytes(rtfDocument('three')));
    expect((await documents.promises.text('A')).source).toContain('three');
  });

  it('answers calls that need one document at the same time from one read', async () => {
    const { dir, files, asked } = heldByPath();
    const { promises } = keptDocuments(dir, files);
    const [one, other] = await Promise.all([promises.text('A'), promises.text('A')]);
    expect(one).toBe(other);
    expect(await promises.text('A')).toBe(one);
    expect(asked).toEqual(['content.rtf']);
  });

  it('keeps nothing of a read that fails, so the next call reads again', async () => {
    const { dir, files, refused } = heldByPath();
    const { promises } = keptDocuments(dir, files);
    refused.error = new Error('EACCES: permission denied, open content.rtf');
    await expect(promises.text('A')).rejects.toBe(refused.error);
    refused.error = undefined;
    expect((await promises.text('A')).source).toContain('one');
  });
});

describe('kept documents over a copy of the files', () => {
  it('share what either reads while the files are the same', async () => {
    const { dir, files, asked } = heldByPath();
    const documents = keptDocuments(dir, files);
    const beside = documents.over(files.copy());
    const read = await beside.promises.text('A');
    expect(await documents.promises.text('A')).toBe(read);
    expect(await documents.over(files.copy()).promises.text('A')).toBe(read);
    expect(asked).toEqual(['content.rtf']);
  });

  it('share one read of a document that both need at the same time', async () => {
    const { dir, files, asked } = heldByPath();
    const documents = keptDocuments(dir, files);
    const beside = documents.over(files.copy());
    const [one, other] = await Promise.all([
      documents.promises.text('A'),
      beside.promises.text('A'),
    ]);
    expect(one).toBe(other);
    expect(asked).toEqual(['content.rtf']);
  });

  it('stay as the copy holds them once the files change, and change nothing of the files', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const rtf = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const documents = keptDocuments(dir, files);
    const beside = documents.over(files.copy());
    const before = await documents.promises.text('A');
    const copied = structuredClone(before);
    await files.writeAll([[rtf, textBytes(rtfDocument('two'))]]);
    expect((await documents.promises.text('A')).source).toContain('two');
    expect(await beside.promises.text('A')).toEqual(copied);
    expect((await beside.promises.text('A')).source).toContain('one');
    expect((await documents.promises.text('A')).source).toContain('two');
  });

  it('read again what the copy holds, where the files change while it waits for their read', async () => {
    const { dir, files } = heldByPath();
    const rtf = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const documents = keptDocuments(dir, files);
    const beside = documents.over(files.copy());
    const [mine, theirs] = [documents.promises.text('A'), beside.promises.text('A')];
    await files.writeAll([[rtf, textBytes(rtfDocument('two'))]]);
    expect((await mine).source).toContain('two');
    expect((await theirs).source).toContain('one');
  });

  it('fail no later read of the files where a read of the copy fails', async () => {
    const { dir, files, refused } = heldByPath();
    const documents = keptDocuments(dir, files);
    refused.error = new Error('EACCES: permission denied, open content.rtf');
    await expect(documents.over(files.copy()).promises.text('A')).rejects.toBe(refused.error);
    refused.error = undefined;
    expect((await documents.promises.text('A')).source).toContain('one');
  });
});

describe('a new linked comment or footnote', () => {
  it('says its lines, in the yellow a new one has, and names no author', () => {
    const comment = newComment('C1', 'one\ntwo', false);
    expect(comment).toMatchObject({ id: 'C1', color: NEW_COMMENT_COLOR });
    expect(comment).not.toHaveProperty('footnote');
    expect(comment).not.toHaveProperty('author');
    expect(commentText(comment)).toBe('one\ntwo');
  });

  it('is a footnote when asked, and writes as one', () => {
    const footnote = newComment('F1', 'See page 4.', true);
    expect(footnote.footnote).toBe(true);
    expect(writeComments({ comments: [footnote], unsupported: newUnread() })).toContain(
      `<Comment ID="F1" Footnote="Yes" Color="${NEW_COMMENT_COLOR.join(' ')}">`,
    );
  });
});
