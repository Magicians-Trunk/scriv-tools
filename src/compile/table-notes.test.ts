import { describe, expect, it } from 'vite-plus/test';
import { holding } from '../../test/held-text.ts';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { compiled, modelOf } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import {
  annotation,
  footnote,
  link,
  PARA,
  PLAIN,
  preserved,
  table,
} from '../../test/rtf-builder.ts';
import type { Cell } from '../../test/rtf-builder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

/** A text with a table between two paragraphs. */
const between = (rows: Cell[][]) => `One.${PARA}${table(rows)}${PLAIN}Two.`;

/** A table with `text` in its cell in the middle row, at the right. */
const around = (text: string) =>
  between([
    [{ text: 'h1' }, { text: 'h2' }],
    [{ text: 'low' }, { text }],
    [{ text: 'last' }, { text: 'end' }],
  ]);

/** The paragraphs of the item of `a.md`. */
async function held(project: Blank) {
  const model = await modelOf(project, 'GitHub');
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  return readParagraphs(model.project, await model.documents.promises.text(id));
}

/** The notes of the item of `a.md`, each with the words before it in its paragraph. */
const notesIn = async (project: Blank) =>
  (await held(project)).flatMap(({ text }) =>
    text.flatMap(({ note, text: words }, at) =>
      note === undefined
        ? []
        : [
            {
              note,
              words,
              before: text
                .slice(0, at)
                .flatMap((piece) => (piece.note ? [] : [piece.text]))
                .join(''),
            },
          ],
    ),
  );

/** How the lines of each paragraph of the tables line up, by its words. */
const sidesIn = async (project: Blank) =>
  Object.fromEntries(
    (await held(project)).flatMap(({ cell, text, alignment }) =>
      cell ? [[text.map((piece) => piece.text).join(''), alignment ?? 'left']] : [],
    ),
  );

/** A file with the alignment of its columns, each as `:-----` says it. */
const aligned = (markdown: string, ...sides: string[]) =>
  markdown.replace(/^\|(?: :?-+:? \|)+$/m, `| ${sides.join(' | ')} |`);

const EDITS: [string, (markdown: string) => string][] = [
  ['a word of another row', (text) => text.replace('last', 'final')],
  ['a word of its row', (text) => text.replace('low', 'high')],
  ['a new alignment', (text) => aligned(text, ':-----', '-----:')],
  ['a new row', (text) => text.replace('| end |', '| end |\n| r | s |')],
  ['a row that goes', (text) => text.replace('| last | end |\n', '')],
];

const NOTES: [string, string, { note: string; words: string; before: string }][] = [
  ['a footnote', `ab${footnote('foot')} y`, { note: 'footnote', words: 'foot', before: 'ab' }],
  [
    'an annotation',
    `ab${annotation('hidden')} y`,
    { note: 'annotation', words: 'hidden', before: 'ab' },
  ],
  [
    'preserved text',
    `ab ${preserved('kept **x**')} y`,
    { note: 'preserved', words: 'kept **x**', before: 'ab ' },
  ],
];

describe.each(COMMANDS)('$command: a table with a note in a cell', ({ run }) => {
  it.each(
    NOTES.flatMap(([name, text, note]) =>
      EDITS.map(([edit, change]) => ({ name, text, note, edit, change })),
    ),
  )('takes in $edit, and keeps $name', async ({ text, note, change }) => {
    const project = await holding(around(text));
    const was = (await compiled(project))['a.md']!;
    const now = change(was);
    expect(now).not.toBe(was);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await notesIn(project)).toEqual([note]);
  });

  it.each([
    ['before it', 'ab y', 'new ab y', 'new ab'],
    ['after it', 'ab y', 'ab z', 'ab'],
    ['on both sides, but for one', 'ab y', 'b yes', 'b'],
  ])('keeps an annotation with new words %s', async (_, was, now, before) => {
    const project = await holding(around(`ab${annotation('hidden')} y`));
    const file = (await compiled(project))['a.md']!.replace(was, now);
    const { files, leftOut } = await run(project, { 'a.md': file });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': file }, leftOut: [] });
    expect(await notesIn(project)).toEqual([{ note: 'annotation', words: 'hidden', before }]);
  });

  it.each([
    ['at the start', `${annotation('hidden')}ab`, ''],
    ['at the end', `ab${annotation('hidden')}`, 'new'],
  ])('keeps an annotation %s of a cell whose words all change', async (_, text, before) => {
    const project = await holding(around(text));
    const file = (await compiled(project))['a.md']!.replace('| ab |', '| new |');
    const { files, leftOut } = await run(project, { 'a.md': file });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': file }, leftOut: [] });
    expect(await notesIn(project)).toEqual([{ note: 'annotation', words: 'hidden', before }]);
  });

  it.each([
    [
      'the words on both sides of an annotation',
      `ab${annotation('hidden')}cd`,
      '| abcd |',
      '| xyz |',
      'the words on both sides',
    ],
    [
      'an annotation with its row',
      `ab${annotation('hidden')}cd`,
      '| low | abcd |\n',
      '',
      'removes a footnote or annotation',
    ],
    ['preserved text', `ab ${preserved('kept')} y`, 'kept', 'mine', 'Preserve Formatting'],
  ])('leaves out a change to %s, and says why', async (_, text, was, now, why) => {
    const project = await holding(around(text));
    const files = await compiled(project);
    const file = files['a.md']!;
    expect(file).toContain(was);
    const result = await run(project, { 'a.md': file.replace(was, now) });
    expect(result.files).toEqual(files);
    expect(new Set(result.leftOut).size).toBe(1);
    expect(result.leftOut[0]).toContain(why);
  });

  it('keeps an annotation beside a footnote, each in its turn', async () => {
    const texts = [
      `ab${annotation('hidden')}${footnote('foot')} y`,
      `ab${footnote('foot')}${annotation('hidden')} y`,
    ];
    for (const text of texts) {
      const project = await holding(around(text));
      const before = await notesIn(project);
      const file = (await compiled(project))['a.md']!.replace(' y |', ' z |');
      const { files, leftOut } = await run(project, { 'a.md': file });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': file }, leftOut: [] });
      expect(await notesIn(project)).toEqual(before);
    }
  });

  it('keeps a paragraph that holds an annotation alone', async () => {
    const project = await holding(
      `One.${PARA}${annotation('hidden')}${PARA}Two ${link('https://example.com', 'here')}.`,
    );
    const file = (await compiled(project))['a.md']!.replace('One', 'New').replace('Two', 'Then');
    const { files, leftOut } = await run(project, { 'a.md': file });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': file }, leftOut: [] });
    expect(await notesIn(project)).toEqual([{ note: 'annotation', words: 'hidden', before: '' }]);
  });
});

describe.each(COMMANDS)('$command: a new alignment of a column', ({ run }) => {
  it('changes the paragraphs that lined up as the column did, and no other', async () => {
    const project = await holding(
      between([
        [{ text: 'h1' }, { text: 'h2', align: 'qc' }],
        [{ text: `p1${PARA}p2` }, { text: 'c', align: 'qc' }],
        [{ text: 'mine', align: 'qr' }, { text: 'l' }],
        [{ text: 'just', align: 'qj' }, { text: '' }],
      ]),
    );
    const was = (await compiled(project))['a.md']!;
    const { leftOut } = await run(project, { 'a.md': aligned(was, ':-----:', '-----:') });
    expect(leftOut).toEqual([]);
    expect(await sidesIn(project)).toEqual({
      h1: 'center',
      p1: 'center',
      p2: 'center',
      mine: 'right',
      just: 'justified',
      h2: 'right',
      c: 'right',
      l: 'left',
      '': 'left',
    });
  });

  it('keeps a merged cell with an alignment of its own', async () => {
    const project = await holding(
      between([
        [{ text: 'h1' }, { text: 'h2' }],
        [{ text: 'span', align: 'qc', merge: 'first' }, { merge: 'rest' }],
        [{ text: 'l1' }, { text: 'l2' }],
      ]),
    );
    const was = (await compiled(project))['a.md']!;
    const { leftOut } = await run(project, { 'a.md': aligned(was, '-----:', ':-----') });
    expect(leftOut).toEqual([]);
    expect(await sidesIn(project)).toMatchObject({ h1: 'right', span: 'center', l1: 'right' });
  });
});
