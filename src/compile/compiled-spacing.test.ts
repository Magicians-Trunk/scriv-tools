/**
 * "Convert to plain text" set to "Paragraph spacing" turns the spacing the compile's formatting
 * gives each paragraph into empty lines: a format style's own formatting, and an overriding
 * layout's for text in no style, before the editor's.
 */
import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { own as ownText } from '../../test/layout-text.ts';
import { rtfDocument, table } from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import { compileModel } from './compile.ts';
import { readModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatStyleModel, LayoutFormatting } from './scrformat-layouts.ts';

/** A paragraph of the text with this spacing, in twips, ending in its mark unless it is last. */
const paragraph = (spacing: string, text: string, last = false) =>
  `\\pard${spacing} ${text}${last ? '' : '\\\n'}`;

/** A paragraph in the block quote style, with spacing after it. */
const quoted = (words: string, last = false) =>
  paragraph('\\sa240', `<$Scr_Ps::0>${words}<!$Scr_Ps::0>`, last);

/** Body text, a block quote and body text again, each with the editor's spacing. */
const TEXT = [
  paragraph('\\sa240', 'one'),
  paragraph('\\sb240\\sa240', '<$Scr_Ps::0>quote<!$Scr_Ps::0>'),
  paragraph('\\sa240', 'two', true),
].join('');

/** RTF formatting, as a sample or a style's own: one paragraph with this spacing. */
const formatted = (spacing: string) =>
  readDocumentText(rtfDocument(`\\pard${spacing}\\pardirnatural Attributes`));

/** The fixture's format with paragraph spacing on, where its Heading layout writes only the text. */
const spaced =
  (change: (format: Scrformat) => void = () => {}) =>
  (format: Scrformat) => {
    format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
    const heading = format.sectionLayouts[0]!;
    delete heading.prefix;
    delete heading.blankLineSeparator;
    change(format);
  };

/** The Heading layout's formatting. */
const formatting = (parts: LayoutFormatting) => (format: Scrformat) => {
  format.sectionLayouts[0]!.formatting = parts;
};

/** A change to one of the fixture format's styles. */
const style = (name: string, change: (style: FormatStyleModel) => void) => (format: Scrformat) => {
  change(format.styles!.find((held) => held.name === name)!);
};

/** The item's compiled text, as it comes after the metadata. */
async function compiled(
  change: (format: Scrformat) => void,
  item: { text?: string; notes?: string } = { text: TEXT },
) {
  const items = [
    { id: 'A', title: 'A', section: 'T-HEADING', styles: [STYLES.blockQuote], ...item },
  ];
  const project = await fixtureProject({ items, format: spaced(change) });
  const output = await compileModel(await readModel(project), { author: 'Ada' });
  return output.slice(output.indexOf('---\n\n') + '---\n\n'.length);
}

/** A title that the layout's prefix runs into, in the block quote style with spacing after it. */
function quotedPrefix(format: Scrformat) {
  const heading = format.sectionLayouts[0]!;
  heading.include = { titles: true, text: true };
  heading.titles = { mmdHashCount: 0 };
  heading.prefix = { document: ownText(quoted('See ', true), ['F-QUOTE']) };
}

/** An overriding layout's empty text formatting, and a block quote style spaced its own way. */
function both(format: Scrformat) {
  formatting({ override: true, text: { document: formatted('') } })(format);
  style('Block Quote', (held) => void (held.format = formatted('\\sb240\\sa480')))(format);
}

/** An overriding layout whose text formatting is in the Marked style, spaced so. */
const styled = (spacing: string) =>
  formatting({
    override: true,
    text: {
      styleIds: ['F-MARKED'],
      document: readDocumentText(
        rtfDocument(`\\pard${spacing}\\pardirnatural <$Scr_Ps::0>Attributes<!$Scr_Ps::0>`),
      ),
    },
  });

/** The Heading layout that writes only notes, which an override spaces after each paragraph. */
function notes(format: Scrformat) {
  format.sectionLayouts[0]!.include = { notes: true };
  formatting({ override: true, notes: { document: formatted('\\sa480') } })(format);
}

describe('paragraph spacing as empty lines', () => {
  it("takes the editor's spacing where neither a style nor the layout gives any", async () => {
    expect(await compiled(() => {})).toBe('one\n\n\n> quote\n> \ntwo\n');
  });

  it('writes the space after a quote in a cell as its mark, on the line of the cell', async () => {
    const text = table([[{ text: '\\sa240 <$Scr_Ps::0>x<!$Scr_Ps::0>' }, { text: 'y' }]]);
    expect(await compiled(() => {}, { text })).toBe('| :----- | :----- |\n| x >  | y |');
  });

  it("gives text in no style an overriding layout's text spacing, and leaves styled text the editor's", async () => {
    const override = formatting({ override: true, text: { document: formatted('\\sb480') } });
    expect(await compiled(override)).toBe('one\n\n> quote\n> \n\n\ntwo');
  });

  it('leaves the spacing to the editor when the layout does not override formatting', async () => {
    const kept = formatting({ override: false, text: { document: formatted('\\sb480') } });
    expect(await compiled(kept)).toBe('one\n\n\n> quote\n> \ntwo\n');
  });

  it("takes the editor's spacing under an override with no text sample", async () => {
    expect(await compiled(formatting({ override: true }))).toBe('one\n\n\n> quote\n> \ntwo\n');
  });

  it("gives text in a format style with formatting of its own that style's spacing", async () => {
    const quote = style('Block Quote', (held) => void (held.format = formatted('\\sa480')));
    expect(await compiled(quote)).toBe('one\n\n> quote\n> \n> \ntwo\n');
  });

  it("keeps the editor's spacing for a format style whose formatting is empty", async () => {
    const quote = style('Block Quote', (held) => void (held.format = readDocumentText('')));
    expect(await compiled(quote)).toBe('one\n\n\n> quote\n> \ntwo\n');
  });

  it('gives no empty lines to a format style whose formatting has no spacing', async () => {
    const quote = style('Block Quote', (held) => void (held.format = formatted('')));
    expect(await compiled(quote)).toBe('one\n\n> quote\ntwo\n');
  });

  it("puts a format style's spacing before an overriding layout's", async () => {
    expect(await compiled(both)).toBe('one\n\n> quote\n> \n> \ntwo');
  });

  it('takes no paragraph spacing from a format style of characters only', async () => {
    const characters = style('Block Quote', (held) => {
      held.type = 'Char';
      held.format = formatted('\\sa960');
    });
    expect(await compiled(characters)).toBe('one\n\n\n> quote\n> \ntwo\n');
  });

  it("gives text in the layout's own style for it the layout's spacing, unless that style has its own", async () => {
    expect(await compiled(styled('\\sa240'))).toBe('| one\n\n\n> quote\n> \n| two\n');
    const own = (format: Scrformat) => {
      styled('\\sa240')(format);
      style('Marked', (held) => void (held.format = formatted('')))(format);
    };
    expect(await compiled(own)).toBe('| one\n\n> quote\n> \n| two');
  });

  it('writes the empty line after a block quote at the end of the text with no `> `', async () => {
    const text = [
      paragraph('', 'one'),
      paragraph('\\sa240', '<$Scr_Ps::0>quote<!$Scr_Ps::0>', true),
    ];
    expect(await compiled(() => {}, { text: text.join('') })).toBe('one\n> quote\n');
  });

  it('starts the empty lines between two block quote paragraphs with `> `, before and after', async () => {
    const text = [
      paragraph('\\sa240', '<$Scr_Ps::0>a'),
      paragraph('\\sb240', 'b<!$Scr_Ps::0>'),
      paragraph('\\sb240', 'after', true),
    ];
    expect(await compiled(() => {}, { text: text.join('') })).toBe('> a\n> \n> \n> b\n\nafter');
  });

  it("starts the empty lines after a code block's paragraph with its tab", async () => {
    const text = [
      paragraph('\\sa240', '<$Scr_Ps::0>code<!$Scr_Ps::0>'),
      paragraph('', 'next', true),
    ];
    const item = { text: text.join(''), styles: [STYLES.codeBlock] };
    expect(await compiled(() => {}, item)).toBe('\t```code```\n\t\nnext');
  });

  it('keeps the spacing of a paragraph that an empty one follows', async () => {
    const text = [paragraph('\\sa240', 'ui'), paragraph('', ''), paragraph('', 'next', true)];
    expect(await compiled(() => {}, { text: text.join('') })).toBe('ui\n\n\nnext');
  });

  it("gives notes in no style an overriding layout's notes spacing", async () => {
    const text = [paragraph('', 'first'), paragraph('', 'second', true)].join('');
    expect(await compiled(notes, { notes: text })).toBe('first\n\n\nsecond\n\n');
  });

  it('sets a table apart from the spacing of a quote, and writes no mark after the last quote', async () => {
    const text = `${quoted('before')}${table([[{ text: 'a' }]])}${quoted('after', true)}`;
    expect(await compiled(() => {}, { text })).toBe(
      '> before\n> \n\n| :----- |\n| a |\n\n> after\n',
    );
  });

  it("starts the empty lines after a title with `> ` where the prefix's quote runs into it", async () => {
    // The empty line is a line of the quote, which the prefix opens.
    expect(await compiled(quotedPrefix, { text: 'one' })).toBe('> See A\n> \none');
  });
});
