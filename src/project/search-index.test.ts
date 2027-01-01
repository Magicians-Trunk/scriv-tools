import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { latin1Bytes, textBytes } from './files.ts';
import { readProjectFiles, writeProjectFiles } from './project-files.ts';
import { saveProject } from './save.ts';
import { NO_WAY_PAST, UnsupportedError } from './unsupported.ts';
import { layRecords, RECORD_FILES, recordsBetween, searchIndexFile } from './search-index.ts';
import type { LaidRecord, RecordChanges, SearchEntry } from './search-index.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { parseXml } from '../xml/xml.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { openProject } from './open-project.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const CHECKSUMS = 'Files/Data/docs.checksum';
const INDEX = 'Files/search.indexes';

/** Record changes with only the entries given. */
const changes = ({
  checksums = [],
  index = [],
}: {
  checksums?: [string, string | undefined][];
  index?: [string, { id: string; title?: string; text?: string }][];
}): RecordChanges => ({ checksums: new Map(checksums), index: new Map(index) });

/** Scrivener's rewrite of the search index. */
const THEIRS = `<?xml version="1.0" encoding="UTF-8"?>
<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A">
            <Title>A</Title>
            <Text>theirs</Text>
        </Document>
        <Document ID="B">
            <Title>B</Title>
            <Text>kept</Text>
        </Document>
    </Documents>
</SearchIndexes>`;

/** The bytes a record was laid into; none when its index did not read. */
const bytesOf = (laid: LaidRecord) => ('bytes' in laid ? laid.bytes : new Uint8Array());

/** The entries of a search index, as its model reads them. */
function entriesOf(bytes: Uint8Array) {
  const root = parseXml(new TextDecoder().decode(bytes), 'SearchIndexes')!;
  return searchIndexFile.read(root, newUnread()).documents;
}

describe('RECORD_FILES', () => {
  it("names Scrivener's two records by their paths inside a project", () => {
    expect(RECORD_FILES).toEqual([INDEX, CHECKSUMS]);
  });
});

describe('layRecords', () => {
  it('lays the changed lines over newer checksums, keeping every other byte and line ending', () => {
    const theirs = 'b/content.rtf=22\r\nnot a checksum \xff\na/content.rtf=11\r\nc/notes.rtf=33\n';
    const laid = layRecords(
      CHECKSUMS,
      latin1Bytes(theirs),
      changes({ checksums: [['a/content.rtf', 'ff']] }),
    );
    expect(laid).toEqual({
      bytes: latin1Bytes(
        'b/content.rtf=22\r\nnot a checksum \xff\na/content.rtf=ff\r\nc/notes.rtf=33\n',
      ),
    });
  });

  it('adds a changed line the newer checksums lack, and drops one taken out', () => {
    const theirs = latin1Bytes('a/synopsis.txt=11\nb/content.rtf=22');
    const laid = layRecords(
      CHECKSUMS,
      theirs,
      changes({
        checksums: [
          ['a/synopsis.txt', undefined],
          ['a/content.rtf', 'ff'],
        ],
      }),
    );
    expect(laid).toEqual({ bytes: latin1Bytes('b/content.rtf=22\na/content.rtf=ff') });
  });

  it("puts a document's entry over a newer index, adds one it lacks, and keeps the others", () => {
    const laid = layRecords(
      INDEX,
      textBytes(THEIRS),
      changes({
        index: [
          ['A', { id: 'A', title: 'A', text: 'mine' }],
          ['C', { id: 'C', title: 'New' }],
        ],
      }),
    );
    expect(entriesOf(bytesOf(laid))).toEqual([
      { id: 'A', title: 'A', text: 'mine' },
      { id: 'B', title: 'B', text: 'kept' },
      { id: 'C', title: 'New' },
    ]);
  });

  it('gives back the same bytes when nothing changed in that record', () => {
    const odd = textBytes(`${THEIRS}\n\n`);
    const sums = latin1Bytes('a/content.rtf=11\r\n');
    const onlySums = changes({ checksums: [['a/content.rtf', 'ff']] });
    const onlyIndex = changes({ index: [['A', { id: 'A' }]] });
    expect(bytesOf(layRecords(INDEX, odd, onlySums))).toBe(odd);
    expect(bytesOf(layRecords(CHECKSUMS, sums, onlyIndex))).toBe(sums);
  });

  it('lays nothing over a search index that does not read, and says why', () => {
    const some = changes({ index: [['A', { id: 'A' }]] });
    expect(layRecords(INDEX, textBytes('not an index'), some)).toEqual({
      unread: new Error('Files/search.indexes has no <SearchIndexes> element.'),
    });
    const cutOff = textBytes('<SearchIndexes><Documents><!-- cut off');
    expect(layRecords(INDEX, cutOff, some)).toEqual({
      unread: new Error('Comment is not closed.'),
    });
  });

  it('throws for a file that is no record', () => {
    const some = changes({ index: [['A', { id: 'A' }]] });
    expect(() => layRecords('p.scrivx', textBytes('<x/>'), some)).toThrow(
      "p.scrivx is not one of Scrivener's records.",
    );
  });
});

/** The two record files of a project. */
const recordFiles = (sums: string, index: string) =>
  new Map([
    [CHECKSUMS, latin1Bytes(sums)],
    [INDEX, textBytes(index)],
  ]);

describe('an index that Scrivener wrote before and after Empty Trash', () => {
  const EMPTIED = heldFixture('sitting-emptied-trash');
  const side = (name: string) =>
    EMPTIED.held()
      .all()
      .get(path.join(EMPTIED.dir, `${name}.indexes`))!;
  const was = new Map([[INDEX, side('before')]]);
  const now = new Map([[INDEX, side('after')]]);

  it('differs by the entries that are gone, and comes out the same bytes without them', () => {
    const emptied = recordsBetween(was, now);
    expect([...emptied.index.values()]).toEqual([undefined, undefined, undefined]);
    expect(layRecords(INDEX, side('before'), emptied)).toEqual({ bytes: side('after') });
  });

  it('stays as it is where an entry to take out is gone already', () => {
    const emptied = recordsBetween(was, now);
    expect(layRecords(INDEX, side('after'), emptied)).toEqual({ bytes: side('after') });
  });
});

describe('recordsBetween', () => {
  it('gives what changed, came and went, which lays over the one copy as the other', () => {
    const was = recordFiles('a/content.rtf=11\nb/content.rtf=22\nc/content.rtf=33\n', THEIRS);
    const now = recordFiles(
      'a/content.rtf=ff\nb/content.rtf=22\nd/content.rtf=44\n',
      THEIRS.replace('theirs', 'ours'),
    );
    const between = recordsBetween(was, now);
    expect(between.checksums).toEqual(
      new Map([
        ['a/content.rtf', 'ff'],
        ['c/content.rtf', undefined],
        ['d/content.rtf', '44'],
      ]),
    );
    expect([...between.index.keys()]).toEqual(['A']);
    const laid = bytesOf(layRecords(INDEX, was.get(INDEX)!, between));
    expect(entriesOf(laid)).toEqual(entriesOf(now.get(INDEX)!));
  });

  it('takes a record that is not there, or an index that does not read, as an empty one', () => {
    const now = recordFiles('a/content.rtf=11\n', THEIRS);
    const all = recordsBetween(new Map(), now);
    expect(all.checksums).toEqual(new Map([['a/content.rtf', '11']]));
    expect([...all.index.keys()]).toEqual(['A', 'B']);
    expect(recordsBetween(now, new Map())).toEqual({
      checksums: new Map([['a/content.rtf', undefined]]),
      index: new Map(),
    });
    const unread = recordFiles('a/content.rtf=11\n', 'no index');
    expect([...recordsBetween(unread, now).index.keys()]).toEqual(['A', 'B']);
  });
});

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';

/** The index laid with the entries given, as text. */
const laidText = (source: string, index: [string, SearchEntry][]) =>
  new TextDecoder().decode(bytesOf(layRecords(INDEX, textBytes(source), changes({ index }))));

/** A search index holding what its model does not read: attributes, elements and comments. */
const ODD = `${HEAD}<SearchIndexes Version="1.0" Built="2">
    <Documents Count="2">
        <Document ID="A" Flag="1">
            <!-- kept -->
            <Title>A</Title>
            <Keywords Kind="k">one &amp; two</Keywords>
            <Text>theirs</Text>
        </Document>
        <!-- between -->
        <Document ID="B">
            <Title>B</Title>
        </Document>
    </Documents>
    <Extra Kind="x">
        <Inner/>
    </Extra>
</SearchIndexes>`;

describe('what the search index holds that its model does not read', () => {
  it('stays where it was in an entry laid over, and everywhere else', () => {
    const mine = laidText(ODD, [['A', { id: 'A', title: 'A', text: 'mine' }]]);
    expect(mine).toBe(ODD.replace('<Text>theirs</Text>', '<Text>mine</Text>'));
    const untitled = laidText(ODD, [['A', { id: 'A', text: 'mine' }]]);
    expect(untitled).toBe(
      ODD.replace('            <Title>A</Title>\n', '').replace('theirs', 'mine'),
    );
  });

  it('opens an entry that held nothing, and closes one left with only its attributes', () => {
    const theirs = `${HEAD}<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A" Flag="1"/>
        <Document ID="B" Flag="2">
            <Title>B</Title>
        </Document>
        <Document ID="C">
            <Keywords/>
            <Title>C</Title>
        </Document>
    </Documents>
</SearchIndexes>`;
    const mine = laidText(theirs, [
      ['A', { id: 'A', title: 'A' }],
      ['B', { id: 'B' }],
      ['C', { id: 'C' }],
    ]);
    expect(mine).toBe(
      theirs
        .replace(
          '<Document ID="A" Flag="1"/>',
          '<Document ID="A" Flag="1">\n            <Title>A</Title>\n        </Document>',
        )
        .replace(
          '<Document ID="B" Flag="2">\n            <Title>B</Title>\n        </Document>',
          '<Document ID="B" Flag="2"/>',
        )
        .replace('\n            <Title>C</Title>', ''),
    );
  });

  it('keeps a list that holds only a comment, and adds a new entry before it', () => {
    const theirs = `${HEAD}<SearchIndexes Version="1.0">
    <Documents>
        <!-- none yet -->
    </Documents>
</SearchIndexes>`;
    const added = laidText(theirs, [['C', { id: 'C', title: 'New' }]]);
    expect(added).toBe(
      theirs.replace(
        '        <!-- none yet -->',
        '        <Document ID="C">\n            <Title>New</Title>\n        </Document>\n        <!-- none yet -->',
      ),
    );
    const index = searchIndexFile.read(parseXml(theirs, 'SearchIndexes', true)!, newUnread());
    expect(index.documents).toEqual([]);
    expect(writeXml(searchIndexFile.write(index))).toBe(theirs);
    const bare = `${HEAD}<SearchIndexes Version="1.0"/>`;
    expect(laidText(bare, [['C', { id: 'C' }]])).toBe(
      `${HEAD}<SearchIndexes Version="1.0">\n    <Documents>\n        <Document ID="C"/>\n    </Documents>\n</SearchIndexes>`,
    );
    const empty = searchIndexFile.read(parseXml(bare, 'SearchIndexes', true)!, newUnread());
    expect(writeXml(searchIndexFile.write(empty))).toBe(bare);
  });

  it('keeps attributes on a text, markup and CDATA in other elements, and text beside them', () => {
    const loose = ODD.replace('<Title>B</Title>', '<Title Lang="en">B</Title>loose').replace(
      '<Keywords Kind="k">one &amp; two</Keywords>',
      '<Keywords Kind="k">one <b>&amp;</b> <![CDATA[<two>]]></Keywords>',
    );
    const laid = laidText(loose, [
      ['A', { id: 'A', title: 'A', text: 'mine & yours' }],
      ['B', { id: 'B', title: 'B2' }],
    ]);
    expect(laid).toBe(
      loose
        .replace('<Text>theirs</Text>', '<Text>mine &amp; yours</Text>')
        .replace('<Title Lang="en">B</Title>', '<Title Lang="en">B2</Title>'),
    );
  });

  it('keeps every entry it does not lay over byte for byte, however it is laid out', () => {
    const theirs = `${HEAD}<SearchIndexes Version="1.0">\r\n\t<Documents>\r\n\t\t<Document ID="A"><Title>A</Title><Text>a</Text></Document>\r\n\t\t<Document ID="B">\r\n\t\t\t<Text>b</Text>\r\n\t\t</Document>\r\n\t</Documents>\r\n</SearchIndexes>\r\n`;
    const laid = laidText(theirs, [['B', { id: 'B', synopsis: 'new', text: 'b' }]]);
    const synopsis = '\t\t\t<Synopsis>new</Synopsis>\r\n';
    expect(laid).toBe(theirs.replace('\t\t\t<Text>', `${synopsis}\t\t\t<Text>`));
    const untexted = laidText(theirs, [['B', { id: 'B' }]]);
    expect(untexted).toBe(
      theirs.replace(/<Document ID="B">[^]*?<\/Document>/, '<Document ID="B"/>'),
    );
  });

  it('leaves an index whose bytes are not UTF-8 as it is, and says why', () => {
    const odd = new Uint8Array([...textBytes(THEIRS.replace('kept', 'k')), 0xff]);
    const some = changes({ index: [['A', { id: 'A' }]] });
    expect(layRecords(INDEX, odd, some)).toEqual({
      unread: new UnsupportedError(
        'Files/search.indexes with bytes that are not UTF-8',
        NO_WAY_PAST,
      ),
    });
  });

  it('is written back by writeProjectFiles when the index changes', async () => {
    const dir = copyOf('basic.scriv');
    const file = path.join(dir, 'Files', 'search.indexes');
    fs.writeFileSync(file, ODD);
    const project = await openProject(dir);
    const files = await readProjectFiles(dir, project.files);
    expect(files.unsupported.get(INDEX)).toEqual({
      unknown: new Set(),
      missing: new Set(),
      kept: new Set([
        'the Flag attribute of Document',
        'a Keywords element in Document',
        'the Count attribute of Documents',
        'the Built attribute of SearchIndexes',
        'a Extra element in SearchIndexes',
      ]),
    });
    files.searchIndex!.documents[1]!.text = 'new';
    await writeProjectFiles(dir, files, project.files, project.fileSystem);
    expect(fs.readFileSync(file, 'utf8')).toBe(
      ODD.replace('<Title>B</Title>', '<Title>B</Title>\n            <Text>new</Text>'),
    );
  });

  it("survives a save, and the save's entry laid over Scrivener's own rewrite", async () => {
    const dir = copyOf('basic.scriv');
    const file = path.join(dir, 'Files', 'search.indexes');
    const id = 'FB3F99B8-AC21-456B-8819-6D8DB0630B6C';
    const scrivener = fs.readFileSync(file, 'utf8');
    // Scrivener's own index, with an element and attributes its model does not read added.
    const theirs = scrivener
      .replace(`<Document ID="${id}">`, `<Document ID="${id}" Flag="1">`)
      .replace(
        '<Title>Chapter One</Title>',
        '<Title>Chapter One</Title>\n            <Keywords>kw</Keywords>',
      )
      .replace('    </Documents>', '    </Documents>\n    <Extra Kind="x"/>');
    fs.writeFileSync(file, theirs);
    const read = await openProject(dir);
    const content = await projectDocuments(dir, read.files).promises.text(id);
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    const { records } = await saveProject(await openProject(dir), {
      documents: new Map([[id, { content }]]),
    });
    expect(fs.readFileSync(file, 'utf8')).toBe(rewritten(theirs));
    // Scrivener's rewrite keeps what it wrote there, not what the save's copy held.
    const rewrite = theirs.replace('<Keywords>kw</Keywords>', '<Keywords>later</Keywords>');
    const laid = new TextDecoder().decode(bytesOf(layRecords(INDEX, textBytes(rewrite), records)));
    expect(laid).toBe(rewritten(rewrite));
  });
});

/** The fixture's index with its first entry's text rewritten, as the save writes it. */
const rewritten = (text: string) =>
  text.replace('<Text>It’s a “quoted” line — with two  spaces…', '<Text>Rewritten.');

/** A copy of a fixture project, to save into. */
function copyOf(name: string): string {
  return heldFixture(name).writeTo(
    path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-tools-index-')), name),
  );
}
