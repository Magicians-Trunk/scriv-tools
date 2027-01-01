import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldProject } from '../../test/held-fixture.ts';
import { annotation, footnote, link, PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { PICTURE } from '../../test/setting-trial.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { textBytes } from '../project/files.ts';
import { checksumOf } from '../project/search-index.ts';
import { writeScrivx } from '../project/scrivx.ts';
import type { Scrivx } from '../project/scrivx.ts';
import { XmlFormatError } from '../xml/xml.ts';
import { readableText, TITLE_LINE } from './readable-text.ts';

/** A binder item's XML: its title, if any, with what else it holds. */
const item = (id: string, type: string, title: string | undefined, more = '') =>
  `<BinderItem UUID="${id}" Type="${type}" Created="2024-01-01 09:00:00 +0000" Modified="2024-01-01 09:00:00 +0000">` +
  `${title === undefined ? '' : `<Title>${title}</Title>`}${more}</BinderItem>`;

/** A `.scrivx` file: its items, its labels, and the date of its last save. */
const scrivx = (items: string, { labels = '', saved = '2024-01-01 09:00:00 +0000' } = {}) =>
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  `<ScrivenerProject Identifier="P" Version="2.0" Creator="SCRMAC-3.3.6-15850" Device="Mac" Modified="${saved}" ModID="M">` +
  `<Binder>${items}</Binder>` +
  `<LabelSettings><Title>Label</Title><DefaultLabelID>-1</DefaultLabelID><Labels>${labels}</Labels></LabelSettings>` +
  '</ScrivenerProject>\n';

const text = (file: string, written: string) => readableText(file, textBytes(written));

/** The second line of the text of a page that holds `rtf`: what the page holds under its first. */
const shown = (rtf: string) => text('content.rtf', rtfDocument(rtf))!.split('\n')[1]!;

/** The short checksum of a file of these bytes, as a picture's line has it. */
const checksum = (bytes: number[]) => checksumOf(Uint8Array.from(bytes)).slice(0, 10);

/** A page with `lines` in its middle. */
const page = (lines: string) => rtfDocument(`one${PARA}${lines}three`);

/** The first item of the Draft folder. */
const first = (held: Scrivx): BinderItem =>
  held.binder.find(({ type }) => type === 'DraftFolder')!.children[0]!;

describe('the readable text of a page', () => {
  it('has a line for each paragraph, with the notes of each under it', () => {
    const body = `one${footnote('a source')}${PARA}two {\\b bold}${annotation('check')}`;
    expect(text('/tmp/git-blob-a/content.rtf', rtfDocument(body))).toBe(
      'one\n  [footnote] a source\ntwo bold\n  [annotation] check\n',
    );
  });

  it('has a line for each link with its words and target, also in a footnote', () => {
    const site = link('https://example.com', 'the site');
    const body = `See ${site}.${PARA}one${footnote(`from ${link('scrivlnk://B', 'here')}`)}`;
    expect(text('content.rtf', rtfDocument(body))).toBe(
      'See the site.\n  [link] the site: https://example.com\n' +
        'one\n  [footnote] from here\n  [link] here: scrivlnk://B\n',
    );
  });

  it('has a line for each picture with its name and a short checksum of its file, and for each image', () => {
    expect(shown(PICTURE)).toBe(`  [picture] shot: ${checksum([0xff, 0xd8])}`);
    expect(shown(PICTURE.replace('ffd8', 'ffd9'))).toBe(
      `  [picture] shot: ${checksum([0xff, 0xd9])}`,
    );
    const kinds = ['01', '02'].map((hex) => shown(`{\\pict\\wmetafile8 ${hex}}`));
    expect(kinds[0]).toMatch(/^ {2}\[picture\] no name: [0-9a-f]{10}$/);
    expect(kinds[1]).not.toBe(kinds[0]);
    expect(shown('\\{$SCRImageLink[w:10;h:10]=art/map.png\\}')).toBe('  [image] art/map.png');
  });

  it('is none for RTF that is not whole: cut off, with more after it, or no RTF', () => {
    const whole = rtfDocument(`one${PARA}two`);
    expect(text('content.rtf', `${whole}\n`)).toBe('one\ntwo\n');
    for (const broken of [
      whole.slice(0, whole.indexOf('two')),
      whole.slice(0, whole.lastIndexOf('}')),
      `${whole}more`,
      `${whole}{\\b more}`,
      'one',
      '',
    ]) {
      expect(text('content.rtf', broken)).toBeUndefined();
    }
  });

  it('is none for RTF with the marks of a conflict in it, and reads a page about them', () => {
    const marks = '\n<<<<<<< ours\ntwo\n=======\nzwei\n>>>>>>> theirs\n';
    expect(text('content.rtf', page(marks))).toBeUndefined();
    const about = marks.trim().split('\n').join(PARA);
    expect(text('content.rtf', page(`${about}${PARA}`))).toBe(
      'one\n<<<<<<< ours\ntwo\n=======\nzwei\n>>>>>>> theirs\nthree\n',
    );
  });
});

describe('the readable text of a .scrivx file', () => {
  const label = '<Label ID="1" Color="1.0 0.0 0.0">Red</Label>';
  const items = item(
    'D',
    'DraftFolder',
    'Draft',
    `<Children>${item('A', 'Text', 'Chapter 1', '<MetaData><LabelID>1</LabelID><IncludeInCompile>Yes</IncludeInCompile></MetaData>')}${item('B', 'Text', undefined)}</Children>`,
  );

  it('has the title of each item by its depth, then its ID and fields, and the settings last', () => {
    const lines = text('Notes.scrivx', scrivx(items, { labels: label }))!.split('\n');
    expect(lines.slice(0, 13)).toEqual([
      '# Draft',
      'id: "D"',
      'type: "DraftFolder"',
      'includeInCompile: false',
      '## Chapter 1',
      'id: "A"',
      'type: "Text"',
      'includeInCompile: true',
      'label: "Red"',
      '## Untitled Document',
      'id: "B"',
      'type: "Text"',
      'includeInCompile: false',
    ]);
    expect(lines[13]).toBe('# Project settings');
    expect(lines).toContain('labelSettings.labels: {"id":"1","color":[1,0,0],"name":"Red"}');
    const title = new RegExp(TITLE_LINE);
    expect(lines.filter((line) => title.test(line))).toEqual([
      '# Draft',
      '## Chapter 1',
      '## Untitled Document',
      '# Project settings',
    ]);
  });

  it('is the same after a save that changed only the dates', () => {
    const later = scrivx(items, { saved: '2025-02-02 10:00:00 +0000' });
    expect(text('Notes.scrivx', later)).toBe(text('Notes.scrivx', scrivx(items)));
  });

  it('stops on a file that holds no project, or one with conflict marks or a cut in its binder', () => {
    const whole = scrivx(items);
    const marks =
      '\n<<<<<<< ours\n<Title>One</Title>\n=======\n<Title>Two</Title>\n>>>>>>> theirs\n';
    for (const broken of [
      '',
      whole.slice(0, whole.indexOf('Chapter 1')),
      whole.replace('<Title>Chapter 1</Title>', '<Title>Chapter 1</Title><Title'),
    ]) {
      expect(() => text('Notes.scrivx', broken)).toThrow(XmlFormatError);
    }
    expect(text('Notes.scrivx', whole.replace('<Title>Chapter 1</Title>', marks))).toBeUndefined();
  });

  it('is none for bytes that are not UTF-8, which the file says it is', () => {
    const bytes = textBytes(scrivx(items));
    bytes[bytes.length - 30] = 0xff;
    expect(readableText('Notes.scrivx', bytes)).toBeUndefined();
    expect(readableText('synopsis.txt', bytes)).toBeUndefined();
  });
});

it('is the text of any other file, such as a synopsis', () => {
  expect(text('synopsis.txt', 'A résumé.\n')).toBe('A résumé.\n');
});

describe('a change to what a person set in a .scrivx file', () => {
  const dir = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'basic.scriv');
  const target = { type: 'Words', notify: false, count: 900 };

  /** The fixture's project file as a model that a test can change, with two of each named thing. */
  async function model(): Promise<Scrivx> {
    const held = structuredClone(await heldProject(dir).then(({ files: _files, ...rest }) => rest));
    const color = [0, 0, 0];
    held.labelSettings.labels.push({ id: 'L1', name: 'Twin' }, { id: 'L2', name: 'Twin' });
    held.statusSettings.statuses.push({ id: 'S1', name: 'Twin' }, { id: 'S2', name: 'Twin' });
    held.sectionTypes.definitions.push({ id: 'T1', name: 'Twin' }, { id: 'T2', name: 'Twin' });
    held.keywords = ['K1', 'K2'].map((id) => ({ id, title: 'Twin', color, children: [] }));
    held.customFields.push(
      { id: 'type', type: 'Text', title: 'type' },
      { id: 'F1', type: 'Text', title: 'Twin' },
      { id: 'F2', type: 'Text', title: 'Twin' },
    );
    Object.assign(first(held), {
      keywords: ['K1'],
      metadata: {
        includeInCompile: true,
        labelId: 'L1',
        statusId: 'S1',
        sectionType: { id: 'T1', childDefault: 'T1' },
        custom: { type: 'a', F1: 'a', F2: 'a' },
      },
    });
    return held;
  }

  /** The text of the project before and after `change`, whose files differ. */
  async function texts(change: (held: Scrivx) => void) {
    const [was, now] = [await model(), await model()];
    change(now);
    const [before, after] = [writeScrivx(was), writeScrivx(now)];
    expect(after).not.toBe(before);
    return [text('a.scrivx', before), text('a.scrivx', after)];
  }

  it.each<[string, (held: Scrivx) => void]>([
    ['title', (held) => void (first(held).title = 'New')],
    ['type', (held) => void (first(held).type = 'PDF')],
    ['group mode', (held) => void (first(held).groupMode = 'Outliner')],
    ['binder separator', (held) => void (first(held).binderSeparator = true)],
    ['include in compile', (held) => void (first(held).metadata!.includeInCompile = false)],
    ['label of one name', (held) => void (first(held).metadata!.labelId = 'L2')],
    ['label not listed', (held) => void (first(held).metadata!.labelId = 'GONE')],
    ['status of one name', (held) => void (first(held).metadata!.statusId = 'S2')],
    ['section type', (held) => void (first(held).metadata!.sectionType!.id = 'T2')],
    ['subdocument type', (held) => void (first(held).metadata!.sectionType!.childDefault = 'T2')],
    ['icon', (held) => void (first(held).metadata!.iconFileName = 'star.png')],
    ['custom field titled type', (held) => void (first(held).metadata!.custom.type = 'b')],
    ['custom field of one title', (held) => void (first(held).metadata!.custom.F1 = 'b')],
    ['other field of that title', (held) => void (first(held).metadata!.custom.F2 = 'b')],
    ['keyword of one title', (held) => void (first(held).keywords = ['K2'])],
    ['bookmark', (held) => void first(held).bookmarks.push({ binderId: 'B', title: '' })],
    ['template', (held) => void (first(held).defaultChildTemplateId = 'B')],
    ['target', (held) => void (first(held).textSettings = { textSelection: [0, 0], target })],
    ['place', (held) => void held.binder.push(held.binder.shift()!)],
    ['draft target', (held) => void (held.targets.draft.count += 1)],
    ['deadline', (held) => void (held.targets.draft.deadline = '2030-01-01 00:00:00 +0000')],
    ['session target', (held) => void (held.targets.session.count += 1)],
    ['target notice', (held) => void (held.targets.notify = !held.targets.notify)],
    ['label name', (held) => void (held.labelSettings.labels.at(-1)!.name = 'New')],
    ['label list title', (held) => void (held.labelSettings.title = 'PoV')],
    ['status', (held) => void held.statusSettings.statuses.pop()],
    ['section level', (held) => void (held.sectionTypes.levels.files = ['T2'])],
    ['keyword color', (held) => void (held.keywords![0]!.color = [1, 0, 0])],
    ['custom field', (held) => void (held.customFields.at(-1)!.title = 'New')],
    ['collection', (held) => void (held.collections[0]!.title = 'New')],
    ['project bookmark', (held) => void (held.projectBookmarks = [{ title: 'New' }])],
    ['templates folder', (held) => void (held.templateFolderId = 'B')],
    ['bookmarks folder', (held) => void (held.bookmarksFolderId = 'B')],
    ['completion', (held) => void (held.autoComplete = [{ scope: 'All', word: 'kettle' }])],
    ['external folder', (held) => void (held.externalSyncMap = [{ id: 'B', number: '1' }])],
    ['page setup', (held) => void (held.printSettings.leftMargin += 1)],
  ])('shows a changed %s', async (_what, change) => {
    const [before, after] = await texts(change);
    expect(after).not.toBe(before);
  });

  it.each<[string, (held: Scrivx) => void]>([
    ['the date of a save', (held) => void (held.modified = '2030-01-01 00:00:00 +0000')],
    ['the last session', (held) => void (held.targets.previousSession.words += 1)],
    ['the selection', (held) => void (first(held).textSettings = { textSelection: [3, 1] })],
  ])('shows nothing for %s, which a person did not set', async (_what, change) => {
    const [before, after] = await texts(change);
    expect(after).toBe(before);
  });
});
