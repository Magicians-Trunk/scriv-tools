/** The fixture projects in `test/fixtures`, as `make-fixture.ts` builds them. */
import type { ProjectSpec } from './project-builder.ts';
import { customFields } from './custom-fields-project.ts';
import { followups } from './followups-project.ts';
import { keywords } from './keywords-project.ts';
import { leftovers } from './leftovers-project.ts';
import { links } from './links-project.ts';
import { media } from './media-project.ts';
import { order } from './order-project.ts';
import { outstanding } from './outstanding-project.ts';
import { rawMarkup } from './raw-markup-project.ts';
import { shortcutLinks } from './shortcut-links-project.ts';
import { boundaries } from './boundaries-project.ts';
import { spacing } from './spacing-project.ts';
import { titleLinks } from './title-links-project.ts';
import {
  APOSTROPHE,
  BULLET,
  ELLIPSIS,
  EM_DASH,
  LIST,
  PARA,
  PLAIN,
  QUOTE_CLOSE,
  QUOTE_OPEN,
  codeSpan,
  rtfDocument,
  listItem,
} from './rtf-builder.ts';

import { alignment, alignment2, tables, tables2 } from './tables-project.ts';

const lines = (...paragraphs: string[]) => paragraphs.join(PARA);

const basic: ProjectSpec = {
  title: 'Basic Fixture',
  searchIndex: true,
  itemIds: {
    'Part One': 'AE1C5F94-14D2-4F38-A1E1-2620809F0027',
    'Chapter One': 'FB3F99B8-AC21-456B-8819-6D8DB0630B6C',
    'Chapter Two': '48447BAA-FC9B-46E9-AED9-A5930020DA70',
  },
  formats: [{ name: 'Fixture MultiMarkdown', id: '5E1B7C42-8D3A-4F6B-9C21-7A0E4D9B3F11' }],
  items: [
    {
      type: 'Folder',
      title: 'Part One',
      children: [
        {
          title: 'Chapter One',
          text: lines(
            `It${APOSTROPHE}s a ${QUOTE_OPEN}quoted${QUOTE_CLOSE} line ${EM_DASH} with two  spaces${ELLIPSIS}`,
            'Second paragraph.',
          ),
        },
        {
          styles: ['Code Span'],
          text: lines('Untitled first line', `Run ${codeSpan(0, 'make check')} now.`),
        },
        {
          title: 'Chapter Two',
          styles: ['Block Quote'],
          text:
            `Before the list${PARA}${LIST}` +
            listItem(1, 0, BULLET, 'First item') +
            listItem(1, 0, BULLET, 'Second item') +
            `${PLAIN}After the list${PARA}${LIST}` +
            listItem(2, 0, '1.', 'One') +
            listItem(2, 0, '2.', 'Two') +
            `${PLAIN}<$Scr_Ps::0>A quoted line${PARA}<!$Scr_Ps::0>End.`,
          children: [
            { title: 'Section A', text: 'Deep text.' },
            {
              type: 'Folder',
              title: 'Deep Folder',
              children: [{ title: 'Deepest', text: 'Bottom.' }],
            },
          ],
        },
      ],
    },
    { type: 'Folder', title: 'Part Two' },
    { title: 'Left Out', include: false, text: 'Not compiled.' },
  ],
};

/** A `<Replacements>` element: each is `[replace, with, attributes]`. */
function replacements(...entries: [string, string, string?][]): string {
  const items = entries.map(
    ([from, to, attributes]) =>
      `<Replacement${attributes ? ` ${attributes}` : ''}><Replace><![CDATA[${from}]]></Replace><With><![CDATA[${to}]]></With></Replacement>`,
  );
  return `<Replacements>${items.join('')}</Replacements>`;
}

const replacementsProject: ProjectSpec = {
  title: 'Replacements Fixture',
  metadata: { Note: 'alpha note' },
  replacements: replacements(
    ['Colour', 'color'],
    ['Teh', 'The', 'CaseSensitive="Yes"'],
    ['skip', 'SKIPPED', 'Ignore="Yes"'],
    ['<<em:$@>>', '*$@*'],
    ['alpha', 'beta'],
  ),
  formats: [
    {
      name: 'Fixture Replacements',
      id: '6F2C8D53-9E4B-4A7C-8D32-8B1F5EAC4A22',
      layoutSettings: {
        Heading: `<Prefix><![CDATA[${rtfDocument(`alpha prefix${PARA}`)}]]></Prefix>`,
      },
      replacements: replacements(
        ['beta', 'gamma'],
        ['%%proj', '<$projecttitle>'],
        [String.raw`(\d+)px`, '$1 pixels', 'RegEx="Yes"'],
        ['“', '<<'],
      ),
    },
  ],
  items: [
    {
      type: 'Folder',
      title: 'Colour Folder',
      children: [
        {
          title: 'Colour Title',
          text: lines(
            'Colour colour COLOUR.',
            'Teh teh.',
            'skip this.',
            '<<em:word>> and <<em:two words>> and <<em:>>.',
            'alpha.',
            '10px and 3PX.',
            '%%proj',
            `${QUOTE_OPEN}quoted${QUOTE_CLOSE}`,
          ),
        },
      ],
    },
    { text: lines('alpha first line', 'plain') },
  ],
};

const placeholders: ProjectSpec = {
  title: 'Placeholders Fixture',
  authors: ['Ada Lovelace'],
  formats: [{ name: 'Fixture Placeholders', id: '7A3D9E64-AF5C-4B8D-9E43-9C2A6FBD5B33' }],
  items: [
    {
      type: 'Folder',
      title: 'Part One',
      children: [
        {
          title: 'Chapter One',
          label: '4',
          status: '5',
          synopsis: 'A synopsis line',
          text: lines(
            'n: <$n>, <$n>, <$n>',
            'sn: <$n> (<$sn>, <$sn>), <$n> (<$sn>)',
            'r R l L: <$r> <$r> <$R> <$l> <$l> <$L>',
            'w W t: <$w> <$w> <$W> <$t>',
            'rst: <$w>, <$rst><$w>, <$rst_n><$n>',
            'named: <$n:fig> <$n:fig> <$n#fig> <$n:tab> <$n:figure:a> <$n:figure:b> <$n:figure:a>',
            'vars: <$title>|<$parenttitle>|<$title_no_spaces>|<$parenttitle_no_spaces>|<$level1_title>|<$level2_title>|<$position>|<$parentposition>|<$label>|<$status>|<$synopsis>|<$subDocCount>|<$descendantCount>',
            'dates: <$createdDate:yyyy-MM-dd> <$modifiedDate:yyyy-MM-dd HH:mm>',
            'user: <$forename>|<$surname>|<$initial>|<$fullname>|<$FULLNAME>|<$compilegroup>|<$draftname>|<$PROJECTTITLE>|<$abbr_title>',
            // RTF escapes each backslash: one before the first tag, two before the second.
            'escape: \\\\<$n> and \\\\\\\\<$n>',
          ),
        },
        {
          title: 'Chapter Two',
          text: 'n <$n>, pos <$position> of <$parenttitle>',
          children: [
            {
              title: 'Section A',
              text: '<$level1_title> / <$level2_title> / <$title>, pos <$position>, parent pos <$parentposition>',
            },
          ],
        },
      ],
    },
    { title: 'Loose', text: '<$parenttitle>|<$level1_title>|<$position>|<$subDocCount>' },
  ],
};

const numbering: ProjectSpec = {
  title: 'Hierarchical Numbering Fixture',
  authors: ['Ada Lovelace'],
  formats: [{ name: 'Fixture Numbering', id: '8B4EAF75-B06D-4C9E-AF54-AD3B7ACE6C44' }],
  items: [
    {
      type: 'Folder',
      title: 'Part One',
      children: [
        { title: 'Ch A', text: 'A <$hn>' },
        {
          title: 'Ch B',
          text: 'B <$hn> again <$hn>',
          children: [
            { title: 'Sec B1', text: 'B1 <$hn>' },
            { title: 'Sec B2', text: 'B2 has no tag' },
            { title: 'Sec B3', text: 'B3 <$hn>' },
          ],
        },
        { title: 'Ch C', text: 'C <$hn>' },
      ],
    },
    { type: 'Folder', title: 'Part Two', children: [{ title: 'Ch D', text: 'D <$hn>' }] },
    { title: 'Loose', text: 'Loose <$hn>' },
  ],
};

const NOTES_LAYOUTS = [
  { name: 'Everything', include: 'Titles="Yes" Synopses="Yes" Notes="Yes" Text="Yes"' },
  { name: 'Synopsis and Text', include: 'Synopses="Yes" Text="Yes"' },
  { name: 'Notes and Text', include: 'Notes="Yes" Text="Yes"' },
  { name: 'Synopsis Only', include: 'Synopses="Yes"' },
];
const NOTES_ASSIGN = {
  Heading: 'Everything',
  Section: 'Everything',
  'Synopsis and Text': 'Synopsis and Text',
  'Notes and Text': 'Notes and Text',
  'Synopsis Only': 'Synopsis Only',
};
const notesOptions = (subtitles: string, notesBefore: string) =>
  `<FormattingOptions><NotesBeforeText>${notesBefore}</NotesBeforeText><IncludeSubtitles>${subtitles}</IncludeSubtitles></FormattingOptions>`;

const notes: ProjectSpec = {
  title: 'Notes Fixture',
  authors: ['Ada Lovelace'],
  sectionTypes: ['Synopsis and Text', 'Notes and Text', 'Synopsis Only'],
  formats: [
    {
      name: 'Fixture Notes After',
      id: 'F1000000-0000-4000-8000-000000000001',
      layouts: NOTES_LAYOUTS,
      assign: NOTES_ASSIGN,
      formattingOptions: notesOptions('Yes', 'No'),
    },
    {
      name: 'Fixture Notes Before',
      id: 'F1000000-0000-4000-8000-000000000002',
      layouts: NOTES_LAYOUTS,
      assign: NOTES_ASSIGN,
      formattingOptions: notesOptions('No', 'Yes'),
    },
  ],
  items: [
    {
      type: 'Folder',
      title: 'Part One',
      synopsis: 'Part synopsis',
      notes: 'Part notes',
      children: [
        {
          title: 'Chapter A',
          synopsis: 'Syn A',
          notes: lines('Note A one', 'Note A two'),
          text: 'Body A',
        },
        {
          title: 'Chapter B',
          section: 'Synopsis and Text',
          synopsis: 'Syn B1\nSyn B2',
          text: 'Body B',
        },
        {
          title: 'Chapter C',
          section: 'Notes and Text',
          notes: `It${APOSTROPHE}s a note`,
          text: 'Body C',
        },
        {
          title: 'Chapter D',
          section: 'Synopsis Only',
          synopsis: 'Syn D',
          text: 'Body D is left out',
        },
        { title: 'Chapter E', text: 'Body E with no synopsis or notes' },
        { synopsis: 'Untitled synopsis', notes: 'Untitled notes', text: 'Untitled body' },
      ],
    },
  ],
};

export const FIXTURES: Record<string, ProjectSpec> = {
  boundaries,
  basic,
  replacements: replacementsProject,
  placeholders,
  numbering,
  tables,
  tables2,
  alignment,
  alignment2,
  notes,
  outstanding,
  links,
  spacing,
  order,
  'title-links': titleLinks,
  'raw-markup': rawMarkup,
  leftovers,
  'shortcut-links': shortcutLinks,
  followups,
  'custom-fields': customFields,
  keywords,
};

/** Fixtures that wait for Scrivener's compile: `make-fixture.ts` builds them, the tests skip them. */
export const PENDING_FIXTURES: Record<string, ProjectSpec> = { media };
