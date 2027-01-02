import { describe, expect, it } from 'vite-plus/test';
import { newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { readDocumentText } from '../document/document.ts';
import type { DocumentReads } from '../document/document.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import type { ChangeSet } from './change-set.ts';
import type { ClassifiedFile } from '../markdown/classify-folder.ts';
import { changeNames, driftLines } from './drift-lines.ts';
import { driftReport, drifted, leavesOut } from './drift-report.ts';
import { reasonText } from './reason-text.ts';
import type { DriftReport } from './drift-report.ts';
import type { NoMapBack } from './no-map-back.ts';

/** A change set with nothing in it, to fill in. */
const EMPTY: ChangeSet = {
  was: [],
  files: [],
  items: [],
  documents: [],
  ties: [],
  unsureMoves: [],
  unsureWords: [],
  sections: [],
  unsureLinks: [],
  unsureHeadings: [],
  unsureComments: [],
  moved: [],
  newFiles: [],
  gone: [],
  now: { items: new Map(), texts: new Map(), compiled: new Map() },
};

/** A document that the report reads nothing of. */
const DOCUMENT = readDocumentText('{\\rtf1\\ansi Text}');

/** A new file's classification, which the report reads nothing of. */
const CLASSIFIED: ClassifiedFile = {
  file: 'c.md',
  sections: [],
  rules: [],
  constructs: [],
  problems: [],
  stops: [],
};

/** A change to the same words on each side. */
const CONFLICT: EditConflict = {
  reason: 'words',
  edit: { kind: 'replace', paragraph: 0, start: 0, end: 1, text: 'a' },
  over: { kind: 'replace', paragraph: 0, start: 0, end: 1, text: 'b' },
};

/** An item with a binder ID and a title. */
function item(id: string, title: string): BinderItem {
  return { ...newBinderItem('Text', title), id };
}

/** The new document Gamma, and the binder of Alpha, Beta and an untitled item, U. */
const GAMMA = item('G', 'Gamma');
const BINDER = [item('A', 'Alpha'), item('B', 'Beta'), { ...newBinderItem('Text'), id: 'U' }];

/** The documents of the binder: the untitled item's text starts with the line "Proper Nouns". */
const DOCUMENTS: DocumentReads = {
  text: async (id) => (id === 'U' ? readDocumentText('{\\rtf1\\ansi Proper Nouns}') : DOCUMENT),
  synopsis: async () => '',
};

/** A change set with a change of each kind, and a file of each kind. */
const SET: ChangeSet = {
  ...EMPTY,
  files: [
    {
      file: 'out.md',
      changes: [
        { part: { kind: 'text', item: 'A' } },
        { part: { kind: 'title', item: 'G', exact: true }, document: 0 },
        { part: { kind: 'layout' }, noMapBack: [{ reason: 'layout-text' }] },
      ],
    },
  ],
  items: [
    { item: 'A', file: 'out.md', text: { document: DOCUMENT, conflicts: [] } },
    {
      item: 'B',
      file: 'out.md',
      title: { title: 'Beta', conflict: 'Bee' },
      text: { document: DOCUMENT, conflicts: [CONFLICT] },
      synopsis: { synopsis: 'Ours', conflict: 'Theirs' },
      notes: { document: DOCUMENT, conflicts: [CONFLICT] },
    },
  ],
  documents: [
    { item: GAMMA, place: { after: 'A' }, collections: [], file: 'out.md', text: DOCUMENT },
  ],
  moved: [
    {
      from: 'old.md',
      to: 'new.md',
      items: [
        { item: 'A', targetFile: 'new.md' },
        { item: 'B', noMapBack: [{ reason: 'folder-target', value: 'docs' }] },
      ],
    },
    { from: 'one.md', to: 'two.md', items: [], noMapBack: [{ reason: 'output-moved' }] },
  ],
  newFiles: [{ file: 'docs/c.md', targetFile: 'c.md', classified: CLASSIFIED, items: ['N'] }],
  gone: [
    { file: 'a.md', items: ['A'] },
    { file: 'b.md', items: ['B'], noMapBack: [{ reason: 'file-gone' }] },
  ],
};

describe('driftReport', () => {
  it('says where each change maps, and each conflict, moved, new and gone file', () => {
    expect(driftReport(SET)).toEqual({
      changes: [
        { file: 'out.md', part: 'text', item: 'A', maps: 'item' },
        { file: 'out.md', part: 'title', item: 'G', maps: 'document', title: 'Gamma' },
        {
          file: 'out.md',
          part: 'layout',
          maps: 'none',
          reasons: [reasonText({ reason: 'layout-text' })],
        },
      ],
      conflicts: [{ item: 'B', parts: ['title', 'text', 'synopsis', 'notes'] }],
      moved: [
        {
          file: 'new.md',
          from: 'old.md',
          items: [
            { item: 'A', targetFile: 'new.md' },
            {
              item: 'B',
              reasons: [reasonText({ reason: 'folder-target', value: 'docs' })],
            },
          ],
        },
        {
          file: 'two.md',
          from: 'one.md',
          items: [],
          reasons: [reasonText({ reason: 'output-moved' })],
        },
      ],
      newFiles: [{ file: 'docs/c.md', targetFile: 'c.md' }],
      gone: [
        { file: 'a.md', items: [{ item: 'A' }] },
        {
          file: 'b.md',
          items: [{ item: 'B' }],
          reasons: [reasonText({ reason: 'file-gone' })],
        },
      ],
      trashed: [],
    });
  });

  it('gives one entry for the blocks of one change, such as a new heading and its text', () => {
    const made = { part: { kind: 'text', item: 'A' }, document: 0 } as const;
    const set: ChangeSet = {
      ...SET,
      files: [{ file: 'out.md', changes: [made, made] }],
    };
    expect(driftReport(set).changes).toEqual([
      { file: 'out.md', part: 'text', item: 'A', maps: 'document', title: 'Gamma' },
    ]);
  });

  it('gives an entry for each of two new documents with one title in one item', () => {
    const second = { ...SET.documents[0]!, place: { after: 'G' } };
    const set: ChangeSet = {
      ...SET,
      files: [
        {
          file: 'out.md',
          changes: [
            { part: { kind: 'text', item: 'A' }, document: 0 },
            { part: { kind: 'text', item: 'A' }, document: 1 },
          ],
        },
      ],
      documents: [SET.documents[0]!, second],
    };
    const made = { file: 'out.md', part: 'text', item: 'A', maps: 'document', title: 'Gamma' };
    expect(driftReport(set).changes).toEqual([made, made]);
  });

  it('gives an entry for each of two edits to one item', () => {
    const edit = { part: { kind: 'text', item: 'A' } } as const;
    const set: ChangeSet = { ...SET, files: [{ file: 'out.md', changes: [edit, edit] }] };
    const entry = { file: 'out.md', part: 'text', item: 'A', maps: 'item' };
    expect(driftReport(set).changes).toEqual([entry, entry]);
  });

  it('gives a line for each, with each item by its title and binder ID', async () => {
    expect(await driftLines(driftReport(SET), BINDER, DOCUMENTS)).toEqual([
      'out.md: a change to the text of "Alpha" [A] maps back to its item.',
      'out.md: a change to the title of [G] makes the new document "Gamma".',
      `out.md: a change to the layout's text. It cannot map back: ${reasonText({ reason: 'layout-text' })}`,
      `"Beta" [B]: the project changed its title, text, synopsis, notes too, so the project's words stay there.`,
      'old.md: moved to new.md.',
      '"Alpha" [A]: its TargetFile becomes new.md.',
      `"Beta" [B]: its TargetFile stays. It cannot map back: ${reasonText({ reason: 'folder-target', value: 'docs' })}`,
      `one.md: moved to two.md. It cannot map back: ${reasonText({ reason: 'output-moved' })}`,
      'docs/c.md: a new file. Its items come in last in the Draft folder, with the TargetFile c.md.',
      'a.md: the file went. Its items move to the Trash: "Alpha" [A].',
      `b.md: the file went, and its items stay. It cannot map back: ${reasonText({ reason: 'file-gone' })}`,
    ]);
  });

  it('names an item that the binder does not hold by its binder ID alone', async () => {
    const report: DriftReport = {
      ...driftReport(EMPTY),
      changes: [{ file: 'out.md', part: 'notes', item: 'Z', maps: 'item' }],
    };
    expect(await driftLines(report, BINDER, DOCUMENTS)).toEqual([
      'out.md: a change to the notes of [Z] maps back to its item.',
    ]);
  });

  it('says what the project holds otherwise after a change that comes in', async () => {
    const change = { file: 'out.md', part: 'text', item: 'A', maps: 'item' } as const;
    const otherwise = ['"c" is number 3.'];
    const report: DriftReport = {
      ...driftReport(EMPTY),
      changes: [{ ...change, otherwise }],
    };
    expect(await driftLines(report, BINDER, DOCUMENTS)).toEqual([
      'out.md: a change to the text of "Alpha" [A] maps back to its item. "c" is number 3.',
    ]);
  });

  it('names an untitled item by the title that the binder shows, its first line', async () => {
    const report: DriftReport = {
      ...driftReport(EMPTY),
      changes: [{ file: 'out.md', part: 'text', item: 'U', maps: 'item' }],
      moved: [{ file: 'new.md', from: 'old.md', items: [{ item: 'U', targetFile: 'new.md' }] }],
    };
    expect(await driftLines(report, BINDER, DOCUMENTS)).toEqual([
      'out.md: a change to the text of "Proper Nouns" [U] maps back to its item.',
      'old.md: moved to new.md.',
      '"Proper Nouns" [U]: its TargetFile becomes new.md.',
    ]);
  });

  it('says that a gone file whose items already went moves nothing to the Trash', async () => {
    const report: DriftReport = { ...driftReport(EMPTY), gone: [{ file: 'a.md', items: [] }] };
    expect(await driftLines(report, BINDER, DOCUMENTS)).toEqual([
      'a.md: the file went, and the project compiles no item to it.',
    ]);
  });
});

describe('leavesOut and drifted', () => {
  it('leaves out a change that cannot map back, and a moved or gone file with reasons', () => {
    const none = driftReport(EMPTY);
    expect([leavesOut(none), drifted(none)]).toEqual([false, false]);
    expect(leavesOut(driftReport(SET))).toBe(true);
    const mapped = driftReport({ ...SET, files: [{ ...SET.files[0]!, changes: [] }] });
    expect(leavesOut(mapped)).toBe(true);
    expect(leavesOut({ ...mapped, moved: [], gone: [] })).toBe(false);
    expect(leavesOut({ ...mapped, moved: [mapped.moved[0]!], gone: [] })).toBe(true);
    expect(leavesOut({ ...mapped, moved: [], gone: [mapped.gone[1]!] })).toBe(true);
  });

  it('drifts on any change, moved, new or gone file', () => {
    const none = driftReport(EMPTY);
    const full = driftReport(SET);
    for (const key of ['changes', 'moved', 'newFiles', 'gone'] as const) {
      expect(drifted({ ...none, [key]: full[key] })).toBe(true);
    }
  });
});

describe('reasonText', () => {
  it('says each reason in words, with the fix to choose', () => {
    const reasons: [NoMapBack, string][] = [
      [
        { reason: 'regular-expression', list: 'project', row: 0 },
        'Replacement 1 of the Replacements tab is a regular expression, so its text cannot give what it matched. Where the row wrote the changed words, change its With column (L&L manual 23.4.4, Project Replacements).',
      ],
      [
        { reason: 'any-text', list: 'format', row: 1 },
        "Replacement 2 of the format's Replacements pane stands for any text with $@, so its text cannot give what it matched. Where the row wrote the changed words, change its With column (L&L manual 23.4.4, Project Replacements).",
      ],
      [
        { reason: 'removes-text', list: 'project', row: 0 },
        'Replacement 1 of the Replacements tab writes nothing in place of its text. To compile its text, turn the row off with its checkbox (L&L manual 23.4.4, Removing and Disabling Replacements).',
      ],
      [
        { reason: 'writes-placeholder', list: 'format', row: 0 },
        "Replacement 1 of the format's Replacements pane writes a placeholder, which the compile fills in. Where the row wrote the changed words, change its With column (L&L manual 23.4.4, Project Replacements).",
      ],
      [
        { reason: 'any-case', list: 'format', row: 0 },
        "Replacement 1 of the format's Replacements pane matches any capitals, and its text keeps none of them. To keep them, turn Case-Sensitive on for the row (L&L manual 23.4.4, Project Replacements).",
      ],
      [
        { reason: 'any-case', list: 'project', row: 0 },
        'Replacement 1 of the Replacements tab matches any capitals, and its text keeps none of them. To keep them, turn Case-Sensitive on for the row (L&L manual 23.4.4, Project Replacements).',
      ],
      [
        { reason: 'feeds-later', list: 'project', row: 0, later: [2] },
        'Replacement 3 of the Replacements tab changes the text that replacement 1 writes. To keep that text, drag replacement 1 below replacement 3 (L&L manual 23.4.4, Modifying Replacement Order).',
      ],
      [
        { reason: 'feeds-later', list: 'format', row: 0, later: [2, 4] },
        "Replacements 3 and 5 of the format's Replacements pane change the text that replacement 1 writes. To keep that text, drag replacement 1 below replacement 5 (L&L manual 23.4.4, Modifying Replacement Order).",
      ],
      [
        { reason: 'feeds-later', list: 'project', row: 1, later: [2, 3, 6] },
        'Replacements 3, 4, and 7 of the Replacements tab change the text that replacement 2 writes. To keep that text, drag replacement 2 below replacement 7 (L&L manual 23.4.4, Modifying Replacement Order).',
      ],
      [
        { reason: 'style-left-out', style: 'Note' },
        `The compile leaves out the text of the style "Note". To compile it, turn off Delete text of this style in the format's Styles pane (L&L manual 24.5.3, Compile Style Options).`,
      ],
      [
        { reason: 'style-unmarked', style: 'Note' },
        `The style "Note" writes no text before its own. To mark where its text starts, give the style a Prefix in the format's Styles pane (L&L manual 24.5.3, Compile Style Options).`,
      ],
      [
        { reason: 'style-unclosed', style: 'Mark' },
        `The character style "Mark" writes no text after its own. To mark where its text ends, give the style a Suffix in the format's Styles pane (L&L manual 24.5.3, Compile Style Options).`,
      ],
      [
        { reason: 'styles-alike', styles: ['Tip', 'Note'], opening: '> ' },
        `The styles "Tip", "Note" each write "> " before their own text. To tell them apart, give each one a Prefix of its own in the format's Styles pane (L&L manual 24.5.3, Compile Style Options).`,
      ],
      [
        { reason: 'left-out', option: 'removeAnnotations' },
        'The option Remove annotations of the Options tab leaves text out. To compile the text, turn the option off (L&L manual 23.4.3, Common Settings).',
      ],
      [
        { reason: 'left-out', option: 'removeComments' },
        'The option Remove comments of the Options tab leaves text out. To compile the text, turn the option off (L&L manual 23.4.3, Common Settings).',
      ],
      [
        { reason: 'left-out', option: 'removeFootnotes' },
        'The option Remove footnotes of the Options tab leaves text out. To compile the text, turn the option off (L&L manual 23.4.3, Common Settings).',
      ],
      [
        { reason: 'left-out', option: 'deleteStruckThrough' },
        'The option Delete struck-through text of the Options tab leaves text out. To compile the text, turn the option off (L&L manual 23.4.3, Common Settings).',
      ],
      [
        { reason: 'smart-punctuation' },
        `The option Convert "Smart" punctuation to "dumb" punctuation makes curly quotes, dashes and ellipses plain text. To keep them, turn the option off in the format's Transformations pane (L&L manual 24.13, Transformations).`,
      ],
      [
        { reason: 'layout-text' },
        "The section layout writes this text. To change it, change the layout in the format's Section Layouts pane (L&L manual 24.2, Section Layouts). Or give the section type another layout (L&L manual 23.3.3, Assigning Section Layouts).",
      ],
      [
        { reason: 'metadata-block' },
        "The format writes this line of the metadata block. To change it, change the format's Metadata pane (L&L manual 24.11, Metadata).",
      ],
      [
        { reason: 'placeholders' },
        "A placeholder writes this text. To change it, change what the placeholder reads, such as the item's title or the project's metadata.",
      ],
      [
        { reason: 'placeholder-words' },
        "A placeholder writes these words, and the change touches them, so the placeholder would become plain text. To keep the placeholder, leave its words as the compile wrote them (L&L manual 10.1.4, Combining Links with Placeholders). To change them, change what the placeholder reads, such as the item's title or the project's metadata.",
      ],
      [
        { reason: 'items-left-out' },
        'The Contents tab chooses the items that the compile takes. To compile an item, turn its Include in Compile on (L&L manual 23.4.1, Contents Tab). Or change the filter of the Contents tab (L&L manual 23.4.1, Filtering).',
      ],
      [
        { reason: 'title-gone' },
        "The heading that held the item's title went. To compile the item with no title, turn off Title in the layout of its section type (L&L manual 24.2.1, Layout Content Columns).",
      ],
      [{ reason: 'not-in-project' }, 'The project no longer holds the item.'],
      [{ reason: 'compiles-otherwise' }, 'The item, with the change, compiles to other text.'],
      [
        { reason: 'joined-cell' },
        "The compile writes the paragraphs of a table cell on one line, so where each starts can't be told. To change the words of the cell, change them in the project.",
      ],
      [{ reason: 'refused', why: 'The list holds a table.' }, 'The list holds a table.'],
      [
        { reason: 'binder-move', items: ['C', 'D'] },
        'It compiles as a new document only with these items under it: C, D. Move them there to fix it.',
      ],
      [
        {
          reason: 'several-places',
          places: [{ after: 'A' }, { under: 'B' }],
          layouts: ['Heading'],
        },
        'It compiles the same at 2 places, by the layouts "Heading". Pick a place, after or in one of A, B.',
      ],
      [
        {
          reason: 'several-styles',
          in: 'A',
          words: 'New',
          nth: 0,
          more: 0,
          styles: ['Bullet', 'Plain'],
        },
        'The styles "Bullet", "Plain" each fit the text "New", and none of them wins. Pick one.',
      ],
      [
        { reason: 'title-case', layout: 'Shout' },
        'The layout "Shout" writes titles in capitals or small letters, so the title lost its case. To keep the case, set the Title Case of the layout to Normal (L&L manual 24.2.4, Title Options).',
      ],
      [
        { reason: 'titles-off', layout: 'Plain' },
        'The layout "Plain" leaves titles out, so a title typed here has no place. To compile the title, turn on Title for the layout (L&L manual 24.2.1, Layout Content Columns).',
      ],
      [
        { reason: 'uppercased-words', layout: 'Open', words: 3 },
        'The layout "Open" writes the first 3 words of the text in capitals, so a change to them loses its case. To keep the case, set Number of opening words to make uppercase to 0 in the layout (L&L manual 24.2.5, New Pages).',
      ],
      [
        { reason: 'blank-line-separator', layout: 'Scene', separator: '* * *' },
        'The layout "Scene" writes "* * *" in place of each empty line, so which of the two a change means can\'t be told. To keep empty lines, clear the Blank line separator of the layout (L&L manual 24.4.1, Separator Types).',
      ],
      [
        { reason: 'text-style', layout: 'Aside', style: 'Quote' },
        'The layout "Aside" puts text with no style in the style "Quote", so whether new text has that style can\'t be told. To keep the text\'s own formatting, turn off Override text and notes formatting in the layout (L&L manual 24.2.3, Override Text and Notes Formatting).',
      ],
      [
        { reason: 'row-finds', list: 'format', row: 1 },
        "Replacement 2 of the format's Replacements pane finds words of this change, and writes others in their place. To keep the words, turn the row off with its checkbox (L&L manual 23.4.4, Removing and Disabling Replacements).",
      ],
      [
        { reason: 'separator' },
        "The format writes this separator between two sections. To change it, change the format's Separators pane (L&L manual 24.4.2, Separator Settings).",
      ],
      [
        { reason: 'document-suffix' },
        "The format writes this text at the end of the file. To change it, change the Document suffix in the format's Text Layout pane (L&L manual 24.6, Text Layout).",
      ],
      [
        { reason: 'footnote-gone' },
        'The definition of a footnote went, and its marker stays in the text. To take the footnote out, take the marker out too.',
      ],
      [
        { reason: 'footnote-in-words' },
        "A title and a synopsis hold words alone, so a footnote has no place in them. To keep the footnote, move its marker into the item's text.",
      ],
      [
        { reason: 'footnote-elsewhere' },
        "This footnote is not in one paragraph of the item's own text. It has more than one paragraph, or it is in another document that the item includes, in the item's notes or in another footnote. To change it, change it there in the project.",
      ],
      [
        { reason: 'after-footnotes' },
        'The compile writes the footnotes last, so text after them has no place. To keep the text, move it above the footnotes.',
      ],
      [
        { reason: 'metadata-line' },
        'The line has no key, so it makes no row of the metadata. To make it a row, start it with a key and a colon (L&L manual 23.4.2, Fountain and Markdown-based Metadata).',
      ],
      [
        { reason: 'metadata-lines' },
        'The value has more lines than one, such as a list, which no row of the metadata holds. To make it a row, give the key one line (L&L manual 23.4.2, Fountain and Markdown-based Metadata).',
      ],
      [
        { reason: 'metadata-otherwise' },
        'The compile writes the metadata block another way with this change in its rows. It leaves out the spaces around a value. With Use Pandoc syntax on, it writes each key in small letters. To keep the capitals of a key, turn off Use Pandoc syntax in the Processing pane of the format (L&L manual 24.22, Processing).',
      ],
      [
        { reason: 'metadata-lost' },
        'The file no longer holds the metadata block in a form that can be told, so no row of the metadata changes. To bring a change to it back, put the block back at the top of the file as the compile writes it. To take rows out, take them out on the Metadata tab (L&L manual 23.4.2, Fountain and Markdown-based Metadata).',
      ],
      [
        { reason: 'metadata-moved' },
        'The compile writes the metadata block at the top of the file, so its place is no part of the project. To take out this change, move the block back to the top.',
      ],
      [
        { reason: 'metadata-gap' },
        'The compile writes an empty line below the metadata block. Without it, the text below reads as a part of the block. To take out this change, put the empty line back.',
      ],
      [
        { reason: 'footnote-half' },
        "This footnote moved between two items, and the change to the other item can't map back. So neither item changes, and the footnote stays where it was. To move it, move it in the project.",
      ],
      [
        { reason: 'before-sections' },
        'This text stands above the first section, so it belongs to no item. To keep the text, move it into a section.',
      ],
      [
        { reason: 'metadata-placeholder', key: 'Title', value: '<$projecttitle>' },
        'The value of "Title" is "<$projecttitle>", whose placeholder writes this text. To change it, change the value on the Metadata tab (L&L manual 23.4.2, Fountain and Markdown-based Metadata). Or change what the placeholder reads, such as the Title on that tab (L&L manual 23.4.2, Book and Author Information).',
      ],
      [
        { reason: 'filtered-out' },
        'The filter of the Contents tab leaves out a new document for this heading. To compile the new document, change the filter (L&L manual 23.4.1, Filtering).',
      ],
      [
        { reason: 'several-headings' },
        "More than one heading holds the item's title, so which one it became can't be told.",
      ],
      [
        { reason: 'section-gone', item: 'A', fixes: [] },
        'The whole section of [A] went. No fix compiles to the file.',
      ],
      [
        {
          reason: 'section-gone',
          item: 'A',
          fixes: [{ fix: 'trash', moves: [] }, { fix: 'exclude' }],
        },
        'The whole section of [A] went. Pick one: move the item to the Trash, or turn its Include in Compile off.',
      ],
      [
        { reason: 'renamed-or-new' },
        'The heading and the text both changed, so the item was renamed or replaced. Pick one.',
      ],
      [
        { reason: 'shared-block', refused: 'C' },
        'A block of the file goes with the new documents after C, which cannot map back.',
      ],
      [
        { reason: 'several-documents' },
        "More than one new document writes the change, so which one makes it can't be told.",
      ],
      [
        { reason: 'output-moved' },
        "The one file of the compile moved, which is a change to the compile's output path. To compile to the new path, run the command again with -o and the new path.",
      ],
      [
        { reason: 'tool-words', tool: 'two', now: 'too', script: '/bin/write' },
        'The script in place of Write, /bin/write, or a tool after it, wrote "two", and the file now has "too". Which of the words are the tool\'s can\'t be told.',
      ],
      [{ reason: 'output-gone' }, 'The one file of the compile went.'],
      [
        { reason: 'tool-words', tool: 'two', now: 'too' },
        'A tool that runs after the compile wrote "two", and the file now has "too". Which of the words are the tool\'s can\'t be told.',
      ],
      [
        { reason: 'tool-words-half' },
        "This change is in one block with a change to a tool's words, or it may be the other half of a move beside them. That change can't map back, so neither place changes.",
      ],
      [
        { reason: 'file-gone' },
        "A new file in the output folder can be this file, but the two did not pair. To pair them, set the TargetFile of the file's items to the new file's path.",
      ],
      [
        { reason: 'folder-target', value: 'docs' },
        `The TargetFile "docs" names a folder, whose file takes the item's title. To fix it, set the TargetFile to the file's path. Or give the item the title that names the file.`,
      ],
      [
        { reason: 'subtitles' },
        'The format writes this subtitle, with Insert subtitles between text elements on. To leave out every subtitle, turn that option off (L&L manual 24.2.2, Global Section Layout Options).',
      ],
    ];
    expect(reasons.map(([reason]) => reasonText(reason))).toEqual(reasons.map(([, text]) => text));
  });
});

describe('the names of some changes', () => {
  it('are the part and the item of each, once', async () => {
    const alpha = { id: 'A', type: 'Text', title: 'Alpha', created: '', modified: '' } as const;
    const binder: BinderItem[] = [{ ...alpha, children: [], keywords: [], bookmarks: [] }];
    const documents = {
      text: () => Promise.reject(new Error('no read')),
      synopsis: () => Promise.reject(new Error('no read')),
    };
    const title = { part: { kind: 'title', item: 'A', exact: true } } as const;
    const row = { part: { kind: 'metadata', row: 0, key: 'Author' } } as const;
    expect(await changeNames([title, title, row], binder, documents)).toEqual([
      'the title of "Alpha" [A]',
      'the metadata',
    ]);
  });
});
