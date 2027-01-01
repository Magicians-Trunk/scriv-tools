import { describe, expect, it } from 'vite-plus/test';
import { LINKS, mmd } from '../../test/compile-project.ts';
import { asTaken, ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare } from '../../test/round-trip.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';
import type { Scrformat } from '../compile/scrformat.ts';

const HEAD = '# A\n\n';

/** A raw character style that writes marks of its own around its text. */
const RUN: Partial<FormatStyleModel> = { type: 'Char', prefix: '{{', suffix: '}}' };

/** Text that Markdown reads otherwise than it stands. */
const TYPED = ['\\*a', '*x* y', 'a &amp; b', 'a\\\\b', '[l](http://u.v) z', '`c` d', '~~x~~ \\_'];

/** Compile settings that write rich text and links as Markdown, with escapes. */
function escaping(settings: CompileXml) {
  converting(settings);
  LINKS(settings);
}

/** The trip of a file through a format whose style `Own` is raw markup. */
const trip = (
  own: Partial<FormatStyleModel>,
  text: string,
  change: (format: Scrformat) => void = () => {},
  compile = escaping,
) =>
  ingestTrip(
    (format) => {
      bare(format);
      format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', rawMarkup: true, ...own });
      change(format);
    },
    HEAD + text,
    compile,
    [{ name: 'Own', id: 'S-OWN', type: own.type === 'Char' ? 'Char' : 'Para' }],
    [],
    asTaken,
  );

describe('text in a style of raw markup', () => {
  describe.each(TYPED)('%j', (typed) => {
    it.each(['1. ', '* ', 'RAW '])('keeps its bytes after the "%s" of its style', async (mark) => {
      const { again, otherwise } = await trip({ paraPrefix: mark }, mark + typed);
      expect(again).toBe(HEAD + mark + typed);
      expect(otherwise).toEqual([]);
    });

    it('keeps its bytes in an alert', async () => {
      const own = { prefix: '> [!NOTE]\n> ' };
      const { again, otherwise } = await trip(own, `> [!NOTE]\n> ${typed}`);
      expect(again).toBe(`${HEAD}> [!NOTE]\n> ${typed}`);
      expect(otherwise).toEqual([]);
    });

    it('keeps its bytes in the style of block quotes', async () => {
      const { again, otherwise } = await trip({}, `> ${typed}`, (format) => {
        mmd(format).blockQuoteStyleId = 'F-OWN';
      });
      expect(again).toBe(`${HEAD}> ${typed}`);
      expect(otherwise).toEqual([]);
    });

    it('keeps its bytes in a heading and in code', async () => {
      const heading = await trip({ paraPrefix: '## ' }, `## ${typed}`);
      expect(heading.again).toBe(`${HEAD}## ${typed}`);
      const code = await trip({ rawMarkup: false }, `\t${typed}`, (format) => {
        mmd(format).codeBlockStyleId = 'F-OWN';
      });
      expect(code.again).toBe(`${HEAD}\t${typed}`);
    });
  });

  // A run around code never takes a style.
  it.each(TYPED.filter((typed) => !typed.includes('`')))(
    'keeps its bytes in part of a line, for %j',
    async (typed) => {
      const text = `so \\_ {{${typed}}} &amp; on`;
      const { again, paragraphs, otherwise } = await trip(RUN, text);
      expect(again).toBe(HEAD + text);
      expect(paragraphs.map(([, words]) => words)).toEqual([`so _ ${typed} & on`]);
      expect(otherwise).toEqual([]);
    },
  );

  it.each([
    ['on **{{\\*a}}** on', 'on {{\\*a}} on', 'leaves out the marks of 1 bold or italic text'],
    [
      'on **x {{\\*a}} y** on',
      'on **x** {{\\*a}} **y** on',
      'writes other marks for 1 bold or italic text',
    ],
    [
      'so *x {{\\*a y* z}} on',
      'so \\*x {{\\*a y* z}} on',
      'writes a backslash before marks in 1 text',
    ],
  ])('has no marks of the text around it, for %j', async (text, now, said) => {
    const { again, otherwise } = await trip(RUN, text);
    expect(again).toBe(HEAD + now);
    expect(otherwise).toEqual([`The compile ${said}, the first on line 3.`]);
  });

  it.each(['\\*a', '*x* y'])('is in the style of a mark of a list, for %j', async (typed) => {
    const { paragraphs } = await trip({ paraPrefix: '1. ' }, `1. ${typed}`);
    expect(paragraphs).toEqual([['Own', typed]]);
  });

  it('keeps marks that cross its edge where the compile writes no escapes', async () => {
    const text = 'so *x {{\\*a y* z}} \\* on';
    const { again, otherwise } = await trip(RUN, text, undefined, LINKS);
    expect(again).toBe(HEAD + text);
    expect(otherwise).toEqual([]);
  });
});
