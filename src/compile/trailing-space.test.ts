import { describe, expect, it } from 'vite-plus/test';
import { bareSections, changedBack } from '../../test/changed-back.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { include } from '../../test/compile-project.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import {
  annotation,
  BULLET,
  footnote,
  link,
  LIST,
  listItem,
  PARA,
  PLAIN,
  table,
} from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from './compile.ts';
import type { ProjectOptions } from './project-options.ts';
import type { Scrformat } from './scrformat.ts';

/** Turns Remove trailing whitespace from documents on. */
function trims(options: ProjectOptions): void {
  options.removeTrailingWhitespace = true;
  options.removeFootnotes = false;
}

/** A title and the text in each section, with nothing of the layout's around them. */
function titled(format: Scrformat): void {
  bareSections(format);
  for (const layout of format.sectionLayouts) {
    layout.include = { titles: true, text: true };
  }
}

/** The same, with text after each run of the Heading 1 style. */
function suffixed(format: Scrformat): void {
  titled(format);
  format.styles!.find(({ name }) => name === 'Heading 1')!.suffix = '!';
}

/** Compiles items, with the option on or off. */
const compiled = async (
  items: ItemSpec[],
  setOptions: (options: ProjectOptions) => void,
  format = titled,
) =>
  await compileModel(
    await readModel(
      await fixtureProject({
        items,
        format,
        compile: ({ projectSettings }) => setOptions(projectSettings.options),
      }),
    ),
  );

/** Compiles one text before a second item, with the option on. */
async function trimmed(text: string, item: Partial<ItemSpec> = {}) {
  const end = '\n\n# Beta\n\nafter';
  const output = await compiled(
    [
      { id: 'A', title: 'Alpha', text, ...item },
      { id: 'B', title: 'Beta', text: 'after' },
    ],
    trims,
  );
  expect(output.endsWith(end)).toBe(true);
  return output.slice('# Alpha\n\n'.length, -end.length);
}

/** A table of one column, with the text of each cell. */
const cells = (...texts: string[]) => `${table(texts.map((text) => [{ text }]))}${PLAIN}`;

/** An embedded picture that shows at its own size. */
const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename shot}\picw1\pich1\pngblip 89504e47}}`;

const EMPTY = `${PARA}${PARA}  ${PARA}`;

describe('Remove trailing whitespace from documents', () => {
  it('leaves only the separator after a text that ends in empty lines', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `one${PARA}${PARA}two  ${EMPTY}` },
      { id: 'B', title: 'Beta', text: 'after' },
    ];
    expect(await compiled(items, () => undefined)).toContain('two  \n\n');
    expect(await compiled(items, trims)).toBe('# Alpha\n\none\n\ntwo\n\n# Beta\n\nafter');
  });

  it.each<[string, string, string, Partial<ItemSpec>?]>([
    ['the words of the last line, whose spaces go', `one \t${PARA}`, 'one'],
    ['the empty lines and spaces inside it', `  one${PARA}${PARA}  two`, '  one\n\n  two'],
    ['the words before an annotation that goes', `one ${annotation('note')}${EMPTY}`, 'one'],
    ['a list', `${LIST}${listItem(1, 0, BULLET, 'a')}${PLAIN}${EMPTY}`, '* a'],
    [
      'a table',
      `${table([[{ text: 'a' }], [{ text: 'b' }]])}${PLAIN}${EMPTY}`,
      '| a |\n| :----- |\n| b |',
    ],
    [
      'a style that ends in the empty lines',
      `<$Scr_Ps::0>one${PARA}${PARA}<!$Scr_Ps::0>${PARA}`,
      '# one',
      { styles: [STYLES.heading] },
    ],
    [
      'no style that is only in the empty lines',
      `one${PARA}<$Scr_Ps::0>  <!$Scr_Ps::0>${PARA}`,
      'one',
      { styles: [STYLES.heading] },
    ],
  ])('keeps %s', async (_, text, written, item) => {
    expect(await trimmed(text, item)).toBe(written);
  });

  it('keeps a footnote at the end', async () => {
    const text = `one ${footnote('note')}  ${EMPTY}`;
    const output = await compiled([{ id: 'A', title: 'Alpha', text }], trims);
    expect(output).toBe('# Alpha\n\none [^cf1]\n\n[^cf1]: note');
  });

  it.each(['Off', '0', ''])('keeps the empty lines where the file holds "%s"', async (off) => {
    const set = { 'CompileSettings/ProjectSettings/Options/RemoveTrailingWhitespace': off };
    expect((await compileOn({ text: `one  ${PARA}`, set })).text).toContain('one  ');
  });

  it.each([
    ['ends in empty lines', `two  ${EMPTY}`, 'one two'],
    ['holds only whitespace', EMPTY, 'one'],
    ['ends a style in its empty lines', `<$Scr_Ps::0>two${PARA}${PARA}<!$Scr_Ps::0>`, 'one # two'],
  ])('trims a text that ends in an included document that %s', async (_, text, written) => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `one ${include('B')}${EMPTY}` },
      { id: 'B', title: 'Beta', text, include: false, styles: [STYLES.heading] },
      { id: 'C', title: 'Gamma', text: 'after' },
    ];
    const output = await compiled(items, trims);
    expect(output).toBe(`# Alpha\n\n${written}\n\n# Gamma\n\nafter`);
  });

  it.each<[string, string, string]>([
    ['its spaces', `two  ${EMPTY}`, 'one two.'],
    ['its last cell', `two${PARA}${cells('a', 'b')}`, 'one two\na\nb.'],
    ['the text of a table alone, which joins the text before it', cells('a', 'b'), 'one a\nb.'],
  ])('puts the text after an include right after %s', async (_, text, written) => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `one ${include('B')}.` },
      { id: 'B', title: 'Beta', text, include: false },
    ];
    const output = await compiled(items, (options) => {
      trims(options);
      options.convertTablesAndListsToMmd = false;
    });
    expect(output).toBe(`# Alpha\n\n${written}`);
  });

  it('puts the text after an included table that it converts in the last cell', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `${include('B')}after` },
      { id: 'B', title: 'Beta', text: `two${PARA}${cells('a', 'b')}`, include: false },
    ];
    expect(await compiled(items, trims)).toMatch(/\| bafter \|$/);
    expect(await compiled(items, () => undefined)).toMatch(/\| b \|\n+after$/);
  });

  it('keeps the end of a paragraph style out of the last cell of an included table', async () => {
    const items: ItemSpec[] = [
      {
        id: 'A',
        title: 'Alpha',
        text: `<$Scr_Ps::0>x${PARA}${include('B')}after<!$Scr_Ps::0>${PARA}last`,
        styles: [STYLES.heading],
      },
      { id: 'B', title: 'Beta', text: `two${PARA}${cells('a', 'b')}`, include: false },
    ];
    expect(await compiled(items, trims, suffixed)).toMatch(/two\n\n.*\n.*\n\| bafter \|!\n\nlast$/);
  });

  it('writes a picture that is all of its paragraph as a reference', async () => {
    const alone = `one${PARA}${PICTURE}`;
    const reference = 'one\n![][shot]\n\n[shot]: shot.png';
    expect(await compiled([{ id: 'A', title: 'Alpha', text: `${alone} ` }], trims)).toBe(
      `# Alpha\n\n${reference}`,
    );
    expect(await compiled([{ id: 'A', title: 'Alpha', text: alone }], () => undefined)).toBe(
      `# Alpha\n\n${reference}`,
    );
    const inPlace = '![shot.png](shot.png)';
    const inLine = `one ${PICTURE} `;
    expect(await compiled([{ id: 'A', title: 'Alpha', text: inLine }], trims)).toContain(
      `one ${inPlace}`,
    );
    const { text } = await compileOn({
      topLevel: [{ id: 'B', title: 'Beta', text: alone, section: 'T-HEADING' }],
      text: 'after',
      format: ({ sectionLayouts }) => {
        const own = sectionLayouts.find(({ name }) => name === 'Text Section')!;
        own.titles = { prefix: { text: '<$include:Beta> ' } };
      },
      compile: ({ projectSettings }) => trims(projectSettings.options),
    });
    expect(text).toContain(`${inPlace} First`);
  });

  it('closes a style of an included document that ends in its empty lines', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: include('B') },
      {
        id: 'B',
        title: 'Beta',
        text: `<$Scr_Ps::0>two${PARA}${PARA}<!$Scr_Ps::0>`,
        include: false,
        styles: [STYLES.heading],
      },
    ];
    const project = await fixtureProject({
      items,
      format: suffixed,
      compile: ({ projectSettings }) => trims(projectSettings.options),
    });
    expect(await compileModel(await readModel(project))).toContain('two!');
  });

  it.each<[string, string, string, string]>([
    ['two', `one${PARA}<$Scr_Ps::0>${PARA}${PARA}<!$Scr_Ps::0>`, 'one', STYLES.heading],
    ['four', `one${PARA}<$Scr_Ps::0>  ${EMPTY}<!$Scr_Ps::0>${PARA}`, 'one', STYLES.heading],
    ['all', `<$Scr_Ps::0>${PARA}${PARA}<!$Scr_Ps::0>`, '', STYLES.heading],
    [
      'two, with a style from the last line before them',
      `<$Scr_Ps::0>one${PARA}${PARA}<!$Scr_Ps::0><$Scr_Ps::0>${PARA}${PARA}<!$Scr_Ps::0>`,
      '# one!',
      STYLES.heading,
    ],
    [
      'two, of a character style',
      `one${PARA}<$Scr_Cs::0> ${PARA} <!$Scr_Cs::0>${PARA}`,
      'one',
      STYLES.codeSpan,
    ],
  ])('writes nothing of a style over %s empty lines alone', async (_, text, written, style) => {
    const own: ItemSpec = { id: 'A', title: 'Alpha', text, styles: [style] };
    const beside: ItemSpec = { id: 'B', title: 'Beta', text: 'after' };
    const within: ItemSpec = { id: 'C', title: 'Gamma', text: include('A') };
    const ends = written === '' ? '' : `${written}\n\n`;
    expect(await compiled([own, beside], trims, suffixed)).toBe(
      `# Alpha\n\n${ends}# Beta\n\nafter`,
    );
    expect(await compiled([{ ...own, include: false }, within, beside], trims, suffixed)).toBe(
      `# Gamma\n\n${ends}# Beta\n\nafter`,
    );
  });

  it('keeps the marker of an empty item at the end of a list, without its spaces', async () => {
    const items = `${LIST}${listItem(1, 0, BULLET, 'one')}${listItem(1, 0, BULLET, '  ')}`;
    expect(await trimmed(`${items}${PLAIN}  ${PARA}`)).toBe('* one\n* ');
  });

  it('writes a document of whitespace alone as one with no text', async () => {
    const beside: ItemSpec = { id: 'B', title: 'Beta', text: 'after' };
    const blank = await compiled([{ id: 'A', title: 'Alpha', text: EMPTY }, beside], trims);
    expect(blank).toBe(await compiled([{ id: 'A', title: 'Alpha', text: '' }, beside], trims));
  });

  it('leaves the end of the notes as it is', async () => {
    const items: ItemSpec[] = [{ id: 'A', title: 'Alpha', text: 'one  ', notes: 'aside  ' }];
    const model = await readModel(
      await fixtureProject({
        items,
        format: (format) => {
          bareSections(format);
          for (const layout of format.sectionLayouts) {
            layout.include = { titles: true, notes: true, text: true };
          }
        },
        compile: ({ projectSettings }) => trims(projectSettings.options),
      }),
    );
    const output = await compileModel(model);
    expect(output).toContain('aside  ');
    expect(output).not.toContain('one  ');
  });

  it('ends a style that goes on over a table with its last row', async () => {
    const grid = `${table([[{ text: 'a' }], [{ text: 'b' }]])}${PLAIN}`;
    const text = `<$Scr_Ps::0>one${PARA}${grid}${PARA}<!$Scr_Ps::0>`;
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text, styles: [STYLES.heading] },
      { id: 'B', title: 'Beta', text: 'after' },
    ];
    expect(await compiled(items, trims, suffixed)).toContain('| b |!\n\n# Beta');
  });

  // Each row: the text, the words that change, what they become, and the lines of the project then.
  it.each<[string, string, [string, string], string[]]>([
    ['an edit of the last line', `one${PARA}two  `, ['two', 'three'], ['one', 'three  ']],
    [
      'an edit of the last line before empty lines',
      `one${PARA}two  ${EMPTY}`,
      ['two', 'three'],
      ['one', 'three  ', '', '  '],
    ],
    ['a new last paragraph', `one${EMPTY}`, ['one', 'one\n\ntwo'], ['one', '', 'two']],
    [
      'a new last paragraph after spaces',
      `one${PARA}two \t`,
      ['two', 'two\n\nthree'],
      ['one', 'two', '', 'three \t'],
    ],
    [
      'an edit and a new last paragraph',
      `one${PARA}two  `,
      ['two', 'four\n\nthree'],
      ['one', 'four', '', 'three  '],
    ],
    [
      'an edit before a space of another style',
      `one${PARA}two <$Scr_Cs::0>  <!$Scr_Cs::0>`,
      ['two', 'three'],
      ['one', 'three   '],
    ],
    [
      'an edit before a link that ends in a space',
      `one${PARA}two ${link('https://example.com', 'here ')}`,
      ['two', 'three'],
      ['one', 'three here '],
    ],
    ['a last paragraph that goes', `one${PARA}${PARA}two  `, ['\n\ntwo', ''], ['one']],
    ['an edit of another line', `one${PARA}${PARA}two  `, ['one', 'four'], ['four', '', 'two  ']],
  ])('brings %s back, with the spaces that the compile cut', async (_, text, change, lines) => {
    const back = await changedBack({ text, styles: [STYLES.codeSpan] }, change, trims);
    expect(back.reasons).toEqual([]);
    expect(
      back.paragraphs.map(({ text: held }) => held.map((piece) => piece.text).join('')),
    ).toEqual(lines);
  });
});
