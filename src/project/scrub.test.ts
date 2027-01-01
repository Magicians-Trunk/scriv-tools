import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { writtenOn } from '../../test/written-on.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';
import { filesUnderAsync, latin1Text, readTextAsync, textBytes } from './files.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { heldCalls } from '../../test/held-calls.ts';
import { isThere } from './file-reads.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';
import type { Scrivx } from './scrivx.ts';
import { scrubProject } from './scrub.ts';
import type { ScrubOptions } from './scrub.ts';
import { swapScrivxWords } from './scrub-scrivx.ts';
import { swapRtfWords, swapWords } from './scrub-words.ts';
import { emptyMetadata } from '../binder/binder-item.ts';

const BASIC = heldFixture('basic.scriv');
const SNAPSHOTS = 'Snapshots/A.snapshots';

/** A snapshot's text as Scrivener writes it, with Ada's name whole and cut by a style's markers. */
const SNAPSHOT_RTF = (name: string, cut: readonly [string, string]) =>
  String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2822
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\pard\tx560\tx1120\pardirnatural\partightenfactor0

\f0\fs24 \cf0 ${name} wrote this, caf\'e9.\
${cut[0]}<$Scr_Cs::1>${cut[1]}<!$Scr_Cs::1> wrote {\b this}\
}`;
const SNAPSHOT_INDEX = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Snapshots Version="1.0">
    <Snapshot>
        <Title>${title} wrote this</Title>
        <Date>2026-10-24 22:41:10 -0400</Date>
        <StyleIDs>34E393A7-97E2-44CD-8169-D2F540735C11</StyleIDs>
    </Snapshot>
</Snapshots>
`;

/** A synopsis with a byte-order mark and a byte that is not UTF-8, naming Ada as given. */
const synopsis = (name: string) =>
  Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(`${name} wrote this, café`),
    Buffer.from([0xff]),
    Buffer.from(name),
  ]);

/** What a scrubbed copy leaves out of the source below. */
const LEFT_OUT = [
  'Settings/ui.plist',
  'Settings/ui-common.xml',
  'Settings/recents.txt',
  'QuickLook/Preview.html',
  'Files/user.lock',
  'Files/binder.autosave',
  'Files/binder.backup',
  'Files/search.indexes',
  'Files/writing.history',
  'Files/Data/A/content.rtf.bak',
  'Files/Data/A/content.rtf.bak3',
  'basic.bak.zip',
  'basic.bak2.zip',
  `${SNAPSHOTS}/snapshot.indexes`,
];

/** The made-up folder each test's source project and its copies are in. */
const WORK = path.join(path.sep, 'memory', 'scrub');
const source = path.join(WORK, 'basic.scriv');
const copy = path.join(WORK, 'fixture.scriv');

/** The test's files in memory, the source project among them. */
let disk: MemoryFiles;

/** Writes a file in {@link disk}: text as UTF-8, or bytes as they are. */
const write = (file: string, content: string | Uint8Array) =>
  disk.writeAll([[file, typeof content === 'string' ? textBytes(content) : content]]);

/** A file's bytes in {@link disk}, read as Latin-1. */
const latin1 = async (file: string) => latin1Text(await disk.promises.readFile(file));

/** Every file under a folder and its bytes, by its path from the folder. */
const held = async (folder: string) => new Map(await filesUnderAsync(disk.promises, folder));

/**
 * Scrubs a copy on a file system in memory, which holds {@link disk}'s files unless given, then
 * takes the copy into {@link disk}.
 */
async function scrub(
  from: string,
  to: string,
  options: Omit<ScrubOptions, 'fileSystem'> = {},
  fileSystem?: FileCalls,
): Promise<string> {
  const calls = fileSystem ?? (await heldCalls(disk.all()));
  const dir = await scrubProject(from, to, { ...options, fileSystem: calls });
  for (const [file, bytes] of await filesUnderAsync(calls, dir)) {
    await disk.writeAll([[path.join(dir, file), bytes]]);
  }
  return dir;
}

/** The project file in a folder, as the model reads it. */
const scrivx = async (file: string) =>
  scrivxFile.read(await readXmlAsync(file, scrivxFile.name, disk.promises), newUnread());

beforeEach(async () => {
  disk = memoryFiles();
  await BASIC.putIn(disk, source);
  const project = path.join(source, 'basic.scrivx');
  await write(
    project,
    writtenOn({ ...(await scrivx(project)), author: 'Ada Lovelace' }, 'Ada-Mac'),
  );
  const put = (file: string, text: string) => write(path.join(source, file), text);
  for (const file of LEFT_OUT) {
    if (!(await isThere(disk.promises, path.join(source, file)))) {
      await put(file, file);
    }
  }
  await put(`${SNAPSHOTS}/index.xml`, '<SnapshotIndexes/>');
  await put(`${SNAPSHOTS}/2026-10-24-22-41-10-0400.rtf`, '{\\rtf1 before}');
});

describe('scrubProject', () => {
  it("writes a copy whose project file says Mac and no author, named for the copy's folder", async () => {
    expect(await scrub(source, copy)).toBe(copy);
    const written = await scrivx(path.join(copy, 'fixture.scrivx'));
    expect([written.device, written.author]).toEqual(['Mac', '']);
    const was = await scrivx(path.join(source, 'basic.scrivx'));
    expect([was.device, was.author]).toEqual(['Ada-Mac', 'Ada Lovelace']);
    expect(written).toEqual({ ...was, device: 'Mac', author: '' });
    expect(await isThere(disk.promises, path.join(copy, 'basic.scrivx'))).toBe(false);
  });

  it('leaves out what is kept for one person or sitting, and copies the rest byte for byte', async () => {
    await scrub(path.join(source, 'basic.scrivx'), copy);
    const copied = await held(copy);
    copied.delete('fixture.scrivx');
    const kept = await held(source);
    kept.delete('basic.scrivx');
    for (const file of LEFT_OUT) {
      kept.delete(file);
    }
    expect([...copied.keys()].toSorted()).toEqual([...kept.keys()].toSorted());
    expect(copied).toEqual(kept);
    expect(copied.has(`${SNAPSHOTS}/2026-10-24-22-41-10-0400.rtf`)).toBe(true);
    expect(copied.has('Files/styles.xml')).toBe(true);
  });

  it('leaves the source as it was', async () => {
    const before = await held(source);
    await scrub(source, copy);
    expect(await held(source)).toEqual(before);
  });

  it('leaves out every .DS_Store, and swaps no words in one, with a word map or without', async () => {
    const stores = ['.DS_Store', 'Files/.DS_Store', `${SNAPSHOTS}/.DS_Store`];
    for (const file of stores) {
      await write(path.join(source, file), 'Ada');
    }
    await write(path.join(source, SNAPSHOTS, 'index.xml'), SNAPSHOT_INDEX('Ada'));
    const words = { ada: 'lor' };
    await scrub(source, copy);
    const other = path.join(path.dirname(copy), 'other.scriv');
    // The snapshot folder's .DS_Store is not refused as a file whose words cannot be swapped.
    await expect(scrub(source, other, { words })).rejects.toThrow('The word map does not hold');
    for (const file of stores) {
      expect(await isThere(disk.promises, path.join(copy, file))).toBe(false);
    }
  });

  it('refuses a destination that is there, or is not a .scriv folder', async () => {
    const calls = await heldCalls(disk.all());
    await calls.mkdir(copy);
    await expect(scrub(source, copy, {}, calls)).rejects.toThrow(`${copy} is already there.`);
    expect(await calls.readdir(copy)).toEqual([]);
    const elsewhere = path.join(path.dirname(copy), 'fixture');
    await expect(scrub(source, elsewhere, {}, calls)).rejects.toThrow(
      `${elsewhere} is not a .scriv folder.`,
    );
    expect(await isThere(calls, elsewhere)).toBe(false);
  });
});

/** A list entry named for Ada. */
const named = <T extends { name: string }>(entry: T): T => ({
  ...entry,
  name: 'Ada',
});
/** The names of a list's entries. */
const names = (entries: { name: string }[]) => entries.map(({ name }) => name);
/** The titles of a project file's top binder items. */
const tops = async (file: string) => (await scrivx(file)).binder.map(({ title }) => title);

/** A project file's collections, section types, and label and status lists. */
const lists = ({ collections, sectionTypes, labelSettings, statusSettings }: Scrivx) => ({
  collections,
  sectionTypes,
  labelSettings,
  statusSettings,
});

/** Each text of the metadata of a project's compile, in order. */
function metadataTexts({ compileSettings }: Pick<Project, 'compileSettings'>): string[] {
  const { projectTitle, abbreviatedTitle, authors, surname, forename, fountainTitlePage, mmd } =
    compileSettings!.projectSettings.metadata!;
  return [
    projectTitle,
    abbreviatedTitle,
    ...(authors ?? []).map(({ name }) => name),
    surname ?? '',
    forename ?? '',
    ...[...fountainTitlePage, ...mmd].map(({ value }) => value),
  ];
}

describe('scrubProject with a word map', () => {
  const ITEM = 'Files/Data/48447BAA-FC9B-46E9-AED9-A5930020DA70';
  const NOTES = String.raw`{\rtf1\ansi\f0 Ada {\b wrote} this}`;
  const SNAPSHOT = `${SNAPSHOTS}/2026-10-24-22-41-10-0400.rtf`;
  const INDEX = `${SNAPSHOTS}/index.xml`;
  let words: Record<string, string>;

  beforeEach(async () => {
    await write(path.join(source, ITEM, 'notes.rtf'), NOTES);
    await write(path.join(source, ITEM, 'synopsis.txt'), 'Ada wrote this, café.');
    await write(path.join(source, SNAPSHOT), SNAPSHOT_RTF('Ada', ['Ad', 'a']));
    await write(path.join(source, INDEX), SNAPSHOT_INDEX('Ada'));
    // Every word the documents hold, each as itself, but for Ada's name.
    const found = new Set<string>();
    for (const [file, bytes] of await held(source)) {
      if (file.endsWith('content.rtf')) {
        swapRtfWords(Buffer.from(bytes).toString('latin1'), {}, found);
      }
    }
    swapWords('wrote this caf', {}, found);
    const opened = await openInMemory(source, disk);
    swapScrivxWords(opened, {}, found);
    swapWords(metadataTexts(opened).join('\n'), {}, found);
    words = {
      ...Object.fromEntries([...found].map((word) => [word, word])),
      ada: 'lor',
    };
  });

  it("swaps the words of each document's text, notes and synopsis, and copies the rest", async () => {
    await scrub(source, copy, { words });
    const copied = await held(copy);
    const text = (file: string) => Buffer.from(copied.get(`${ITEM}/${file}`)!).toString();
    expect(text('notes.rtf')).toBe(String.raw`{\rtf1\ansi\f0 Lor {\b wrote} this}`);
    expect(text('synopsis.txt')).toBe('Lor wrote this, café.');
    // The documents' text holds no word the map changes, so it is copied byte for byte.
    const kept = await held(source);
    const swappedFiles = [`${ITEM}/notes.rtf`, `${ITEM}/synopsis.txt`, SNAPSHOT, INDEX];
    for (const file of ['basic.scrivx', ...LEFT_OUT, ...swappedFiles]) {
      kept.delete(file);
      copied.delete(file);
    }
    copied.delete('fixture.scrivx');
    expect(copied).toEqual(kept);
  });

  it("swaps the words of a snapshot's text and title, every byte around them as written", async () => {
    await scrub(source, copy, { words });
    const text = (file: string) => latin1(path.join(copy, file));
    expect(await text(SNAPSHOT)).toBe(SNAPSHOT_RTF('Lor', ['Lo', 'r']));
    expect(await text(INDEX)).toBe(SNAPSHOT_INDEX('Lor'));
    for (const file of [SNAPSHOT, INDEX]) {
      expect(await text(file)).not.toMatch(/ada/i);
    }
  });

  it('refuses any other file of a snapshot folder, which it copies as is without a map', async () => {
    await write(path.join(source, SNAPSHOTS, 'titles.txt'), 'Ada');
    await expect(scrub(source, copy, { words })).rejects.toThrow(
      `${SNAPSHOTS}/titles.txt is not a snapshot's text or index, so scrub cannot swap its words.`,
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
    await scrub(source, copy);
    expect(await readTextAsync(disk.promises, path.join(copy, SNAPSHOTS, 'titles.txt'))).toBe(
      'Ada',
    );
  });

  it('refuses a map without every word, and writes nothing', async () => {
    const { this: _, ...without } = words;
    await expect(scrub(source, copy, { words: without })).rejects.toThrow(
      'The word map does not hold: this.',
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
  });

  it('keeps a synopsis byte-order mark and bytes that are not UTF-8 as written', async () => {
    await write(path.join(source, ITEM, 'synopsis.txt'), synopsis('Ada'));
    await scrub(source, copy, { words });
    expect(
      Buffer.from(await disk.promises.readFile(path.join(copy, ITEM, 'synopsis.txt'))),
    ).toEqual(synopsis('Lor'));
  });

  it("swaps the words of the project file's titles, keywords and custom metadata", async () => {
    const project = await openInMemory(source, disk);
    const [draft] = project.binder;
    const COLOR = [1, 0, 0];
    const metadata = {
      ...emptyMetadata(),
      ...draft!.metadata,
      custom: { said: 'Ada wrote this', done: 'Yes' },
    };
    const saved = writeScrivx({
      ...project,
      binder: [{ ...draft!, title: 'Ada', metadata }, ...project.binder.slice(1)],
      keywords: [{ id: '1', title: 'Ada', color: COLOR, children: [] }],
      customFields: [
        { id: 'said', type: 'Text', title: 'Ada' },
        { id: 'done', type: 'Checkbox', title: 'Ada' },
      ],
    });
    await write(path.join(source, 'basic.scrivx'), saved);
    await scrub(source, copy, { words: { ...words, yes: 'lol' } });
    const written = await scrivx(path.join(copy, 'fixture.scrivx'));
    expect(written.binder[0]!.title).toBe('Lor');
    expect(written.binder[0]!.metadata!.custom).toEqual({
      said: 'Lor wrote this',
      done: 'Yes',
    });
    expect(written.keywords!.map(({ title }) => title)).toEqual(['Lor']);
    expect(written.customFields.map(({ title }) => title)).toEqual(['Lor', 'Lor']);
    expect(written.binder.slice(1)).toEqual(
      (await scrivx(path.join(source, 'basic.scrivx'))).binder.slice(1),
    );
  });

  it("swaps the words of the compile's metadata, and keeps its placeholders and languages", async () => {
    const project = await openInMemory(source, disk);
    const { metadata } = project.compileSettings!.projectSettings;
    Object.assign(metadata!, {
      projectTitle: 'Ada wrote',
      abbreviatedTitle: 'ADA',
      authors: [{ role: 'aut', name: 'Ada' }],
      surname: 'Ada',
      forename: 'ada',
      fountainTitlePage: [{ key: 'Title', value: 'Ada <$projecttitle>' }],
      mmd: [{ key: 'Ada', value: 'This Ada' }],
    });
    await saveProject(project, {});
    await scrub(source, copy, { words });
    const written = await openInMemory(copy, disk);
    expect(metadataTexts(written)).toEqual([
      'Lor wrote',
      'LOR',
      'Lor',
      'Lor',
      'lor',
      'Lor <$projecttitle>',
      'This Lor',
    ]);
    const before = project.compileSettings!;
    const after = written.compileSettings!;
    after.projectSettings.metadata = before.projectSettings.metadata!;
    expect(after).toEqual(before);
  });

  it("refuses a map without a word of the compile's metadata, and writes nothing", async () => {
    const project = await openInMemory(source, disk);
    project.compileSettings!.projectSettings.metadata!.abbreviatedTitle = 'Unlisted';
    await saveProject(project, {});
    await expect(scrub(source, copy, { words })).rejects.toThrow(
      'The word map does not hold: unlisted.',
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
  });

  it('swaps the words of a project that has no compile settings, or none with metadata', async () => {
    const settings = path.join(source, 'Settings/compile.xml');
    const project = await openInMemory(source, disk);
    delete project.compileSettings!.projectSettings.metadata;
    await saveProject(project, {});
    const bytes = await latin1(settings);
    await scrub(source, copy, { words });
    expect(await latin1(path.join(copy, 'Settings/compile.xml'))).toBe(bytes);
    await disk.writeAll([[settings, undefined]]);
    const other = path.join(WORK, 'other.scriv');
    await scrub(source, other, { words });
    expect(await isThere(disk.promises, path.join(other, 'Settings/compile.xml'))).toBe(false);
  });

  it("swaps the words of the project file's collections, section types, labels, statuses and bookmarks", async () => {
    const project = await openInMemory(source, disk);
    const [draft] = project.binder;
    const { labelSettings, statusSettings, sectionTypes } = project;
    const bookmarks = [{ binderId: draft!.id, title: 'Ada' }];
    const saved = writeScrivx({
      ...project,
      binder: [{ ...draft!, bookmarks }, ...project.binder.slice(1)],
      collections: project.collections.map((one) => ({ ...one, title: 'Ada' })),
      sectionTypes: {
        ...sectionTypes,
        definitions: sectionTypes.definitions.map(named),
      },
      labelSettings: {
        ...labelSettings,
        title: 'Ada',
        labels: labelSettings.labels.map(named),
      },
      statusSettings: {
        ...statusSettings,
        title: 'Ada',
        statuses: statusSettings.statuses.map(named),
      },
      projectBookmarks: bookmarks,
    });
    await write(path.join(source, 'basic.scrivx'), saved);
    await scrub(source, copy, { words });
    const written = await scrivx(path.join(copy, 'fixture.scrivx'));
    expect(written.collections.map(({ title }) => title)).toEqual(
      project.collections.map(() => 'Lor'),
    );
    expect(names(written.sectionTypes.definitions)).toEqual(
      sectionTypes.definitions.map(() => 'Lor'),
    );
    expect([written.labelSettings.title, ...names(written.labelSettings.labels)]).toEqual([
      'Lor',
      ...labelSettings.labels.map(() => 'Lor'),
    ]);
    expect([written.statusSettings.title, ...names(written.statusSettings.statuses)]).toEqual([
      'Lor',
      ...statusSettings.statuses.map(() => 'Lor'),
    ]);
    expect(written.binder[0]!.bookmarks).toEqual([{ binderId: draft!.id, title: 'Lor' }]);
    expect(written.projectBookmarks).toEqual([{ binderId: draft!.id, title: 'Lor' }]);
  });

  it("keeps Scrivener's own names of the project file's lists that the map does not list", async () => {
    expect(['label', 'status', 'red', 'search', 'heading'].filter((word) => word in words)).toEqual(
      [],
    );
    await scrub(source, copy, { words });
    expect(lists(await scrivx(path.join(copy, 'fixture.scrivx')))).toEqual(
      lists(await openInMemory(source, disk)),
    );
  });

  it("swaps the words the map lists of Scrivener's own names, keeping the rest", async () => {
    await scrub(source, copy, {
      words: { ...words, label: 'lorem', red: 'lor', search: 'ipsumd' },
    });
    const written = await scrivx(path.join(copy, 'fixture.scrivx'));
    expect(written.labelSettings.title).toBe('Lorem');
    expect(names(written.labelSettings.labels).slice(0, 3)).toEqual(['No Lorem', 'Lor', 'Orange']);
    expect(written.collections.map(({ title }) => title)).toEqual(['Binder', 'Ipsumd Results']);
  });

  it("refuses a map without a word of the project file's own list names, and writes nothing", async () => {
    const project = await openInMemory(source, disk);
    const { labelSettings } = project;
    const saved = writeScrivx({
      ...project,
      labelSettings: { ...labelSettings, title: 'Ada Kinds' },
    });
    await write(path.join(source, 'basic.scrivx'), saved);
    await expect(scrub(source, copy, { words })).rejects.toThrow(
      'The word map does not hold: kinds.',
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
  });

  it("swaps a saved search's text and the auto-complete words, every other setting as it was", async () => {
    const project = await openInMemory(source, disk);
    const search = {
      operator: 'Any',
      type: 'Title',
      scope: 'Draft',
      caseSensitive: true,
      ignoreDiacritics: false,
      search: '"Ada wrote"',
    };
    const saved = writeScrivx({
      ...project,
      collections: [
        ...project.collections,
        {
          type: 'SavedSearch',
          id: 'S',
          color: [1, 0, 0],
          title: 'Ada',
          searchSettings: search,
        },
      ],
      autoComplete: [{ scope: 'Everywhere', word: 'Ada' }],
    });
    await write(path.join(source, 'basic.scrivx'), saved);
    await scrub(source, copy, { words });
    const written = await scrivx(path.join(copy, 'fixture.scrivx'));
    expect(written.collections.at(-1)).toEqual({
      type: 'SavedSearch',
      id: 'S',
      color: [1, 0, 0],
      title: 'Lor',
      searchSettings: { ...search, search: '"Lor wrote"' },
    });
    expect(written.autoComplete).toEqual([{ scope: 'Everywhere', word: 'Lor' }]);
  });

  it("keeps the top Draft, Research and Trash folders' titles unless the map lists them", async () => {
    expect(['draft', 'research', 'trash'].filter((word) => word in words)).toEqual([]);
    await scrub(source, copy, { words });
    expect(await tops(path.join(copy, 'fixture.scrivx'))).toEqual(['Draft', 'Research', 'Trash']);
    const other = path.join(path.dirname(copy), 'other.scriv');
    await scrub(source, other, { words: { ...words, draft: 'lorem' } });
    expect(await tops(path.join(other, 'other.scrivx'))).toEqual(['Lorem', 'Research', 'Trash']);
  });

  it("refuses a map without a word of the project file's titles, and writes nothing", async () => {
    const project = await openInMemory(source, disk);
    const [draft, ...rest] = project.binder;
    const titled = { ...draft!.children[0]!, title: 'Draft' };
    const binder = [{ ...draft!, children: [titled, ...draft!.children.slice(1)] }, ...rest];
    await write(path.join(source, 'basic.scrivx'), writeScrivx({ ...project, binder }));
    await expect(scrub(source, copy, { words })).rejects.toThrow(
      'The word map does not hold: draft.',
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
  });

  it("refuses a saved search's text the map lacks a word of, naming the search", async () => {
    const project = await openInMemory(source, disk);
    const searchSettings = {
      operator: 'Any',
      type: 'All',
      caseSensitive: false,
      ignoreDiacritics: true,
      search: '"First Draft" Ada',
    };
    const search = { type: 'SavedSearch', id: 'S', color: [1, 0, 0], title: 'Ada', searchSettings };
    const collections = [...project.collections, search];
    await write(path.join(source, 'basic.scrivx'), writeScrivx({ ...project, collections }));
    await expect(scrub(source, copy, { words: { ...words, first: 'lorem' } })).rejects.toThrow(
      /^The word map does not hold: draft\. The saved search "Ada" searches for draft\.$/,
    );
    expect(await isThere(disk.promises, copy)).toBe(false);
  });
});
