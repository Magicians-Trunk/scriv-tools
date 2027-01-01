import { describe, expect, it } from 'vite-plus/test';
import { LINKS } from '../../test/compile-project.ts';
import { asTaken, ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare } from '../../test/round-trip.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';

const HEAD = '# A\n\n';

/** A definition in the section after the text of a style, which reads by its own item alone. */
const DEFINED = '\n\n[r]: https://site.example';

/** A character style that writes marks of its own around its text, and is not raw markup. */
const RUN: Partial<FormatStyleModel> = { type: 'Char', prefix: '{{', suffix: '}}' };

/** Compile settings that convert rich text and links, and escape a star and an underscore alone. */
function unescaped(settings: CompileXml) {
  settings.projectSettings.options.convertRichTextToMmd = { convert: true, doNotEscape: true };
  LINKS(settings);
}

/** Compile settings that convert rich text and links, with escapes. */
function escaping(settings: CompileXml) {
  converting(settings);
  LINKS(settings);
}

/** The trip of a file through a format with a style `Own`. */
const trip = (own: Partial<FormatStyleModel>, text: string, compile = unescaped) =>
  ingestTrip(
    (format) => {
      bare(format);
      format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', ...own });
    },
    HEAD + text,
    compile,
    [{ name: 'Own', id: 'S-OWN', type: own.type === 'Char' ? 'Char' : 'Para' }],
    [],
    asTaken,
  );

describe('bold and italic text that no style gives', () => {
  it.each(['**`c`** d', '**b \\[ `c`** d', '*b `c`* d'])(
    'comes in as raw markup where it holds code, for %j',
    async (text) => {
      const { again, otherwise } = await trip(RUN, text);
      expect(again).toBe(HEAD + text);
      expect(otherwise).toEqual([]);
    },
  );

  it.each([
    ['**b *c* d** e', '**b** ***c*** **d** e'],
    ['***c* d** e', '***c*** **d** e'],
    ['**a {{x}} b** c', '**a** {{**x**}} **b** c'],
  ])('is named where the compile parts it, for %j', async (text, now) => {
    const { again, otherwise } = await trip(RUN, text);
    expect(again).toBe(HEAD + now);
    expect(otherwise).toEqual([
      'The compile writes other marks for 1 bold or italic text, the first on line 3.',
    ]);
  });

  it.each(['***c*** d', 'a {{x **c** y}} b'])('keeps its marks, for %j', async (text) => {
    const { again, otherwise } = await trip(RUN, text);
    expect(again).toBe(HEAD + text);
    expect(otherwise).toEqual([]);
  });
});

/** Markdown whose link has an address, in place of `u`. */
const address = (markdown: string) => markdown.replace('(u)', '(https://site.example)');

describe('a link and a run in a character style', () => {
  it.each([
    ['a {{x [l](u) y}} b', 'a {{x }}[{{l}}](u){{ y}} b'],
    ['a {{[l](u)}} b', 'a [{{l}}](u) b'],
    ['a {{x [l y}} z](u) b', 'a {{x }}[{{l y}} z](u) b'],
  ])('is named where the style goes over an edge of the link, for %j', async (text, now) => {
    const { again, otherwise } = await trip(RUN, address(text));
    expect(again).toBe(HEAD + address(now));
    expect(otherwise).toEqual(['The compile writes 1 link in another form, the first on line 3.']);
  });

  it('keeps a run inside the words of a link', async () => {
    const text = 'a [b {{l}} c](https://site.example) d';
    const { again, otherwise } = await trip(RUN, text);
    expect(again).toBe(HEAD + text);
    expect(otherwise).toEqual([]);
  });
});

it('keeps a line end in a character style as raw markup, with no conversion of rich text', async () => {
  const text = 'a {{x\ny}} b';
  const { again, otherwise } = await trip(RUN, text, LINKS);
  expect(again).toBe(HEAD + text);
  expect(otherwise).toEqual([]);
});

describe('a link by its label in the text of a style, with its definition in another item', () => {
  const NAMED = ['The compile writes a backslash before marks in 1 text, the first on line 3.'];

  it('is named where the compile escapes its brackets', async () => {
    const { again, otherwise } = await trip(
      { paraPrefix: 'NOTE ' },
      `NOTE see [l][r] on${DEFINED}`,
      escaping,
    );
    expect(again).toBe(`${HEAD}NOTE see \\[l\\]\\[r\\] on${DEFINED}`);
    expect(otherwise).toEqual(NAMED);
  });

  it('is named where the compile escapes an underscore in it', async () => {
    const { otherwise } = await trip({ paraPrefix: 'NOTE ' }, `NOTE see [l_m][r] on${DEFINED}`);
    expect(otherwise).toContain(NAMED[0]);
  });

  it('keeps its bytes where the compile escapes none of its marks', async () => {
    const text = `NOTE see [l][r] on${DEFINED}`;
    const { again, otherwise } = await trip({ paraPrefix: 'NOTE ' }, text);
    expect(again).toBe(HEAD + text);
    expect(otherwise).toEqual([]);
  });
});
