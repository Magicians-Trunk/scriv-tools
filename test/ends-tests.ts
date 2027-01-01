/** The tests of the table of ends, for one kind of project. */
import { describe, expect, it } from 'vite-plus/test';
import { wrapped } from './ingest-again.ts';
import { blank, compiled, fromFolder, ingested } from './ingested-folder.ts';

/** What can end an item's own text, by its kind. */
const TAILS = {
  text: ['x', 'x y', '**x**', 'x\n\ny', 'x\ny', '`x`', '[x](https://example.com)', 'x\\'],
  lists: [
    '* a',
    '* a\n* b',
    '1. a\n2. b',
    '* [ ] a',
    '* a\n\n* b',
    '* a\n\n    b',
    '* a\n\n    * b',
  ],
  emptyItems: ['* ', '* a\n* ', '1. a\n2. ', '* a\n\n* ', '* a\n* \n* b', '*', '* a\n*'],
  nestedLists: ['* a\n    * b', '1. a\n    * b', '* a\n    * b\n    * ', '* a\n    * b\n* c'],
  quotes: ['> a', '> a\n> \n> b', '> a\n> b', '> * a', '> > a', 'x\n\n> a'],
  code: ['```\na\n```', '```js\na\n```', '    a'],
  alerts: ['> [!NOTE]\n> a', '> [!TIP]\n> a\n> \n> b'],
  tables: ['| a | b |\n| :----- | :----- |\n| c | d |'],
  raw: [
    '<b>\nx\n</b>',
    '<!-- x -->',
    '---',
    '![a](https://example.com/p.png)',
    '[b]: https://example.com',
  ],
  titles: ['# A', '# A\n\nx', '# A\n\n* a\n\n# B\n\ny', '# A\n\nx\n\n# B\n\n<!-- c -->'],
  closeTitles: [
    '# A\n\nx\n# B\n\ny',
    '# A\n\n* a\n# B\n\ny',
    '# A\n\n<!-- c -->\n# B\n\ny',
    '# A\n\n<!-- c -->  \n# B\n\ny',
    '# A\n\nx\n\n\n\n# B\n\ny',
    '# A\n# B\n\ny',
  ],
};

/** The footnotes under an own text that refers to them. */
const NOTED: readonly [own: string, notes: string][] = [
  ['x[^cf1]', '[^cf1]: n'],
  ['x[^cf1] y[^cf2]', '[^cf1]: n\n\n[^cf2]: m'],
  ['x[^cf1] y[^cf2]', '[^cf1]: n \n\n[^cf2]:   m'],
  ['* a[^cf1]\n* ', '[^cf1]: n'],
  ['* a[^cf1]\n* b', '[^cf1]: n'],
  ['> a[^cf1]', '[^cf1]: n'],
  ['x[^cf1]\n\n<b>\nx\n</b>', '[^cf1]: n'],
  ['x[^cf1]', '[^cf1]: n\n\n    m'],
  ['x[^cf1]', '[^cf1]: n\n\n    * a'],
  ['x', '[^cf1]: n'],
  ['# A\n\nx[^cf1]\n\n# B\n\ny', '[^cf1]: n'],
  ['# A\n\n* x[^cf1]\n\n# B\n\ny[^cf2]', '[^cf1]: n\n\n[^cf2]: m'],
];

/** The own texts of two sections of a file, each of which a layout can write its text after. */
const SECTIONED: readonly [first: string, second: string][] = [
  ['# A\n\nx', '# B\n\ny'],
  ['# A\n\n* a', '# B\n\n* '],
  ['# A\n\n* a\n* ', '# B\n\ny'],
  ['# A\n\n* a\n\n* b', '# B\n\ny'],
  ['# A\n\n> a', '# B\n\n> b'],
  ['# A\n\n```\na\n```', '# B\n\ny'],
  ['# A\n\n<!-- c -->', '# B\n\n<!-- d -->'],
  ['# A\n\n| a |\n| :----- |\n| b |', '# B\n\ny'],
  ['# A', '# B'],
];

/** What can stand after the last block of a file. */
const ENDS = ['', '\n', '\n\n', '\n\n\n', '\n  \n', ' \n'];

/** The text that each layout writes after an item, with none, one and two returns before it. */
const SUFFIXES = ['', ' end', '\nEnd', '\n:::', '\n\nEnd', '\n\n:::', '\n\n---', '\n\nEnd\n'];

/** Each file of the table with an end, where a layout writes a suffix or the file has none of it. */
function filesWith(suffix: string, end: string): Record<string, string> {
  const written = suffix.trimEnd();
  const tails = Object.values(TAILS).flat();
  const texts = [
    ...tails.flatMap((own) => [`${own}${written}`, ...(written === '' ? [] : [own])]),
    ...SECTIONED.map(([one, two]) => `${one}${suffix}\n\n${two}${written}`),
    ...NOTED.map(([own, notes]) => `${own}${written}\n\n${notes}`),
  ];
  return Object.fromEntries(texts.map((text, at) => [`${at}.md`, `${text}${end}`]));
}

/** How each kind of project comes to be. */
const KINDS = { blank, 'from a folder': fromFolder };

/** Whether the compile takes the whitespace off the end of each document. */
const TRIMS = [false, true];

/** What an ingest and its review say of each file. */
function saidOf({ classification, result }: Awaited<ReturnType<typeof ingested>>) {
  return new Map(
    classification.files.map(({ file, otherwise = [] }) => [
      file,
      [...otherwise, ...result.leftOut.filter((each) => each.startsWith(`${file}: `))],
    ]),
  );
}

/** Tests each end of a file after each suffix of a layout, in a project of this kind. */
export function testEnds(kind: keyof typeof KINDS): void {
  describe('the table of ends', () => {
    it.each(
      SUFFIXES.flatMap((suffix) =>
        ENDS.flatMap((end) =>
          TRIMS.map((trims) => [suffix, end, kind, KINDS[kind], trims] as const),
        ),
      ),
    )(
      'comes back or is named with the suffix %j and the end %j, in a project that is %s',
      async (suffix, end, _kind, make, trims) => {
        const files = filesWith(suffix, end);
        const held = await make(files, async (project) => {
          project.compileSettings!.projectSettings.options.removeTrailingWhitespace = trims;
          if (suffix !== '') {
            await wrapped(project, { prefix: '', suffix });
          }
        });
        const said = saidOf(await ingested(held));
        const out = await compiled(held);
        const wrong = Object.entries(files).filter(
          ([file, text]) => (out[file] === text) !== (said.get(file)!.length === 0),
        );
        expect(wrong.map(([file, text]) => [text, out[file], said.get(file)])).toEqual([]);
      },
    );
  });
}
