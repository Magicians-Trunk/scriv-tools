/** The table fixtures: tables, tables2, alignment and alignment2, one document per case. */
import type { ItemSpec } from './binder-items.ts';
import type { ProjectSpec } from './project-builder.ts';
import { PARA, PLAIN, codeSpan, table } from './rtf-builder.ts';
import type { Cell } from './rtf-builder.ts';

/** A table between a line of text and a line of more, as most table fixtures have it. */
const between = (rows: Cell[][]) => `Text${PARA}${table(rows)}${PLAIN}More`;

/** A project of a simple and a merged table, and their alignment. */
export const tables: ProjectSpec = {
  title: 'Tables Fixture',
  searchIndex: true,
  itemIds: {
    'Merged Table': '7ED59AE4-255A-4726-9051-B4BE5995D5A2',
  },
  formats: [{ name: 'Fixture Tables', id: '9C5FB086-C17E-4DAF-B065-BE4C8BDF7D55' }],
  items: [
    {
      type: 'Folder',
      title: 'Tables',
      children: [
        {
          title: 'Simple Table',
          styles: ['Code Span'],
          text: `Before the table${PARA}${table(
            [
              [{ text: 'Name' }, { text: 'Value', align: 'qc' }, { text: 'Notes', align: 'qr' }],
              [{ text: 'alpha' }, { text: codeSpan(0, 'x = 1') }, { text: '' }],
              [{ text: 'beta' }, { text: '2' }, { text: 'two  spaces' }],
            ],
            2880,
          )}${PLAIN}After the table`,
        },
        {
          title: 'Merged Table',
          styles: ['Caption'],
          text: `Intro${PARA}${table(
            [
              [{ text: 'Merged header', align: 'qc', merge: 'first' }, { merge: 'rest' }],
              [{ text: 'left' }, { text: 'right' }],
            ],
            2880,
          )}${PLAIN}<$Scr_Ps::0>Table caption${PARA}<!$Scr_Ps::0>Closing line`,
        },
      ],
    },
  ],
};

/** A table of cells named by text, each row a list of `[text, alignment]`. */
const grid = (...rows: [string, Cell['align']?][][]) =>
  table(rows.map((row) => row.map(([text, align]) => (align ? { text, align } : { text }))));

/** One document per case, each a table alone. */
const cases = (entries: [string, string][]): ItemSpec[] => [
  {
    type: 'Folder',
    title: 'Alignment',
    children: entries.map(([title, text]) => ({ title, text: text + PLAIN })),
  },
];

/** A project of more table shapes: four columns, one column, merges, a table alone, a caption. */
export const tables2: ProjectSpec = {
  title: 'More Tables Fixture',
  formats: [{ name: 'Fixture More Tables', id: 'AD60C197-D28F-4EB0-A176-CF5D9CE08E66' }],
  items: [
    {
      type: 'Folder',
      title: 'More Tables',
      children: [
        {
          title: 'Four Columns',
          text: between([
            [{ text: 'H1' }, { text: 'H2' }, { text: 'H3' }, { text: 'H4' }],
            [{ text: 'a1' }, { text: 'a2' }, { text: 'a3' }, { text: 'a4' }],
            [{ text: 'b1' }, { text: 'b2' }, { text: 'b3' }, { text: 'b4' }],
          ]),
        },
        {
          title: 'One Column',
          text: between([[{ text: 'Only' }], [{ text: 'x' }], [{ text: 'y' }]]),
        },
        {
          title: 'Body Merge',
          text: between([
            [{ text: 'Head A' }, { text: 'Head B' }],
            [{ text: 'Spans both', merge: 'first' }, { merge: 'rest' }],
            [{ text: 'c1' }, { text: 'c2' }],
          ]),
        },
        {
          title: 'Header Merge',
          text: between([
            [
              { text: 'Wide', align: 'qc', merge: 'first' },
              { merge: 'rest' },
              { text: 'Third', align: 'qr' },
            ],
            [{ text: 'r1', align: 'qc' }, { text: 'r2' }, { text: 'r3', align: 'qr' }],
            [{ text: 's1' }, { text: 's2' }, { text: 's3' }],
          ]),
        },
        { title: 'Alone', text: grid([['Solo'], ['Table']], [['1'], ['2']]) + PLAIN },
        {
          title: 'Caption Above',
          styles: ['Caption'],
          text: `Text${PARA}<$Scr_Ps::0>Caption first${PARA}<!$Scr_Ps::0>${grid([['Solo'], ['Table']], [['1'], ['2']])}${PLAIN}More`,
        },
      ],
    },
  ],
};

/** A project of one table per mix of column alignments, header against body. */
export const alignment: ProjectSpec = {
  title: 'Alignment Fixture',
  itemIds: { 'Merged L over L L': 'DD274947-1376-4636-BEFA-87284C44E782' },
  formats: [{ name: 'Fixture Alignment', id: 'BE71D2A8-E39F-4FC1-B287-DF6EADF19F77' }],
  items: cases([
    ['One C over L', grid([['H', 'qc']], [['a']], [['b']])],
    ['One R over L', grid([['H', 'qr']], [['a']], [['b']])],
    ['One L over C', grid([['H']], [['a', 'qc']], [['b', 'qc']])],
    ['One L over R', grid([['H']], [['a', 'qr']], [['b', 'qr']])],
    [
      'Two C over L',
      grid(
        [
          ['H1', 'qc'],
          ['H2', 'qc'],
        ],
        [['a1'], ['a2']],
        [['b1'], ['b2']],
      ),
    ],
    [
      'Two R over L',
      grid(
        [
          ['H1', 'qr'],
          ['H2', 'qr'],
        ],
        [['a1'], ['a2']],
        [['b1'], ['b2']],
      ),
    ],
    [
      'Three L C R over L',
      grid(
        [['H1'], ['H2', 'qc'], ['H3', 'qr']],
        [['a1'], ['a2'], ['a3']],
        [['b1'], ['b2'], ['b3']],
      ),
    ],
    [
      'Three R C L over L',
      grid(
        [['H1', 'qr'], ['H2', 'qc'], ['H3']],
        [['a1'], ['a2'], ['a3']],
        [['b1'], ['b2'], ['b3']],
      ),
    ],
    [
      'Three R R R over L',
      grid(
        [
          ['H1', 'qr'],
          ['H2', 'qr'],
          ['H3', 'qr'],
        ],
        [['a1'], ['a2'], ['a3']],
      ),
    ],
    [
      'Mixed body',
      grid(
        [
          ['H1', 'qc'],
          ['H2', 'qc'],
        ],
        [['a1', 'qc'], ['a2']],
        [['b1'], ['b2', 'qc']],
        [
          ['c1', 'qr'],
          ['c2', 'qr'],
        ],
      ),
    ],
    [
      'Empty and spaced',
      grid(
        [['H1'], ['H2', 'qc'], ['H3', 'qr']],
        [['a1'], [''], ['']],
        [['b1'], ['two  sp'], ['x y']],
      ),
    ],
    [
      'Merged C over L L',
      table([
        [{ text: 'Wide', align: 'qc', merge: 'first' }, { merge: 'rest' }],
        [{ text: 'l1' }, { text: 'r1' }],
        [{ text: 'l2' }, { text: 'r2' }],
      ]),
    ],
    [
      'Merged L over L L',
      table([
        [{ text: 'Wide', merge: 'first' }, { merge: 'rest' }],
        [{ text: 'l1' }, { text: 'r1' }],
      ]),
    ],
  ]),
};

/** A header row aligned right in the given columns, over one row aligned left. */
function rightAt(columns: number, ...right: number[]): string {
  const header = Array.from({ length: columns }, (_, n): [string, Cell['align']?] => [
    `H${n + 1}`,
    right.includes(n) ? 'qr' : undefined,
  ]);
  return grid(
    header,
    Array.from({ length: columns }, (_, n): [string] => [`a${n + 1}`]),
  );
}

/** A project of wider tables, right and centered at chosen columns. */
export const alignment2: ProjectSpec = {
  title: 'Alignment Two Fixture',
  formats: [{ name: 'Fixture Alignment Two', id: 'CF82E3B9-F4A0-40D2-C398-E07FBE020A88' }],
  items: cases([
    ['Five R', rightAt(5, 0, 1, 2, 3, 4)],
    [
      'Five C',
      grid(
        [1, 2, 3, 4, 5].map((n): [string, Cell['align']] => [`H${n}`, 'qc']),
        [1, 2, 3, 4, 5].map((n): [string] => [`a${n}`]),
      ),
    ],
    ['Four R at 2 3', rightAt(4, 2, 3)],
    ['Four R at 1 3', rightAt(4, 1, 3)],
    ['Four R at 0 3', rightAt(4, 0, 3)],
    ['Four R at 1 2', rightAt(4, 1, 2)],
    ['Four R at 3', rightAt(4, 3)],
    ['Four R at 2', rightAt(4, 2)],
    ['Four R at 0 1 2', rightAt(4, 0, 1, 2)],
    ['Six R at 1 2 3 4 5', rightAt(6, 1, 2, 3, 4, 5)],
  ]),
};
