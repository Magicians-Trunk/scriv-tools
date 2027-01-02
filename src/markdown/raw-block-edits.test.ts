/** Edits of the raw markup and the quotes that a compiled page has as one block of Markdown. */
import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blank, compiled, inUse } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const HEAD = '| a | b |\n| --- | --- |';
const ROW = '| c | [d](https://a.example "t") |';
const TABLE = `${HEAD}\n${ROW}`;
const PLAIN_TABLE = `${HEAD}\n| c | d |`;

const BOTH = ['spaced', 'unspaced'] as const;

type Spacing = keyof typeof SPACINGS;

/** The page of a file, and what a command makes of an edit of it. */
async function edited(
  run: typeof again | typeof uncompiled,
  spacing: Spacing,
  file: string,
  edit: (page: string) => string,
  make: typeof blank = blank,
) {
  const project = await blocksTaken(file, SPACINGS[spacing], make);
  const was = (await compiled(project))['a.md']!;
  const now = edit(was);
  const { files, leftOut, ...more } = await run(project, { 'a.md': now });
  const said = [...leftOut, ...('writtenOtherwise' in more ? more.writtenOtherwise : [])];
  return { was, now, page: files['a.md'], said };
}

describe('ingestByRules again: an edit of raw markup that a compiled page has as one block', () => {
  it.each<[string, Spacing, string, string, string]>([
    [
      'the only body row of a table above another goes',
      'spaced',
      `${TABLE}\n\n${TABLE}\n`,
      `\n${ROW}\n\n`,
      '\n\n',
    ],
    [
      'a line comes in the second table',
      'spaced',
      `${TABLE}\n\n${TABLE}`,
      `${TABLE}\n\n${HEAD}`,
      `${TABLE}\n\n| a | b |\nzz\n| --- | --- |`,
    ],
    [
      'the head row of the second table goes',
      'spaced',
      `${TABLE}\n\n${TABLE}`,
      `${TABLE}\n\n| a | b |\n`,
      `${TABLE}\n\n`,
    ],
    ...BOTH.map((spacing): [string, Spacing, string, string, string] => [
      'an empty line comes above the last row of a table',
      spacing,
      `${TABLE}\n\nEnd.\n`,
      `\n${ROW}`,
      `\n\n${ROW}`,
    ]),
    [
      'an empty line splits a quote',
      'spaced',
      '> a [b](https://a.example "t")\n> c\n',
      '\n> c',
      '\n\n> c',
    ],
    [
      'an empty line splits a quote',
      'unspaced',
      '> o [ob](https://a.example "t")\n> fa',
      '\n> fa',
      '\n\n> fa',
    ],
    [
      'an empty line splits a quote below another',
      'unspaced',
      '> f\n\n> ha  \n> hb',
      '\n> hb',
      '\n\n> hb',
    ],
    [
      'an empty line splits a quote that is no raw markup',
      'unspaced',
      '> f\n\n> ga\n> gb',
      '\n> gb',
      '\n\n> gb',
    ],
  ])('takes in or names the edit where %s: %s', async (_, spacing, file, from, to) => {
    const { was, now, page, said } = await edited(again, spacing, file, (text) =>
      text.replace(from, to),
    );
    expect(now).not.toBe(was);
    expect(page === now || said.length > 0).toBe(true);
    // An edit that stays out leaves the page as it was.
    expect([was, now]).toContain(page);
  });

  it('leaves out a split of a quote into two, which the uncompile can not part', async () => {
    const { was, page, said } = await edited(again, 'unspaced', '> f\n\n> ga\n> gb', (text) =>
      text.replace('\n> gb', '\n\n> gb'),
    );
    expect(page).toBe(was);
    expect(said[0]).toBe(
      `a.md: its changes stay out, since a project can't keep "> gb" apart from the text that they put beside it.`,
    );
  });

  it.each([
    ['quotes around a table', `> f\n\n${TABLE}\n\n> g\n\n> h`],
    ['HTML above bold text over a line end and a table', `<p>x</p>\n\n**c\nd**\n\n${PLAIN_TABLE}`],
    [
      'a line break above bold text over a line end and a table',
      `x  \ny\n\n**c\nd**\n\n${PLAIN_TABLE}`,
    ],
  ])('keeps an unspaced page that nobody edited, with %s', async (_, file) => {
    const { was, page, said } = await edited(again, 'unspaced', file, (text) => text);
    expect({ page, said }).toEqual({ page: was, said: [] });
    const project = await blocksTaken(file, SPACINGS.unspaced);
    expect(await again(project, { 'a.md': file })).toMatchObject({
      leftOut: [],
      changedItems: 0,
      files: { 'a.md': was },
    });
  });

  it('names an empty line between a table and the text below it', async () => {
    const { was, page, said } = await edited(again, 'unspaced', `${TABLE}\n\nEnd.`, (text) =>
      text.replace('\nEnd.', '\n\nEnd.'),
    );
    expect(page).toBe(was);
    expect(said).toEqual([
      'a.md: The compile writes each paragraph on its own line, so the project does not keep 1 empty line beside raw markup.',
    ]);
  });
});

/** A text with its second quote right under the first one. */
const joined = (text: string) => text.replace('\n\n> ', '\n> ');

describe('project uncompile: the last line breaks of a file whose quotes join', () => {
  it.each([
    ['raw markup first', '> c [d](https://a.example "t")\n\n> a b'],
    ['raw markup last', '> a b\n\n> c [d](https://a.example "t")\n'],
    ['raw markup last, with an empty line below', '> a b\n\n> c ~~d~~\n\n'],
  ])('stay as they are, with %s', async (_, file) => {
    const { was, now, page, said } = await edited(uncompiled, 'spaced', file, joined, inUse);
    expect(now).not.toBe(was);
    expect({ page, said }).toEqual({ page: now, said: [] });
  });

  it.each(['### H', 'One.', '* l', '<p>x</p>'])(
    'stay as they are, where raw markup of two lines goes from below %j',
    async (above) => {
      const { now, page, said } = await edited(
        uncompiled,
        'spaced',
        `${above}\n\na  \nb\n`,
        () => `${above}\n`,
      );
      expect({ page, said }).toEqual({ page: now, said: [] });
    },
  );
});
