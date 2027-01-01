import { describe, expect, it } from 'vite-plus/test';
import {
  BULLETS,
  changed,
  converting,
  ITEMS,
  OPEN_LIST,
  own,
  prefixed,
  suffixed,
  TABLE,
  untitled,
  warned,
  written,
} from '../../test/layout-text.ts';
import { field } from '../../test/fixture.ts';
import { PARA, PLAIN, struck } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle, PICTURE } from '../../test/setting-trial.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

const PREFIX = 'the prefix of the section layout "Text Section"';

/** An item that writes nothing below its title. */
const EMPTY = { items: [{ id: 'A', title: 'Alpha', text: '' }] };

/** A layout that writes neither a title nor a text, with this prefix, and a suffix after the subdocuments. */
const late = (prefix: string, suffix: string) =>
  changed((layout) => {
    layout.include = {};
    layout.prefix = { document: own(prefix) };
    layout.suffix = { afterSubdocs: true, document: own(suffix) };
  });

/** A title with no hashes, and this prefix after it. */
const afterTitle = (rtf: string) =>
  changed((layout) => {
    layout.titles = { ...layout.titles, mmdHashCount: 0 };
    layout.prefix = { afterTitle: true, document: own(rtf) };
  });

const deletesStruck = ({ projectSettings: { options } }: CompileXml) =>
  void (options.deleteStruckThroughText = true);

/** The format, where Convert to plain text turns paragraph spacing into empty lines. */
const spacing =
  (format: (format: Scrformat) => void) =>
  (model: Scrformat): void => {
    format(model);
    model.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
  };

/** The warnings of a compile that converts rich text. */
const convertedWarnings = async (format: (format: Scrformat) => void) =>
  (await warned(format, { compile: converting })).warnings;

const SPACED = String.raw`\pard\sa240 red`;

describe('a list that ends a prefix with no paragraph break', () => {
  it.each([
    ['a list before the title', prefixed(OPEN_LIST), '* red# Alpha\n\nOne'],
    [
      'a list before the text',
      untitled((layout) => void (layout.prefix = { document: own(OPEN_LIST) })),
      '* redOne',
    ],
    [
      'a list after the title, before the text',
      changed((layout) => void (layout.prefix = { afterTitle: true, document: own(OPEN_LIST) })),
      '# Alpha\n\n* redOne',
    ],
    ['a list before a suffix after the subdocuments', late(OPEN_LIST, 'end'), '* redend'],
  ])('runs into what follows it: %s', async (_where, format, start) => {
    expect((await written(format)).startsWith(start)).toBe(true);
  });

  it('compiles where nothing follows it in its section', async () => {
    const alone = changed((layout) => {
      layout.include = {};
      layout.prefix = { document: own(OPEN_LIST) };
    });
    expect(await written(alone)).toBe('* red\n\n* red');
  });
});

describe('a list or a table of a layout beside other text', () => {
  it.each([
    [BULLETS, 'Alpha\n\n* red\n    * blue\n\nOne'],
    [TABLE + PLAIN, 'Alpha\n\n| a | b |\n| :----- | :----- |\n| Alpha | d |\n\nOne'],
    [`${PARA}${BULLETS}${PLAIN}`, 'Alpha\n\n* red\n    * blue\n\nOne'],
    [`red${PARA}`, 'Alpha\nred\nOne'],
  ])('is set apart from a title with no hashes', async (rtf, expected) => {
    expect((await warned(afterTitle(rtf))).text).toBe(expected);
  });

  it.each([
    [`${BULLETS}${PLAIN}`, '* red\n    * blue\n\nend'],
    [`${TABLE}${PLAIN}`, '| a | b |\n| :----- | :----- |\n| Alpha | d |\n\nend'],
    [`red${PARA}`, 'redend'],
  ])('is set apart from a suffix after the subdocuments', async (rtf, expected) => {
    expect((await warned(late(rtf, 'end'), EMPTY)).text).toBe(expected);
  });
});

describe('what the compile leaves out of a prefix or a suffix', () => {
  it.each([
    ['its own', prefixed(`${SPACED}${PARA}`)],
    ['that of a paragraph after the first', prefixed(`blue${PARA}${SPACED}${PARA}`)],
    ['that of a suffix', suffixed(`${PARA}${SPACED}`)],
    [
      'that of its style',
      changed((layout, { styles }) => {
        layout.prefix = { document: own(`${inParagraphStyle('red')}${PARA}`, ['F-OWN']) };
        styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para', format: field(SPACED) });
      }),
    ],
  ])('warns of paragraph spacing: %s', async (_whose, format) => {
    expect((await warned(format)).warnings).toEqual([]);
    expect((await warned(spacing(format))).warnings).toEqual([
      expect.stringContaining('The compile writes no empty lines for it.'),
    ]);
  });

  it('names no underline, since the conversion of rich text leaves it as plain text', async () => {
    const underlined = `${inStyle('red')} ${String.raw`{\ul blue}`}`;
    expect(await convertedWarnings(prefixed(`${underlined}${PARA}`, ['F-MARKED']))).toEqual([]);
    expect(await convertedWarnings(suffixed(`${PARA}${underlined}`, ['F-MARKED']))).toEqual([]);
  });

  it('names the layout and the side of an image that is not there, once', async () => {
    const image = String.raw`\{$SCRImageLink[w:10;h:10]=gone.png\}`;
    expect((await warned(prefixed(`${image}${PARA}`), { items: ITEMS })).warnings).toEqual([
      `The compile found no image "gone.png", named in ${PREFIX}. Add the image, or correct its name or path.`,
    ]);
  });

  it('names the layout and the side that a stop is in', async () => {
    const other = PICTURE.replace('ffd8', 'ffd9');
    await expect(written(prefixed(`${PICTURE}${other}${PARA}`))).rejects.toThrow(
      `two different images named shot.png in ${PREFIX}`,
    );
  });

  it('warns of a style that the format does not have, once', async () => {
    const format = prefixed(`${inStyle('red')}${PARA}`, ['F-GONE']);
    const { text, warnings } = await warned(format, { items: ITEMS });
    expect(text).toContain('red\n# Alpha');
    expect(warnings).toEqual([
      `The style of a text in ${PREFIX} is not in the format, so the text compiles in no style. The ID of the style is F-GONE. Give the text another style.`,
    ]);
  });
});

describe('struck-through text in a prefix or a suffix', () => {
  it.each([
    ['text', `a ${struck('gone')}b${PARA}`, 'a gone', 'a b\n# Alpha'],
    ['a list', `${BULLETS.replace('red', struck('gone'))}${PLAIN}`, '* gone', '* \n    * blue'],
  ])('goes with Delete struck-through text on: %s', async (_what, rtf, kept, deleted) => {
    expect(await written(prefixed(rtf))).toContain(kept);
    const text = await written(prefixed(rtf), { compile: deletesStruck });
    expect(text).not.toContain('gone');
    expect(text).toContain(deleted);
  });

  it('goes from a suffix too', async () => {
    const format = suffixed(`${PARA}a ${struck('gone')}b`);
    expect(await written(format, { compile: deletesStruck })).toContain('One\na b');
  });
});
