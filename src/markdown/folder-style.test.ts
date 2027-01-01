import { describe, expect, it } from 'vite-plus/test';
import { compiled, inOwnStyle, ingested, ROOT } from '../../test/ingested-folder.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { textBytes } from '../project/files.ts';
import { folderStyle } from './folder-style.ts';

/** The style that a folder of these files has. */
const styleOf = (...texts: (string | Uint8Array)[]) =>
  folderStyle(
    memoryFiles(
      texts.map((text, at) => [
        `${ROOT}/${at}.md`,
        typeof text === 'string' ? textBytes(text) : text,
      ]),
    ).promises,
    ROOT,
  );

/** What comes back of files in a project that compiles in their own style, and what the review says. */
async function back(...texts: string[]) {
  const named = Object.fromEntries(texts.map((text, at) => [`${at}.md`, text]));
  const project = await inOwnStyle(named);
  const { classification } = await ingested(project);
  return {
    texts: Object.values(await compiled(project)),
    says: classification.files.map(({ otherwise = [] }) => otherwise),
  };
}

describe('folderStyle', () => {
  /** The style of files that show nothing of one: each list has its own number, as in every file. */
  const { looksAroundCode: _, ...scriveners } = SCRIVENER_STYLE;
  const USUAL = { ...scriveners, listNumbers: 'own', tablesApart: true };

  it('gives the style of Scrivener with own numbers, for files with no list and no table', async () => {
    expect(await styleOf('# T\n\ntext\n')).toEqual(USUAL);
  });

  it('reads the marks and the indent that the most files have', async () => {
    const style = await styleOf(
      '- a\n  - b\n',
      '---\ntitle: T\n---\n- a\n\n1) b\n   - c\n',
      '* a\n* b\n* c\n* d\n    * e\n',
    );
    expect(style).toMatchObject({ listMark: '-', numberMark: ')', listIndent: 'marker' });
  });

  it('goes by the most places where no file has one style alone', async () => {
    expect(await styleOf('- a\n- b\n- c\n\n* d\n')).toMatchObject({ listMark: '-' });
  });

  it('passes over a list in a quote, and a file that is not in UTF-8', async () => {
    expect(await styleOf('> - a\n', new Uint8Array([45, 32, 255, 10]))).toEqual(USUAL);
  });

  it.each(['a **b `c`** d\n', '> - *`c`*\n', '~~`c`~~\n'])(
    'says that the marks of a look go around code, where a file shows it: %j',
    async (text) => {
      expect(await styleOf('x `y`\n', text)).toEqual({ ...USUAL, looksAroundCode: true });
    },
  );

  it.each([
    [
      '| A | B |\n| --- | --- |\n| c | d |\n',
      { tableDashes: 3, leftColons: false, dashSpaces: true },
    ],
    ['| A | B |\n|:--|--:|\n| c | d |\n', { tableDashes: 2, leftColons: true, dashSpaces: false }],
    [
      '| Name | Of |\n|------|----|\n| c | d |\n',
      { tableDashes: 'heading', leftColons: false, dashSpaces: false },
    ],
    [
      '| A     | B   |\n| ----- | --- |\n| words | d   |\n',
      { tableDashes: 'columns', leftColons: false, dashSpaces: true },
    ],
  ])('reads the dash row of %j', async (text, style) => {
    expect(await styleOf(text)).toMatchObject(style);
  });
});

describe('a compile in the style of the files', () => {
  it.each([
    '- a\n- b\n',
    '+ a\n+ b\n',
    '1) a\n2) b\n',
    '- a\n  - b\n    - c\n- d\n',
    '* a\n   * b\n',
    '- - a\n  - b\n',
    '1. a\n   - b\n     - c\n2. d\n',
    `${Array.from({ length: 10 }, (_, at) => `${at + 1}. a\n`).join('')}    - b\n`,
    '# T\n\n- a **b**\n- `c`\n\ntext\n\n1. d\n',
    '| A | B |\n| --- | --- |\n| c | d |\n\ntext\n',
    '| A | B |\n|---|:---:|\n| c | d |\n\ntext\n',
    '| Name | Of |\n|------|----|\n| c | d |\n\ntext\n',
    '| Name | Of |\n| ---- | -- |\n| c | d |\n\ntext\n',
    '| A     | Side | Mid |\n| ----- | ---: | :-: |\n| words |    d |  e  |\n|       |    f | gh  |\n\ntext\n',
    '| A                       | B   |\n|-------------------------|-----|\n| [l](https://a.example/) | `c` |\n\ntext\n',
    '| A | B |\n| --- | --- |\n| c \\| d | `e \\| f` |\n\ntext\n',
    '| 名前 | Bcd |\n| ---- | --- |\n| 太   | d   |\n| 🎉   | e   |\n\ntext\n',
    '| 名前 | B |\n|------|---|\n| 太 | d |\n\ntext\n',
    '- \\--\n- b\n',
    '| A   |\n| --- |\n| b   |\n\n| Cde  |\n| ---- |\n| four |\n\ntext\n',
  ])('gives back %j', async (text) => {
    expect(await back(text)).toEqual({ texts: [text], says: [[]] });
  });

  it('names the files that have another style', async () => {
    const own = '- a\n  - b\n';
    const { texts, says } = await back(own, own, '* a\n    * b\n');
    expect(texts).toEqual([own, own, own]);
    expect(says).toEqual([
      [],
      [],
      ['The compile writes the mark or the indent of 2 list lines otherwise, the first on line 1.'],
    ]);
  });

  it.each([
    [
      '| A | B |\n| --- | --- |\n| c | |\n\ntext\n',
      '1 table row with other spaces or dashes, the first on line 3',
    ],
    [
      '| A | B |\n| --- | :-: |\n| `a\\|b` | x |\n\ntext\n',
      '1 table row with other spaces or dashes, the first on line 2',
    ],
    [
      '| A | B |\n| --- | --- |\n| c | d|\n\ntext\n',
      '1 table row with other spaces or dashes, the first on line 3',
    ],
  ])('names the change of %j', async (text, change) => {
    const { texts, says } = await back(text);
    expect(texts).not.toEqual([text]);
    expect(says).toEqual([[`The compile writes ${change}.`]]);
  });

  it.each([
    ['a no-break space', '\u00a0c'],
    ['an ideographic space', '\u3000c'],
    ['an ideographic space alone', '\u3000'],
  ])('names the row of a cell that starts with %s', async (_, words) => {
    const text = `| A | B |\n| --- | --- |\n| ${words} | d |\n\ntext\n`;
    const { texts, says } = await back(text);
    expect(texts).toEqual([text.replace(words, words.trim())]);
    expect(says).toEqual([
      [
        'The compile takes away the white space at the start of a cell in 1 table row, the first on line 3.',
      ],
    ]);
  });

  it.each([
    ['- a\n\n  > more\n\n* b\n', '- x\n- y\n'],
    ['* a\n\n  > more\n\n- b\n', '* x\n* y\n'],
    ['1. a\n\n   > more\n\n1) b\n', '1. x\n2. y\n'],
  ])('keeps two lists apart in %j, where most files write %j', async (text, usual) => {
    expect(await back(text, usual, usual)).toEqual({
      texts: [text, usual, usual],
      says: [[], [], []],
    });
  });

  it('makes no dividing line of an item of dashes', async () => {
    const usual = '- x\n- y\n';
    const { texts, says } = await back('* --\n* b\n', usual, usual);
    expect(texts[0]).toBe('- \\--\n- b\n');
    expect(says[0]).toHaveLength(1);
  });

  it('makes no heading of the item over an empty one', async () => {
    const { texts } = await back('- a\n\n  -\n  - b\n');
    expect(texts).toEqual(['- a\n\n  - \n  - b\n']);
  });

  it('names a table whose rows stand in no line with its columns', async () => {
    const lined = '| A    |\n| ---- |\n| four |\n\ntext\n';
    const { texts, says } = await back(lined, lined, '| A    |\n| ---- |\n| four|\n\ntext\n');
    expect(texts).toEqual([lined, lined, lined]);
    expect(says[2]).toEqual([
      'The compile writes 1 table row with other spaces or dashes, the first on line 3.',
    ]);
  });
});
