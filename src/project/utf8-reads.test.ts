import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { readFormatFile, writeFormat } from '../compile/compile-format.ts';
import { findFormat } from '../compile/compiled-format.ts';
import { projectDocuments, writeComments } from '../document/document.ts';
import { NOT_UTF8 } from '../xml/xml.ts';
import { textBytes, utf8Text } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { readProjectFiles, writeProjectFiles } from './project-files.ts';
import type { ProjectFiles } from './project-files.ts';
import { saveProject } from './save.ts';
import { layRecords, readSearchIndex } from './search-index.ts';
import { addSnapshot } from './snapshots.ts';
import { NO_WAY_PAST, NotUtf8Error, UnsupportedError } from './unsupported.ts';

const { dir, held } = heldFixture('basic.scriv');
const SCRIVX = path.join(dir, 'basic.scrivx');
const INDEX = path.join(dir, 'Files/search.indexes');
const CHAPTER = 'FB3F99B8-AC21-456B-8819-6D8DB0630B6C';

/** A byte that is never UTF-8. */
const NOT_A_UTF8_BYTE = 0xff;

/** The bytes with a byte that is not UTF-8 put in after the first `after` they hold. */
function withBadByte(bytes: Uint8Array, after: string): Uint8Array {
  const marker = textBytes(after);
  const at = bytes.findIndex((_, start) => marker.every((byte, i) => bytes[start + i] === byte));
  if (at < 0) {
    throw new Error(`no ${after} in the bytes`);
  }
  const end = at + marker.length;
  return Uint8Array.from([...bytes.subarray(0, end), NOT_A_UTF8_BYTE, ...bytes.subarray(end)]);
}

/** A copy of the fixture with a byte that is not UTF-8 in a title of each file named. */
async function badCopy(...files: string[]) {
  const copy = held();
  for (const file of files) {
    await copy.writeAll([
      [file, withBadByte(await copy.promises.readFile(file), '<Title>Chapter')],
    ]);
  }
  copy.takeChanges();
  return copy;
}

const sameBytes = (one: Uint8Array, other: Uint8Array) =>
  one.length === other.length && one.every((byte, at) => byte === other[at]);

describe('utf8Text', () => {
  it('reads UTF-8 as it is, its byte-order mark kept', () => {
    expect(utf8Text(Uint8Array.from([0xef, 0xbb, 0xbf, 0x61]))).toEqual({
      text: '﻿a',
      utf8: true,
    });
  });

  it('says when a byte is not UTF-8, which reads as U+FFFD', () => {
    expect(utf8Text(Uint8Array.from([0x61, NOT_A_UTF8_BYTE]))).toEqual({
      text: 'a�',
      utf8: false,
    });
  });
});

describe('a .scrivx holding bytes that are not UTF-8', () => {
  it('opens, noting them, and a save refuses with nothing written', async () => {
    const files = await badCopy(SCRIVX);
    const before = await files.promises.readFile(SCRIVX);
    const project = await openInMemory(dir, files);
    expect([...project.unsupported.scrivx.unknown]).toEqual([NOT_UTF8]);
    project.binder[0]!.title = 'Renamed';
    await expect(saveProject(project)).rejects.toThrow(new NotUtf8Error('the project file'));
    expect(sameBytes(await files.promises.readFile(SCRIVX), before)).toBe(true);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('is not refused by a save that changes nothing, which writes nothing', async () => {
    const files = await badCopy(SCRIVX);
    const result = await saveProject(await openInMemory(dir, files));
    expect([...result.written, ...result.removed]).toEqual([]);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('as UTF-8, saves as before', async () => {
    const files = held();
    const project = await openInMemory(dir, files);
    expect(project.unsupported.scrivx.unknown.size).toBe(0);
    project.binder[0]!.title = 'Renamed';
    expect((await saveProject(project)).written).toContain(SCRIVX);
  });
});

describe('a search index holding bytes that are not UTF-8', () => {
  it('does not read, saying why', async () => {
    const reading = readSearchIndex(await (await badCopy(INDEX)).promises.readFile(INDEX));
    expect(reading).toEqual({
      unread: new UnsupportedError(`Files/search.indexes with ${NOT_UTF8}`, NO_WAY_PAST),
    });
  });

  it('is left as it is by a save, which writes the rest', async () => {
    const files = await badCopy(INDEX);
    const before = await files.promises.readFile(INDEX);
    const project = await openInMemory(dir, files);
    const documents = new Map([[CHAPTER, { synopsis: 'Now with a synopsis' }]]);
    const { written, records } = await saveProject(project, { documents });
    expect(written).toContain(SCRIVX);
    expect(written).not.toContain(INDEX);
    expect(records.index.size).toBe(0);
    expect(sameBytes(await files.promises.readFile(INDEX), before)).toBe(true);
    const laid = layRecords('Files/search.indexes', before, {
      checksums: new Map(),
      index: new Map([[CHAPTER, { id: CHAPTER, title: 'Chapter One' }]]),
    });
    expect(laid).toEqual({
      unread: new UnsupportedError(`Files/search.indexes with ${NOT_UTF8}`, NO_WAY_PAST),
    });
  });

  it('is not written by writeProjectFiles, which refuses a change to it', async () => {
    const files = await badCopy(INDEX);
    const before = await files.promises.readFile(INDEX);
    expect(await writeProjectFiles(dir, await readProjectFiles(dir, files), files)).toEqual([]);
    const read = await readProjectFiles(dir, files);
    read.searchIndex!.documents[0]!.title = 'Changed';
    await expect(writeProjectFiles(dir, read, files)).rejects.toThrow(
      new NotUtf8Error('Files/search.indexes'),
    );
    expect(sameBytes(await files.promises.readFile(INDEX), before)).toBe(true);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('as UTF-8, is written by writeProjectFiles as before', async () => {
    const files = held();
    const read = await readProjectFiles(dir, files);
    read.searchIndex!.documents[0]!.title = 'Changed';
    expect(await writeProjectFiles(dir, read, files)).toEqual([INDEX]);
  });
});

describe('the other files holding bytes that are not UTF-8', () => {
  it('note them on reading the styles and a compile format, which a compile then stops on', async () => {
    const files = held();
    const styles = path.join(dir, 'Files/styles.xml');
    const format = path.join(dir, 'Settings/Compile Formats/Fixture-MultiMarkdown.scrformat');
    await files.writeAll([
      [styles, withBadByte(await files.promises.readFile(styles), 'Name="Title')],
    ]);
    await files.writeAll([
      [format, withBadByte(await files.promises.readFile(format), 'Name="Fixture')],
    ]);
    const project = await openInMemory(dir, files);
    expect([...project.unsupported.styles.unknown]).toEqual([NOT_UTF8]);
    const found = await readFormatFile(format, files.promises);
    expect([...found.unsupported.unknown]).toEqual([NOT_UTF8]);
    expect(() => writeFormat(found)).toThrow(UnsupportedError);
    await expect(() => findFormat(project, format)).rejects.toThrow(UnsupportedError);
    await expect(saveProject(project)).rejects.toThrow(new NotUtf8Error('the styles file'));
  });

  it('note them in a comments file, which then is not written', async () => {
    const comments = path.join(dir, 'Files/Data', CHAPTER, 'content.comments');
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<Comments Version="2.0"> </Comments>';
    const files = held();
    await files.writeAll([[comments, withBadByte(textBytes(xml), '"2.0">')]]);
    const text = await projectDocuments(dir, files).promises.text(CHAPTER);
    expect([...text.unsupported.unknown]).toContain(NOT_UTF8);
    expect(() => writeComments(text)).toThrow(new NotUtf8Error('the comments file'));
  });

  it('refuse writing a property list or JSON file that changed', async () => {
    const plist = path.join(dir, 'Settings/ui.plist');
    const json = path.join(dir, 'Settings/mobile.settings');
    const files = held();
    const source =
      '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><string>a</string></plist>';
    await files.writeAll([[plist, withBadByte(textBytes(source), '<string>')]]);
    await files.writeAll([[json, withBadByte(textBytes('{"a":"b"}'), '"b')]]);
    files.takeChanges();
    const read = await readProjectFiles(dir, files);
    expect(await writeProjectFiles(dir, read, files)).toEqual([]);
    read.uiPlist = { kind: 'string', value: 'changed' };
    await expect(writeProjectFiles(dir, read, files)).rejects.toThrow(
      new NotUtf8Error('Settings/ui.plist'),
    );
    const again = await readProjectFiles(dir, files);
    again.mobileSettings = { a: 'changed' };
    await expect(writeProjectFiles(dir, again, files)).rejects.toThrow(
      new NotUtf8Error('Settings/mobile.settings'),
    );
    expect(files.takeChanges().written.size).toBe(0);
  });
});

describe('addSnapshot', () => {
  const folder = '/p.scriv/Snapshots/A.snapshots';
  const index = path.join(folder, 'index.xml');
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<Snapshots Version="1.0">' +
    '<Snapshot><Title>Old</Title><Date>2024-01-01 10:00:00 +0000</Date></Snapshot></Snapshots>';
  const added = { title: 'New', date: '2024-02-01 10:00:00 +0000' };

  it('refuses an index holding bytes that are not UTF-8, writing nothing', async () => {
    const files = memoryFiles([[index, withBadByte(textBytes(xml), '<Title>')]]);
    await expect(addSnapshot('/p.scriv', 'A', added, '{\\rtf1}', files.promises)).rejects.toThrow(
      new NotUtf8Error(index),
    );
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('adds to an index in UTF-8 as before', async () => {
    const files = memoryFiles([[index, textBytes(xml)]]);
    await addSnapshot('/p.scriv', 'A', added, '{\\rtf1}', files.promises);
    expect(new TextDecoder().decode(await files.promises.readFile(index))).toContain(
      '<Title>New</Title>',
    );
  });
});

describe('a plain-text file holding bytes that are not UTF-8', () => {
  /** Each plain-text file writeProjectFiles writes back: its text, and a change to it. */
  const plain: [string, string, string, (read: ProjectFiles) => void][] = [
    ['Files/version.txt', '23', '2', (read) => (read.version = 24)],
    ['Settings/recents.txt', 'A\nB', 'A', (read) => (read.recents = ['C'])],
    ['Settings/ui.ini', '[Window]\nsize=1\n', 'size=', (read) => (read.uiIni = [])],
    ['QuickLook/Preview.html', '<html>a</html>', '<html>', (read) => (read.preview = 'b')],
  ];

  it.each(plain)(
    'is not written over by writeProjectFiles: %s',
    async (file, text, after, change) => {
      const full = path.join(dir, file);
      const files = held();
      await files.writeAll([[full, withBadByte(textBytes(text), after)]]);
      files.takeChanges();
      const before = await files.promises.readFile(full);
      expect(await writeProjectFiles(dir, await readProjectFiles(dir, files), files)).toEqual([]);
      const read = await readProjectFiles(dir, files);
      change(read);
      await expect(writeProjectFiles(dir, read, files)).rejects.toThrow(new NotUtf8Error(file));
      expect(sameBytes(await files.promises.readFile(full), before)).toBe(true);
      expect(files.takeChanges().written.size).toBe(0);
    },
  );

  it.each(plain)(
    'as UTF-8, is written by writeProjectFiles as before: %s',
    async (file, text, _, change) => {
      const files = held();
      await files.writeAll([[path.join(dir, file), textBytes(text)]]);
      const read = await readProjectFiles(dir, files);
      expect(read.unsupported.has(file)).toBe(false);
      change(read);
      expect(await writeProjectFiles(dir, read, files)).toEqual([path.join(dir, file)]);
    },
  );
});

describe('a synopsis holding bytes that are not UTF-8', async () => {
  const synopsis = path.join(dir, 'Files/Data', CHAPTER, 'synopsis.txt');

  /** A copy of the fixture whose chapter has a synopsis holding a byte that is not UTF-8. */
  async function badSynopsis() {
    const files = held();
    await files.writeAll([[synopsis, withBadByte(textBytes('A synopsis'), 'A ')]]);
    files.takeChanges();
    return files;
  }

  const save = async (files: MemoryFiles, text: string) =>
    await saveProject(await openInMemory(dir, files), {
      documents: new Map([[CHAPTER, { synopsis: text }]]),
    });

  it('refuses the whole save when edited, writing nothing', async () => {
    const files = await badSynopsis();
    const before = await files.promises.readFile(synopsis);
    await expect(save(files, 'Edited')).rejects.toThrow(new NotUtf8Error(synopsis));
    expect(sameBytes(await files.promises.readFile(synopsis), before)).toBe(true);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('is not written when it did not change', async () => {
    const files = await badSynopsis();
    const read = await projectDocuments(dir, files).promises.synopsis(CHAPTER);
    expect((await save(files, read)).written).not.toContain(synopsis);
  });

  it('refuses the whole save when emptied, removing nothing', async () => {
    const files = await badSynopsis();
    const before = await files.promises.readFile(synopsis);
    await expect(save(files, '')).rejects.toThrow(new NotUtf8Error(synopsis));
    expect(sameBytes(await files.promises.readFile(synopsis), before)).toBe(true);
    const changes = files.takeChanges();
    expect(changes.written.size).toBe(0);
    expect(changes.removed.size).toBe(0);
  });

  it('as UTF-8, is removed by an empty synopsis', async () => {
    const files = held();
    await files.writeAll([[synopsis, textBytes('A synopsis')]]);
    expect((await save(files, '')).removed).toEqual([synopsis]);
  });

  it('as UTF-8, is written when edited', async () => {
    const files = held();
    await files.writeAll([[synopsis, textBytes('A synopsis')]]);
    expect((await save(files, 'Edited')).written).toContain(synopsis);
    expect(new TextDecoder().decode(await files.promises.readFile(synopsis))).toBe('Edited');
  });
});

describe('style IDs holding bytes that are not UTF-8', () => {
  const STYLED = '48447BAA-FC9B-46E9-AED9-A5930020DA70';
  const styles = path.join(dir, 'Files/Data', STYLED, 'content.styles');

  it('refuse a save that would write them over, writing nothing, and stay when unchanged', async () => {
    const files = held();
    await files.writeAll([[styles, withBadByte(await files.promises.readFile(styles), '4F9F')]]);
    files.takeChanges();
    const content = await projectDocuments(dir, files).promises.text(STYLED);
    const save = async (changed: typeof content) =>
      await saveProject(await openInMemory(dir, files), {
        documents: new Map([[STYLED, { content: changed }]]),
      });
    expect((await save(content)).written).not.toContain(styles);
    files.takeChanges();
    const restyled = { ...content, styleIds: [...content.styleIds, 'New'] };
    await expect(save(restyled)).rejects.toThrow(new NotUtf8Error(styles));
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('in UTF-8 that is not ASCII, read and saved unchanged, are not written', async () => {
    const files = held();
    const written = new TextDecoder()
      .decode(await files.promises.readFile(styles))
      .replace('4F9F', 'Stíl-4F9F');
    await files.writeAll([[styles, textBytes(written)]]);
    files.takeChanges();
    const content = await projectDocuments(dir, files).promises.text(STYLED);
    expect(content.styleIds.join(',')).toContain('Stíl-4F9F');
    const project = await openInMemory(dir, files);
    expect(
      (await saveProject(project, { documents: new Map([[STYLED, { content }]]) })).written,
    ).not.toContain(styles);
    expect(new TextDecoder().decode(await files.promises.readFile(styles))).toBe(written);
  });
});
