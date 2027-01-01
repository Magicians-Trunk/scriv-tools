import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { readTextAsync, textBytes } from './files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { IndexedTexts } from './indexed-text.ts';
import { memoryFiles } from './memory-files.ts';
import type { Paragraph } from '../edit/edit-markers.ts';
import { readPlist, writePlist } from '../xml/plist.ts';
import {
  readBinderBackup,
  readProjectFiles,
  writeBinderBackup,
  writeProjectFiles,
} from './project-files.ts';
import { writeScrivx } from './scrivx.ts';
import { openInMemory } from './project.ts';
import { checksumKey, checksumOf, layChecksums, readChecksums } from './search-index.ts';
import { readIni, writeIni, writeJson } from '../xml/settings-forms.ts';
import {
  addSnapshot,
  readSnapshots,
  snapshotFile,
  snapshotText,
  takeSnapshot,
} from './snapshots.ts';
import { dateStamp } from '../xml/dates.ts';
import { uiStateFile } from './ui-state.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { parseXml } from '../xml/xml.ts';
import { FIXTURE_FOLDER } from '../../test/fixture-folder.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { isThere } from './file-reads.ts';

const put = (store: MemoryFiles, dir: string, file: string, text: string) =>
  store.writeAll([[path.join(dir, file), textBytes(text)]]);

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';

const SIDE_FILES: Record<string, string> = {
  'Files/version.txt': '23',
  'Settings/recents.txt': 'A\nB',
  'Files/Data/docs.checksum': 'a/content.rtf=abc\nb/synopsis.txt=def',
  'Settings/ui.ini': '[General]\nshow=true\nstate=@ByteArray(\\x1=)\n\n[Layout]\nsize=2\n',
  'Settings/mobile.settings': '{\n  "On" : true,\n  "List" : [\n    "a"\n  ],\n  "Scale" : 1.2\n}',
  'Settings/mobile-outline.states':
    '{\n  "$ROOT" : [\n\n  ],\n  "Empty" : {\n\n  },\n  "None" : null\n}',
  'Files/search.indexes': `${XML}<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A">
            <Title>A</Title>
            <Synopsis>short</Synopsis>
            <Text>words</Text>
            <Notes>noted</Notes>
            <Comments>said</Comments>
        </Document>
    </Documents>
</SearchIndexes>`,
  'Settings/projectpreferences.xml': `${XML}<ProjectPreferences Version="1.0">
    <UseProjectPreferences>No</UseProjectPreferences>
    <UseCustomFootnotesFont>No</UseCustomFootnotesFont>
    <FootnotesFont Size="10.0">Courier</FootnotesFont>
    <FootnoteMarker UseMarker="No">*</FootnoteMarker>
</ProjectPreferences>`,
  'Settings/favorites.xml': `${XML}<Favorites Version="1.0">
    <MoveTo>
        <Recent>
            <UUID Date="2025-08-26 18:27:24 +0200">A</UUID>
        </Recent>
        <Popular>
            <UUID Used="4" Date="2025-08-26 18:27:24 +0200">A</UUID>
        </Popular>
    </MoveTo>
</Favorites>`,
  'Settings/templateinfo.xml': `${XML}<TemplateSettings Version="1.0">
    <Title>Blank</Title>
    <Category>Blank</Category>
    <CustomImageData Type="Base64">TU0=</CustomImageData>
</TemplateSettings>`,
  'Settings/User/folder-sync.settings': `${XML}<FolderSyncSettings Version="1.0">
    <takesSnapshots Type="Bool">Yes</takesSnapshots>
    <folderPath Type="String"/>
</FolderSyncSettings>`,
  'Settings/ui-common.xml': `${XML}<UIStates>
    <Split>None</Split>
    <BinderAffects>Current</BinderAffects>
</UIStates>`,
  'Files/writing.history': `${XML}<WritingHistory>
    <Day dwc="0" dcc="0" dtwc="298" owc="110" occ="570" dtcc="1771">2026-04-15</Day>
</WritingHistory>`,
};

const PLIST = `${XML}<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Empty</key>
	<dict/>
	<key>Items &amp; more</key>
	<array>
		<string>a &lt; b</string>
		<string></string>
		<integer>3</integer>
		<real>2.54</real>
		<true/>
		<false/>
		<date>2026-01-01T00:00:00Z</date>
		<array/>
	</array>
	<key>Font</key>
	<data>
	${'A'.repeat(68)}
	${'B'.repeat(4)}
	</data>
</dict>
</plist>
`;

/** A project in memory with every side file: its folder, and its files as `store`. */
async function project() {
  const { dir, files: store } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  for (const [file, text] of Object.entries(SIDE_FILES)) {
    await put(store, dir, file, text);
  }
  await put(store, dir, 'Settings/ui.plist', PLIST);
  await put(store, dir, 'QuickLook/Preview.html', '<html></html>');
  await put(store, dir, 'Icons/b.tiff', '');
  await put(store, dir, 'Icons/a.png', '');
  return { dir, store };
}

describe('readProjectFiles', () => {
  it('reads every file into its types', async () => {
    const { dir, store } = await project();
    const files = await readProjectFiles(dir, store);
    expect(files.version).toBe(23);
    expect(files.recents).toEqual(['A', 'B']);
    expect(files.checksums?.get('a/content.rtf')).toBe('abc');
    expect(files.searchIndex?.documents[0]).toMatchObject({ id: 'A', synopsis: 'short' });
    expect(files.favorites?.moveTo?.popular[0]).toMatchObject({ used: 4, item: 'A' });
    expect(files.templateInfo?.title).toBe('Blank');
    expect(files.folderSync?.takesSnapshots).toEqual({ type: 'Bool', value: 'Yes' });
    expect(files.writingHistory?.days[0]).toMatchObject({ dtwc: 298, date: '2026-04-15' });
    expect(files.preferences?.footnotesFont?.name).toBe('Courier');
    expect(files.uiIni?.map(({ name }) => name)).toEqual(['General', 'Layout']);
    expect(files.mobileSettings).toMatchObject({ On: true, Scale: 1.2 });
    expect(files.uiPlist).toBeInstanceOf(Map);
    expect(files.preview).toBe('<html></html>');
    expect(files.icons).toEqual(['a.png', 'b.tiff']);
  });

  it('reads nothing of files a project does not have', async () => {
    expect(await readProjectFiles(FIXTURE_FOLDER, memoryFiles())).toEqual({
      unsupported: new Map(),
    });
  });
});

describe('writeProjectFiles', () => {
  it('writes nothing when nothing changed', async () => {
    const { dir, store } = await project();
    expect(await writeProjectFiles(dir, await readProjectFiles(dir, store), store)).toEqual([]);
  });

  it('writes a changed file as it was written, and only that one', async () => {
    const { dir, store } = await project();
    const files = await readProjectFiles(dir, store);
    files.version = 24;
    files.writingHistory!.days[0]!.dwc = 5;
    const written = (await writeProjectFiles(dir, files, store)).map((file) =>
      path.relative(dir, file),
    );
    expect(written.toSorted()).toEqual(['Files/version.txt', 'Files/writing.history']);
    expect(await readTextAsync(store.promises, path.join(dir, 'Files/writing.history'))).toBe(
      SIDE_FILES['Files/writing.history']!.replace('dwc="0"', 'dwc="5"'),
    );
  });

  it('writes each file back as it read it', async () => {
    const { dir, store } = await project();
    const files = await readProjectFiles(dir, store);
    for (const file of Object.keys(SIDE_FILES)) {
      await store.writeAll([[path.join(dir, file), undefined]]);
    }
    await store.writeAll([[path.join(dir, 'Settings/ui.plist'), undefined]]);
    await writeProjectFiles(dir, files, store);
    for (const [file, text] of Object.entries(SIDE_FILES)) {
      expect(await readTextAsync(store.promises, path.join(dir, file))).toBe(text);
    }
    expect(await readTextAsync(store.promises, path.join(dir, 'Settings/ui.plist'))).toBe(PLIST);
  });

  it('changes only the checksums that changed, keeping every other line as it was written', async () => {
    const { dir, store } = await project();
    const file = path.join(dir, 'Files/Data/docs.checksum');
    const theirs =
      'a/content.rtf=abc\r\nnot a checksum \xff\nb/synopsis.txt=def\r\nc/notes.rtf=1\n';
    await store.writeAll([[file, Buffer.from(theirs, 'latin1')]]);
    expect(await writeProjectFiles(dir, await readProjectFiles(dir, store), store)).toEqual([]);
    const files = await readProjectFiles(dir, store);
    files.checksums!.set('a/content.rtf', 'new');
    files.checksums!.delete('c/notes.rtf');
    files.checksums!.set('d/content.rtf', '2');
    expect(await writeProjectFiles(dir, files, store)).toEqual([file]);
    const mine = 'a/content.rtf=new\r\nnot a checksum \xff\nb/synopsis.txt=def\r\nd/content.rtf=2';
    expect(Buffer.from(await store.promises.readFile(file)).toString('latin1')).toBe(mine);
    // A last line that keeps its sum keeps its newline.
    await store.writeAll([[file, Buffer.from(theirs, 'latin1')]]);
    const again = await readProjectFiles(dir, store);
    again.checksums!.set('b/synopsis.txt', 'new');
    await writeProjectFiles(dir, again, store);
    const kept = theirs.replace('def', 'new');
    expect(Buffer.from(await store.promises.readFile(file)).toString('latin1')).toBe(kept);
  });

  it('stops on a changed file holding what its model does not know', async () => {
    const { dir, store } = await project();
    const file = 'Files/writing.history';
    await put(store, dir, file, SIDE_FILES[file]!.replace('<Day ', '<Day extra="1" '));
    const files = await readProjectFiles(dir, store);
    files.writingHistory!.days[0]!.dwc = 5;
    files.version = 24;
    await expect(writeProjectFiles(dir, files, store)).rejects.toThrow('extra');
    expect((await readProjectFiles(dir, store)).version).toBe(23);
  });

  it('reads a Yes or No setting that is neither, and refuses to write its file', async () => {
    const { dir, store } = await project();
    const file = 'Settings/projectpreferences.xml';
    const held = SIDE_FILES[file]!.replace(
      '<UseProjectPreferences>No<',
      '<UseProjectPreferences>yes<',
    );
    await put(store, dir, file, held);
    const files = await readProjectFiles(dir, store);
    expect([...files.unsupported.get(file)!.unknown]).toEqual([
      'the Yes or No value "yes" of the UseProjectPreferences element in ProjectPreferences',
    ]);
    files.preferences!.useCustomFootnotesFont = true;
    await expect(writeProjectFiles(dir, files, store)).rejects.toThrow(
      `Unsupported: a write of ${file}, which holds the Yes or No value "yes" of the UseProjectPreferences element in ProjectPreferences`,
    );
    expect(await readTextAsync(store.promises, path.join(dir, file))).toBe(held);
  });
});

describe('property lists', () => {
  it('writes a list as it read it', () => {
    expect(writePlist(readPlist(PLIST))).toBe(PLIST);
  });

  it('reads only the text of a string', () => {
    const read = readPlist('<plist><string>a<b/>c</string></plist>');
    expect(read).toEqual({ kind: 'string', value: 'ac' });
  });

  it('stops on what is no property list', () => {
    expect(() => readPlist(`${XML}<other/>`)).toThrow('not a property list');
    expect(() => readPlist('<plist><thing/></plist>')).toThrow('cannot hold <thing>');
  });
});

describe('settings forms', () => {
  it('keeps every key of an INI section, in the line ends asked for', () => {
    const sections = readIni('[A]\r\nb=c=d\r\n\r\n[E]\r\nf=g\r\n');
    expect(sections[0]?.entries).toEqual([['b', 'c=d']]);
    expect(writeIni(sections, '\r\n')).toBe('[A]\r\nb=c=d\r\n\r\n[E]\r\nf=g\r\n');
    expect(readIni('stray=1\n')).toEqual([]);
  });

  it('writes JSON as Apple does', () => {
    expect(writeJson({ a: [1, { b: 'c' }] })).toBe(
      '{\n  "a" : [\n    1,\n    {\n      "b" : "c"\n    }\n  ]\n}',
    );
  });
});

describe('indexed text', () => {
  it('ends each paragraph with its mark, and writes a list item with its marker', async () => {
    const format = {};
    const end: Paragraph['end'] = { kind: 'paragraph', format };
    const paragraphs: Paragraph[] = [
      { format, end, content: [{ kind: 'text', text: 'plain', format }] },
      {
        format,
        end: { kind: 'document', format },
        marker: [{ text: '\t•\t', format }],
        content: [{ kind: 'text', text: 'item', format }],
      },
    ];
    const where = { dir: '/p.scriv', files: memoryFiles() };
    expect(await new IndexedTexts({ project: where }).of({ paragraphs })).toBe('plain\n\t•\titem');
    expect(
      await new IndexedTexts({ project: where }).of({ paragraphs: paragraphs.slice(0, 1) }),
    ).toBe('plain\n');
  });

  it('writes # for a linked image, or that its file is missing, as Scrivener does', async () => {
    const format = {};
    const source = '{$SCRImageLink[w:1;h:1]=gone.png}';
    const image = { kind: 'image' as const, path: 'gone.png', source, format };
    const end: Paragraph['end'] = { kind: 'document', format };
    const content = [{ kind: 'text' as const, text: 'a ', format }, image];
    const document = { paragraphs: [{ format, end, content }] };
    const files = memoryFiles();
    const dir = '/here/p.scriv';
    expect(await new IndexedTexts({ project: { dir, files } }).of(document)).toBe(
      'a MISSING_IMAGE:gone.png',
    );
    await files.writeAll([['/here/gone.png', textBytes('x')]]);
    expect(await new IndexedTexts({ project: { dir, files } }).of(document)).toBe('a #');
  });
});

describe('checksums', () => {
  it('reads each line that is a checksum, whatever its line ending, with keys in lower case', () => {
    const sums = readChecksums('a/content.rtf=1\r\nnot a checksum\nb/content.rtf=2\n');
    expect(sums).toEqual(
      new Map([
        ['a/content.rtf', '1'],
        ['b/content.rtf', '2'],
      ]),
    );
    expect(layChecksums('', sums)).toBe('a/content.rtf=1\nb/content.rtf=2');
    expect(checksumKey('ABC', 'content.rtf')).toBe('abc/content.rtf');
    expect(checksumOf(textBytes('a'))).toBe('86f7e437faa5a7fce15d1ddcb9eaeaea377667b8');
  });
});

describe('snapshots', () => {
  const date = '2026-10-24 22:41:10 -0400';

  it('names a snapshot for its date', () => {
    expect(snapshotFile(date)).toBe('2026-10-24-22-41-10-0400.rtf');
    expect(snapshotFile('2026-10-24 22:41:10 +0530')).toBe('2026-10-24-22-41-10+0530.rtf');
    expect(snapshotFile('2026-10-24 22:41:10 +0000')).toBe('2026-10-24-22-41-10+0000.rtf');
    expect(() => snapshotFile('yesterday')).toThrow('Unreadable snapshot date');
  });

  it('has none until one is taken, then reads it and its text back', async () => {
    const { dir, store } = await project();
    expect(await readSnapshots(dir, 'A', store.promises)).toEqual([]);
    await addSnapshot(dir, 'A', { title: 'Before', date }, '{\\rtf1 old}', store.promises);
    await addSnapshot(
      dir,
      'A',
      { date: '2026-10-25 01:00:00 -0400', styleIds: 'X,Y' },
      '{\\rtf1 new}',
      store.promises,
    );
    const snapshots = await readSnapshots(dir, 'A', store.promises);
    expect(snapshots.map(({ title }) => title)).toEqual(['Before', undefined]);
    expect(snapshots[1]?.styleIds).toBe('X,Y');
    expect(await snapshotText(dir, 'A', snapshots[0]!, store.promises)).toBe('{\\rtf1 old}');
  });

  const ID = '9A858B28-B1DB-469C-833D-8ACA106361DA';
  const STYLE = 'CF708DF8-E7A5-4BE5-9C3A-F170850425DC';
  const SCRIVENER = heldFixture(`scrivener-snapshots/${ID}.snapshots`);
  /** A project in memory whose item has Scrivener's style: its folder, and its files. */
  const styled = () => {
    const { dir, files: store } = fixtureFiles({
      items: [{ id: ID, title: 'Status', text: 'now', styles: [STYLE] }],
    });
    return { dir, store };
  };

  it('reads the snapshots Scrivener took, in the item’s .snapshots folder', async () => {
    const { dir, store } = styled();
    await SCRIVENER.putIn(store, path.join(dir, 'Snapshots', `${ID}.snapshots`));
    const [taken] = await readSnapshots(dir, ID, store.promises);
    expect(taken).toEqual({
      title: 'Untitled (Fixture Status)',
      date: '2026-11-11 18:59:27 -0500',
      styleIds: STYLE,
    });
    expect(await snapshotText(dir, ID, taken!, store.promises)).toContain(
      'This is a test fixture for scriv-tools.',
    );
  });

  it('takes a snapshot where Scrivener keeps them, with its style IDs', async () => {
    const { dir, store } = styled();
    const now = new Date();
    await takeSnapshot(dir, ID, 'Untitled (Fixture Status)', now, store.promises);
    const stamp = dateStamp(now);
    const folder = path.join(dir, 'Snapshots', `${ID}.snapshots`);
    expect(await store.promises.readdir(path.join(dir, 'Snapshots'))).toEqual([`${ID}.snapshots`]);
    expect(await isThere(store.promises, path.join(folder, snapshotFile(stamp)))).toBe(true);
    const scrivener = fs.readFileSync(path.join(SCRIVENER.dir, 'index.xml'), 'utf8');
    expect(await readTextAsync(store.promises, path.join(folder, 'index.xml'))).toBe(
      scrivener.replace('2026-11-11 18:59:27 -0500', stamp),
    );
  });
});

describe('binder backups', () => {
  it('reads the project a backup holds', async () => {
    const { dir, store } = await project();
    const file = path.join(dir, 'Files', 'binder.backup');
    const opened = await openInMemory(dir, store);
    await writeBinderBackup(file, 'fixture.scrivx', writeScrivx(opened), store);
    expect((await readBinderBackup(file, store)).binder[0]?.type).toBe('DraftFolder');
  });

  it('stops on a backup with no project in it', async () => {
    const { dir, store } = await project();
    const file = path.join(dir, 'Files', 'binder.backup');
    await writeBinderBackup(file, 'other.txt', 'text', store);
    await expect(readBinderBackup(file, store)).rejects.toThrow('no project file');
    await writeBinderBackup(file, 'fixture.scrivx', '<Other/>', store);
    await expect(readBinderBackup(file, store)).rejects.toThrow('no project');
  });
});

describe('window state', () => {
  it('writes the empty copyholder list open, as Scrivener does', () => {
    const source = `${XML}<UIStates>
    <Split>None</Split>
    <BinderAffects>Current</BinderAffects>
    <Editors Primary="Editor1">
        <Editor1>
            <Copyholder PreferredOrientation="Horizontal" VerticalPos="Right" HorizontalPos="Bottom">
                <Content></Content>
            </Copyholder>
        </Editor1>
    </Editors>
</UIStates>`;
    const read = uiStateFile.read(parseXml(source, 'UIStates')!, newUnread());
    expect(writeXml(uiStateFile.write(read))).toBe(source);
  });

  /** The blank fixture's window state, with what Scrivener's own templates add that the model does not read. */
  const BLANK = path.join(
    import.meta.dirname,
    '../../test/fixtures/blank.scriv/Settings/ui-common.xml',
  );
  const ID = 'AC24B16E-B28A-8685-A589-9BA366653993';
  const templated = fs
    .readFileSync(BLANK, 'utf8')
    .replace(
      '<SnapToGrid>No</SnapToGrid>',
      '<SnapToGrid>No</SnapToGrid>\n        <BlankCardsAGhosts>No</BlankCardsAGhosts>',
    )
    .replace(`ViewMode="Single">${ID}`, `ViewMode="Scrivenings" ScriveningsSelection="0,0">${ID}`)
    .replace(
      '</Columns>\n                <TitlesOnly>',
      `</Columns>\n                <ExpandedItems>\n                    <ItemID>${ID}</ItemID>\n                </ExpandedItems>\n                <TitlesOnly>`,
    );

  it('keeps, where they were, the elements and attributes it does not read', () => {
    const unread = newUnread();
    const read = uiStateFile.read(parseXml(templated, 'UIStates', uiStateFile.ordered)!, unread);
    expect([...unread.unknown]).toEqual([]);
    expect(writeXml(uiStateFile.write(read))).toBe(templated);
    expect(read.editors!.editor1!.outliner!.expandedItems).toEqual([ID]);
    read.editors!.editor1!.outliner!.titlesOnly = true;
    expect(writeXml(uiStateFile.write(read))).toBe(
      templated.replace('<TitlesOnly>No', '<TitlesOnly>Yes'),
    );
  });

  it('says what it does not read in window state not parsed keeping order', () => {
    const unread = newUnread();
    uiStateFile.read(parseXml(templated, 'UIStates')!, unread);
    expect([...unread.unknown]).toEqual([
      'a BlankCardsAGhosts element in Corkboards',
      'the ScriveningsSelection attribute of HistoryItem',
    ]);
  });
});
