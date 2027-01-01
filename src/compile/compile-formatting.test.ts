import { describe, expect, it } from 'vite-plus/test';
import { field, fixtureProject, STYLES } from '../../test/fixture.ts';
import { link as linkTo, rtfDocument } from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import { readModel } from '../project/model.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import type { Replacement } from './replacements.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormattingSample, LayoutFormatting, LayoutTitles } from './scrformat-layouts.ts';
import { ITEMS, compile, layouts, titled } from '../../test/compile-project.ts';
import { settingLabel } from './register/setting-stop.ts';

describe('footnotes', () => {
  it('go through the replacements and placeholders the text does, for their own item', async () => {
    const output = await compile({
      items: [
        { id: 'A', title: 'Aye', text: 'a\\{\\\\Scrv_fn=alpha in <$title>\\\\end_Scrv_fn\\}' },
        { id: 'B', title: 'Bee', text: 'b\\{\\\\Scrv_fn=<$title>\\\\end_Scrv_fn\\}' },
      ],
      compile: ({ projectSettings }) => {
        projectSettings.replacements = [{ replace: 'alpha', with: 'beta' }];
        delete projectSettings.options.removeFootnotes;
      },
    });
    expect(output).toContain('[^cf1]: beta in Aye\n\n[^cf2]: Bee');
  });
});

/** The fixture's Heading layout, with formatting overridden by these part samples. */
const overridden =
  (parts: Partial<LayoutFormatting>, titles: LayoutTitles = {}) =>
  (format: Scrformat) => {
    const { heading } = layouts(format);
    heading.include = { titles: true, text: true };
    heading.titles = { mmdHashCount: 0, ...titles };
    heading.formatting = { override: true, ...parts };
    delete heading.blankLineSeparator;
  };

/** A formatting sample in the format styles listed, which its markers number. */
const sample = (ids: string, body: string): FormattingSample => ({
  styleIds: ids.split(','),
  document: readDocumentText(rtfDocument(body)),
});

const SHOUT = { name: 'Shout', id: 'F-SHOUT', type: 'Char', prefix: '**', suffix: '**' };

/** The fixture format with a Shout style, then changed by `change`. */
const withShout = (change: (format: Scrformat) => void) => (format: Scrformat) => {
  format.styles!.push(SHOUT);
  change(format);
};

describe('a paragraph style and a character style of one name', () => {
  it('each write their own text around what they style', async () => {
    const output = await compile({
      items: [
        {
          id: 'A',
          title: 'A',
          text: '<$Scr_Ps::0>one <$Scr_Cs::1>two<!$Scr_Cs::1> three<!$Scr_Ps::0>',
          styles: [STYLES.blockQuote, 'S-TWIN'],
        },
      ],
      styles: [{ name: 'Block Quote', id: 'S-TWIN', type: 'Char' }],
      format: (format) => {
        const twin = { name: 'Block Quote', id: 'F-TWIN', type: 'Char' };
        format.styles!.push({ ...twin, prefix: '[', suffix: ']' });
      },
    });
    expect(output).toContain('> one [two] three');
  });
});

describe('overridden layout formatting', () => {
  const items = [
    {
      id: 'A',
      title: 'A',
      section: 'T-HEADING',
      text: 'one\\\n<$Scr_Ps::0>own<!$Scr_Ps::0>\\\ntwo',
      styles: [STYLES.heading],
    },
  ];

  it("styles the text with the text sample's paragraph style, until the document's own", async () => {
    const output = await compile({
      items,
      format: overridden({
        title: { document: readDocumentText('plain') },
        text: sample('F-MARKED', '<$Scr_Ps::0>Attributes<!$Scr_Ps::0>'),
      }),
    });
    expect(output).toContain('A\n| one\n# own\n| two');
  });

  it("styles the title suffix with its sample's character style, after its leading spaces", async () => {
    const output = await compile({
      items,
      format: withShout(
        overridden(
          { titleSuffix: sample('F-SHOUT', '<$Scr_Cs::0>Attributes<!$Scr_Cs::0>') },
          { suffix: { text: ' loud' } },
        ),
      ),
    });
    expect(output).toContain('A **loud**\none');
  });

  it.each([
    [' ', 'A \none'],
    ['<$title>!', 'A**A!**\none'],
    ['  <$title>', 'A  **A**\none'],
  ])(
    'styles the title suffix %j from its first part that is not spaces',
    async (suffix, written) => {
      const output = await compile({
        items,
        format: withShout(
          overridden(
            { titleSuffix: sample('F-SHOUT', '<$Scr_Cs::0>Attributes<!$Scr_Cs::0>') },
            { suffix: { text: suffix } },
          ),
        ),
      });
      expect(output).toContain(written);
    },
  );

  it('writes text and suffixes plainly in a style the format does not have', async () => {
    const output = await compile({
      items,
      format: overridden(
        {
          text: sample('F-NOPE', '<$Scr_Ps::0>x<!$Scr_Ps::0>'),
          titleSuffix: sample('F-NOPE', '<$Scr_Cs::0>x<!$Scr_Cs::0>'),
        },
        { suffix: { text: ' loud' } },
      ),
    });
    expect(output).toContain('A loud\none\n# own\ntwo');
  });

  it('stops on a style with no ID in a layout prefix', async () => {
    await expect(() =>
      compile({
        items,
        format: (format) => {
          const prefix = field('<$Scr_Cs::0>[<$title>]<!$Scr_Cs::0>\\\n');
          layouts(format).heading.prefix = { document: prefix };
        },
      }),
    ).rejects.toThrow(
      `Unsupported: ${settingLabel('section-layouts/prefix-style')}: a section layout prefix or suffix with a style with no ID. Take the style out of the prefix or suffix`,
    );
  });

  it('stops on a style with no ID in a layout suffix', async () => {
    await expect(() =>
      compile({
        items,
        format: (format) => {
          layouts(format).heading.suffix = { document: field('<$Scr_Cs::0>x<!$Scr_Cs::0>\\\n') };
        },
      }),
    ).rejects.toThrow(`Unsupported: ${settingLabel('section-layouts/suffix-style')}: `);
  });

  it('reads a line break in a layout prefix, and evaluates the placeholders around it', async () => {
    const output = await compile({
      items,
      format: (format) => {
        const prefix = field('[<$title>]\\uc0\\u8232 next\\\n');
        layouts(format).heading.prefix = { document: prefix };
      },
    });
    expect(output).toContain(`\n\n[A]${LINE_BREAK}next\none\n# own`);
  });

  it('ignores formatting that is not overridden', async () => {
    const output = await compile({
      items,
      format: (format) => {
        overridden({ text: sample('F-MARKED', '<$Scr_Ps::0>x<!$Scr_Ps::0>') })(format);
        layouts(format).heading.formatting!.override = false;
      },
    });
    expect(output).toContain('A\none\n# own\ntwo');
  });
});

/** Text typed with bold, italic, both, and Markdown's punctuation. */
const TYPED =
  'Plain \\b bold\\b0 , \\i italic\\i0  and \\b\\i both\\b0\\i0 : *star* [x] a_b `c` \\\\';

/** The text of one document's compile, with the option as given. */
async function converted(
  text: string,
  rich?: { convert: boolean; doNotEscape?: boolean },
  styles?: string[],
  replacements: Replacement[] = [],
) {
  const output = await compile({
    items: [{ id: 'A', title: 'A', text, ...(styles ? { styles } : {}) }],
    compile: ({ projectSettings }) => {
      projectSettings.replacements = replacements;
      if (rich) {
        projectSettings.options.convertRichTextToMmd = rich;
      }
    },
  });
  return output.slice(output.indexOf('}\n\n') + 3, output.lastIndexOf('\n\n:::'));
}

describe('converting rich text to MultiMarkdown', () => {
  const on = { convert: true };

  it('leaves bold and italic as plain text when it is off', async () => {
    expect(await converted(TYPED)).toBe('Plain bold, italic and both: *star* [x] a_b `c` \\');
    expect(await converted(TYPED, { convert: false })).toBe(await converted(TYPED));
  });

  it('writes bold and italic between markers, and escapes Markdown punctuation', async () => {
    expect(await converted(TYPED, on)).toBe(
      'Plain **bold**, *italic* and ***both***: \\*star\\* \\[x\\] a\\_b \\`c\\` \\\\',
    );
  });

  it('escapes only a star and an underscore without Escape special characters', async () => {
    expect(await converted(TYPED, { convert: true, doNotEscape: true })).toBe(
      'Plain **bold**, *italic* and ***both***: \\*star\\* [x] a\\_b `c` \\',
    );
  });

  it('runs bold on across a change of formatting, with whitespace outside its markers', async () => {
    expect(await converted('\\b one \\fs30 two\\fs24\\b0', on)).toBe('**one two**');
    expect(await converted('\\b one\\fs30  \\fs24 two \\fs30  \\fs24\\b0 x', on)).toBe(
      '**one two**  x',
    );
    expect(await converted('\\b  \\b0 x \\b y\\b0  \\i z\\i0', on)).toBe('x **y** *z*');
  });

  it('keeps a code span, and a raw markup style, as typed', async () => {
    const span = '<$Scr_Cs::0>\\b a*b\\b0<!$Scr_Cs::0> \\b c*d\\b0';
    expect(await converted(span, on, [STYLES.codeSpan])).toBe('`a*b` **c\\*d**');
    const block = '<$Scr_Ps::0>\\b a*b\\b0<!$Scr_Ps::0>';
    expect(await converted(block, on, [STYLES.codeBlock])).toBe('\t```a*b```');
  });

  it.each([
    ['an escaped mark', 'R & D', { replace: '&', with: 'and' }, 'R and D'],
    ['a mark beside others', 'a -> b', { replace: '->', with: '\u2192' }, 'a \u2192 b'],
    ['no part of an escape', 'R & D', { replace: 'amp', with: 'x' }, 'R &amp; D'],
    ['a mark at the start of a line', '- a', { replace: '- ', with: '* ' }, String.raw`\* a`],
    ['text with typed text', 'a # b', { replace: 'b', with: '**c**' }, String.raw`a \# \*\*c\*\*`],
    [
      'a pattern, whose text is typed text too',
      'a_b & c',
      { regex: true, replace: String.raw`(\S+) & (\w)(x)?`, with: '*$2* $1$3$9' },
      String.raw`\*c\* a\_b`,
    ],
    [
      'a wildcard, whose text is typed text too',
      '<a_b>',
      { replace: '<$@>', with: '*$@* $@' },
      String.raw`\*a\_b\* a\_b`,
    ],
  ])('replaces %s, before it escapes the text', async (_, typed, replacement, written) => {
    expect(await converted(typed.replaceAll('\\', '\\\\'), on, [], [replacement])).toBe(written);
  });

  it('escapes a placeholder that it leaves as written, and no value that it fills in', async () => {
    const typed = '<$no_such> <$p-r> <$title> a_b';
    const written = String.raw`\<$no\_such\> \<$p\> A a\_b`;
    expect(await converted(typed, on)).toBe(written);
  });

  it('escapes the title of an item, in its heading and in a link that the format updates', async () => {
    const output = await compile({
      items: [
        { id: 'A', title: 'A', text: `see ${linkTo('scrivlnk://B', 'B_c')}` },
        { id: 'B', title: 'B_c', text: 'two' },
      ],
      format: (format) => {
        format.titleLinks = { updateLinksWithPrefixAndSuffix: { update: true } };
        titled(false)(format);
        layouts(format).textSection.titles = { prefix: { text: 'Nr ' } };
      },
      compile: ({ projectSettings: { options } }) => {
        options.convertRichTextToMmd = on;
        options.convertLinksToMmd = true;
      },
    });
    expect(output).toContain(String.raw`see [Nr B\_c](#nr-b_c)`);
  });

  it('converts lists too, as if their own option were on', async () => {
    const settings = await fixtureProject({
      items: ITEMS,
      compile: ({ projectSettings: { options } }) => {
        delete options.convertTablesAndListsToMmd;
        options.convertRichTextToMmd = on;
      },
    });
    expect((await readModel(settings)).settings.text.convertLists).toBe(true);
  });
});
