import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, FIELD, ingested, modelOf, inUse } from '../../test/ingested-folder.ts';
import { layouts } from '../../test/compile-project.ts';
import { field } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { inParagraphStyle } from '../../test/setting-trial.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { flatten } from '../project/project.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';

type Ends = Partial<FormatStyleModel>;

/** What the ingest says where the space of the last style ends the file in a line break. */
const ENDS_IN_BREAK = 'The compile ends the file in a line break that the file does not have.';

/** The project styles that the format's own styles below go by. */
const STYLES = [
  { name: 'Own', id: 'S-OWN', type: 'Para' as const },
  { name: 'Tip', id: 'S-TIP', type: 'Para' as const },
];

/** A format whose styles Own and Tip write this text. */
const withOwn =
  (own: Ends, base: (format: Scrformat) => void = bare, tip: Ends = { prefix: '> [!TIP]\n> ' }) =>
  (format: Scrformat) => {
    base(format);
    format.styles!.push(
      { name: 'Own', id: 'F-OWN', type: 'Para+Char', ...own },
      { name: 'Tip', id: 'F-TIP', type: 'Para+Char', ...tip },
    );
  };

/** Paragraphs in a run of the style Own, or of the style Tip. */
const run = (paragraphs: string[], style = 0) =>
  `<$Scr_Ps::${style}>${paragraphs.join(PARA)}<!$Scr_Ps::${style}>`;

/** An alert that writes its mark on each line. */
const ALERT: Ends = { prefix: '> [!NOTE]\n', paraPrefix: '> ' };

/** Takes a file in that these items or this text give. */
const trip = (format: (format: Scrformat) => void, from: string, isFile = false) =>
  ingestTrip(
    format,
    isFile ? from : [{ id: 'A', title: 'Alpha', text: from, styles: ['S-OWN', 'S-TIP'] }],
    undefined,
    STYLES,
  );

/** Bare sections with a single return between two of them. */
function single(format: Scrformat) {
  bare(format);
  format.separatorSettings.textSeparators.between = { type: 'Single', text: '' };
}

/** Text with a line of space after each paragraph. */
const withSpace = (text: string) => `\\pard\\sa240 ${text}`;

/** The style Own on the title prefix of each section. */
const onTitlePrefix =
  (own: Ends) =>
  (format: Scrformat): void => {
    withOwn(own)(format);
    const { textSection } = layouts(format);
    textSection.titles = { prefix: { text: 'Part ' } };
    textSection.formatting = {
      override: true,
      titlePrefix: { styleIds: ['F-OWN'], document: field(inParagraphStyle('x')) },
    };
  };

describe('a style on the title prefix of a layout', () => {
  it('has no end that the compile would write', async () => {
    const own = onTitlePrefix({ prefix: '[P] ', suffix: ' [/P]' });
    const { file, again, items, otherwise } = await trip(own, 'one');
    expect(file).toBe('[P] # Part Alpha\n\none');
    expect(again).toBe(file);
    expect(items).toEqual([['Alpha', 'one']]);
    expect(otherwise).toEqual([]);
  });
});

describe('a run of paragraphs in one style', () => {
  it('takes each line that the style marks as a paragraph', async () => {
    const two = await trip(withOwn(ALERT), run(['one', 'two']));
    expect(two.file).toBe('# Alpha\n\n> [!NOTE]\n> one\n> two');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      ['Own', 'two'],
    ]);
    expect(two.again).toBe(two.file);
  });

  it('ends at an empty line, after which a quote is one of its own', async () => {
    const two = await trip(withOwn(ALERT, spaced), withSpace(run(['one', 'two', 'three'])));
    expect(two.file).toBe('# Alpha\n\n> [!NOTE]\n> one\n\n> two\n\n> three\n');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Block Quote', 'two'],
      [undefined, ''],
      ['Block Quote', 'three'],
    ]);
    expect(two.again).toBe(two.file);
    expect(two.otherwise).toEqual([]);
  });

  it('ends where the text that the style writes last stands', async () => {
    const box = { prefix: '::: note\n', suffix: '\n:::' };
    const two = await trip(withOwn(box, spaced), withSpace(run(['one', 'two', 'three'])));
    expect(two.file).toBe('# Alpha\n\n::: note\none\n\ntwo\n\nthree\n:::\n');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      ['Own', 'two'],
      ['Own', 'three'],
    ]);
    expect(two.again.trimEnd()).toBe(two.file.trimEnd());
  });

  it('takes a line with the text of another style in that style', async () => {
    const text = `${run(['one', 'two'])}${PARA}${run(['three'], 1)}`;
    const two = await trip(withOwn(ALERT), text);
    expect(two.file).toBe('# Alpha\n\n> [!NOTE]\n> one\n> two\n> [!TIP]\n> three');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      ['Own', 'two'],
      ['Tip', 'three'],
    ]);
    expect(two.again).toBe(two.file);
  });

  it('comes in apart from a run of its own style right after it', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\n\n> [!NOTE]\n> two';
    const { paragraphs, again, otherwise } = await trip(withOwn(ALERT, spaced), file, true);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Own', 'two'],
    ]);
    expect(again).toBe(`${file}\n`);
    expect(otherwise).toEqual([ENDS_IN_BREAK]);
  });

  it('parts two runs of a style that writes no text on each line', async () => {
    const file = '# Alpha\n\n::: note\none\n:::\n\n::: note\ntwo\n:::';
    const box = { prefix: '::: note\n', suffix: '\n:::' };
    const { again, paragraphs, otherwise } = await trip(withOwn(box, spaced), file, true);
    expect(again).toBe(file);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Own', 'two'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('holds no line past text of another kind', async () => {
    const box = { prefix: '::: note\n', suffix: '\n:::' };
    for (const between of ['two', '<div>x</div>', '```\ncode\n```']) {
      const file = `# Alpha\n\n::: note\none\n\n${between}\n\nthree`;
      const { again, paragraphs, otherwise } = await trip(withOwn(box, spaced), file, true);
      expect(again).toMatch(/^# Alpha\n\n::: note\none\n:::\n/);
      expect(otherwise).toContain(
        'The compile writes the text that ends a style after 1 paragraph, the first on line 3.',
      );
      expect(paragraphs.at(0)).toEqual(['Own', 'one']);
      expect(paragraphs.at(-1)).toEqual([undefined, 'three']);
    }
  });

  it('ends at the end of its item', async () => {
    const items = [
      { id: 'A', title: 'Alpha', text: run(['one']), styles: ['S-OWN'] },
      { id: 'B', title: 'Beta', text: '> two' },
    ];
    const two = await ingestTrip(withOwn(ALERT, spaced), items, undefined, STYLES);
    expect(two.items).toEqual([
      ['Alpha', 'one'],
      ['Beta', 'two'],
    ]);
    expect(two.paragraphs[1]![0]).toBe('Block Quote');
    // The first project holds the quote as plain text, whose space says that no line break ends it.
    expect([two.again, two.otherwise]).toEqual([
      `${two.file}\n`,
      ['The compile ends the file in a line break that the file does not have.'],
    ]);
  });

  it('starts no paragraph inside bold text', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> **one\n> two**';
    const { again, paragraphs, otherwise } = await trip(withOwn(ALERT), file, true);
    expect(paragraphs).toEqual([['Own', 'one two']]);
    expect(again).toBe('# Alpha\n\n> [!NOTE]\n> one two');
    expect(otherwise).toEqual([
      'The compile joins 1 wrapped line to the line before, the first on line 5.',
      'The compile leaves out the marks of 1 bold or italic text, the first on line 4.',
    ]);
  });

  it('starts no paragraph on a line with no text of the style', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\nmore\n> two';
    const { paragraphs, again } = await trip(withOwn(ALERT), file, true);
    expect(paragraphs).toEqual([
      ['Own', 'one more'],
      ['Own', 'two'],
    ]);
    expect(again).toBe('# Alpha\n\n> [!NOTE]\n> one more\n> two');
  });

  it('leaves out the text that the style writes after each paragraph', async () => {
    const ends = { prefix: '<', paraPrefix: '| ', paraSuffix: ' |', suffix: '>' };
    const two = await trip(withOwn(ends), run(['one', 'two', 'three']));
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      ['Own', 'two'],
      ['Own', 'three'],
    ]);
    expect(two.again).toBe(two.file);
  });

  it('keeps an empty line inside it where the compile writes one for each empty paragraph', async () => {
    const two = await trip(withOwn(ALERT, single), run(['one', '', 'two']));
    expect(two.file).toBe('# Alpha\n\n> [!NOTE]\n> one\n\n> two');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Block Quote', 'two'],
    ]);
    expect(two.again).toBe(two.file);
  });

  it('says that the compile joins the same style on the next line', async () => {
    const file = '# Alpha\n\nx\n\n> [!TIP]\n> one\n> [!TIP]\n> two';
    const { paragraphs, otherwise } = await trip(withOwn(ALERT), file, true);
    expect(paragraphs.slice(1)).toEqual([
      ['Tip', 'one'],
      ['Tip', 'two'],
    ]);
    expect(otherwise).toEqual([
      'Line 7 starts the style Tip again right after text in it. So the compile writes the text of that style once, around both.',
      'The compile leaves out empty lines before 1 block, the first on line 5.',
    ]);
  });

  it('says the same in a format that writes each empty paragraph', async () => {
    const file = '# Alpha\n\n> [!TIP]\n> one\n> [!TIP]\n> two';
    const { again, paragraphs, otherwise } = await trip(withOwn(ALERT, single), file, true);
    expect(paragraphs).toEqual([
      ['Tip', 'one'],
      ['Tip', 'two'],
    ]);
    expect(again).not.toBe(file);
    expect(otherwise).toEqual([
      'Line 5 starts the style Tip again right after text in it. So the compile writes the text of that style once, around both.',
    ]);
  });

  it('ends inside a paragraph of Markdown, before text in no style', async () => {
    const box = { prefix: '::: note\n', suffix: '\n:::' };
    const text = `${run(['one'])}${PARA}two${PARA}${run(['three'], 1)}`;
    const mixed = await trip(withOwn(box, spaced), text);
    expect(mixed.file).toBe('# Alpha\n\n::: note\none\n:::\ntwo\n> [!TIP]\n> three\n');
    expect(mixed.paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, 'two'],
      ['Tip', 'three'],
    ]);
    expect(mixed.again).toBe(mixed.file);
    const inQuote = '# Alpha\n\n> [!TIP]\n> zero\n::: note\none\n:::\ntwo\nmore';
    const quoted = await trip(withOwn(box, spaced), inQuote, true);
    expect(quoted.paragraphs).toEqual([
      ['Tip', 'zero'],
      ['Own', 'one'],
      [undefined, 'two more'],
    ]);
    expect(quoted.again).toBe(inQuote.replace('two\nmore', 'two more'));
  });

  it('goes on in the style of the line before it, and ends at a quote apart', async () => {
    const text = `${run(['one'], 1)}${PARA}${run(['two'])}`;
    const { file } = await trip(withOwn(ALERT, spaced), text);
    const more = `${file}\n> three\n\nend`;
    const { paragraphs, again } = await trip(withOwn(ALERT, spaced), more, true);
    expect(paragraphs.slice(0, 4)).toEqual([
      ['Tip', 'one'],
      ['Own', 'two'],
      [undefined, ''],
      ['Block Quote', 'three'],
    ]);
    expect(again.startsWith(`${file}\n> three`)).toBe(true);
  });

  it('leaves a quote after it, which has a line with a mark alone, a quote', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\n\n> two\n> \n> three';
    const { paragraphs } = await trip(withOwn(ALERT, spaced), file, true);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Block Quote', 'two'],
      ['Block Quote', 'three'],
    ]);
  });

  it('takes each line in the style of its text inside one item of a list', async () => {
    const text = `${run(['one'])}${PARA}${run(['two'], 1)}`;
    const tip = { paraPrefix: '% ' };
    const two = await trip(withOwn({ paraPrefix: '+ ' }, spaced, tip), text);
    expect(two.file).toBe('# Alpha\n\n+ one\n% two');
    expect(two.paragraphs).toEqual([
      ['Own', 'one'],
      ['Tip', 'two'],
    ]);
    expect(two.again).toBe(two.file);
  });

  it('takes the empty lines between the items of a list', async () => {
    const two = await trip(withOwn({ paraPrefix: '+ ' }, spaced), withSpace(run(['one', 'two'])));
    expect(two.file).toBe('# Alpha\n\n+ one\n\n+ two\n');
    expect(two.again.trimEnd()).toBe(two.file.trimEnd());
  });

  it('starts a style on a line after text in no style, and none inside a run that has no end', async () => {
    const box = { prefix: '::: note\n', suffix: '\n:::' };
    const format = withOwn(box, spaced, { paraPrefix: '% ' });
    const file = '# Alpha\n\n::: note\none\n:::\ntwo\n% three';
    const { paragraphs, again } = await trip(format, file, true);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, 'two'],
      ['Tip', 'three'],
    ]);
    expect(again).toBe(file);
    const open = await trip(format, '# Alpha\n\n::: note\none\n% two\n\n% three', true);
    expect(open.paragraphs).toEqual([
      ['Own', 'one % two'],
      ['Tip', 'three'],
    ]);
  });

  it('ends before a quote after an empty line, beside raw markup and a quote that holds code', async () => {
    const file =
      '# Alpha\n\n> [!NOTE]\n> one\n> two\n\n> three\n\n<b>\nx\n</b>\n\n> ```\n> code\n> ```';
    const { again, paragraphs } = await trip(withOwn(ALERT, spaced), file, true);
    expect(again).toBe(file);
    expect(paragraphs.slice(0, 4)).toEqual([
      ['Own', 'one'],
      ['Own', 'two'],
      [undefined, ''],
      ['Block Quote', 'three'],
    ]);
  });

  it('comes in apart from another run where its marks are bold', async () => {
    const file = '# Alpha\n\n**one\ntwo**\n\n**three**';
    const bold = await trip(withOwn({ prefix: '**', suffix: '**' }, spaced), file, true);
    expect(bold.paragraphs).toEqual([
      ['Own', 'one two'],
      [undefined, ''],
      ['Own', 'three'],
    ]);
    expect(bold.again).toBe('# Alpha\n\n**one two**\n\n**three**');
    expect(bold.otherwise).toEqual([
      'The compile joins 1 wrapped line to the line before, the first on line 4.',
    ]);
  });

  it.each([
    ['one\n> two\n> \n', 'one\n> two\n', 6],
    ['one\n> \n> two\n', 'one\n\n> two\n', 5],
  ])(
    'names a quote mark alone in %j, which the compile does not write',
    async (text, now, line) => {
      const head = '# Alpha\n\n> Note:\n> ';
      const { again, paragraphs, otherwise } = await trip(
        withOwn({ ...ALERT, prefix: '> Note:\n' }, spaced),
        head + text,
        true,
      );
      expect(again).toBe(head + now);
      expect(paragraphs).toEqual([
        ['Own', 'one'],
        ['Own', 'two'],
      ]);
      expect(otherwise).toEqual([
        `Line ${line} is a quote mark alone after text in the style Own. The compile does not write that mark.`,
      ]);
    },
  );

  it('says nothing of a style that starts again in the next item', async () => {
    const file = '# A\n\n\n# B\n\nx\n';
    const held = await blank({ 'a.md': file });
    const { classification } = await ingested(held);
    expect(classification.files[0]!.otherwise).toBeUndefined();
    expect(await compiled(held)).toEqual({ 'a.md': file });
  });

  it.each(['NOTE', 'TIP'])("holds each paragraph of GitHub's own alert %s", async (name) => {
    const alert = `# Alpha\n\n> [!${name}]\n> one\n`;
    const files = { 'a.md': `${alert}> two\n\nend\n`, 'b.md': `${alert}\nend\n` };
    const held = await blank(files);
    await ingested(held);
    expect(await compiled(held)).toEqual(files);
    const model = await modelOf(held, 'GitHub');
    const styles = [];
    for (const { id, metadata } of flatten(model.project.binder)) {
      if (metadata?.custom[FIELD] !== undefined) {
        const document = await model.documents.promises.text(id);
        styles.push(readParagraphs(model.project, document).map(({ style }) => style));
      }
    }
    const own = `${name[0]}${name.slice(1).toLowerCase()}`;
    expect(styles).toEqual([
      ['Heading 1', own, own, undefined],
      ['Heading 1', own, undefined],
    ]);
  });

  it("ends before a plain quote, whose mark GitHub's format writes on the line after it", async () => {
    const held = await inUse({ 'a.md': '# Alpha\n\n> [!NOTE]\n> one\n\n> two\n\nend\n' });
    const { classification } = await ingested(held);
    expect(classification.files[0]!.otherwise).toEqual([
      "The compile writes a quote's mark on 1 empty line after quotes, the first on line 7.",
    ]);
    expect(await compiled(held)).toEqual({
      'a.md': '# Alpha\n\n> [!NOTE]\n> one\n\n> two\n> \nend\n',
    });
  });

  it("parts two of GitHub's alerts, with one empty line more between them", async () => {
    const held = await blank({
      'a.md': '# Alpha\n\n> [!NOTE]\n> one\n\n> [!NOTE]\n> two\n\nend\n',
    });
    const { classification } = await ingested(held);
    expect(classification.files[0]).toMatchObject({
      otherwise: ['The compile writes empty lines more before 1 block, the first on line 6.'],
      problems: [],
    });
    expect(await compiled(held)).toEqual({
      'a.md': '# Alpha\n\n> [!NOTE]\n> one\n\n\n> [!NOTE]\n> two\n\nend\n',
    });
  });

  it('starts again after an empty line that the project keeps as a paragraph', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\n\n> [!NOTE]\n> two';
    const { again, paragraphs, otherwise } = await trip(withOwn(ALERT, single), file, true);
    expect(again).toBe(file);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Own', 'two'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('ends at a quote that holds code', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\n\n> two\n>\n> ```\n> code\n> ```';
    const { paragraphs } = await trip(withOwn(ALERT, spaced), file, true);
    expect(paragraphs[0]).toEqual(['Own', 'one']);
    expect(paragraphs[1]![0]).not.toBe('Own');
  });

  it('ends before a quote, beside two more quotes', async () => {
    const file = '# Alpha\n\n> [!NOTE]\n> one\n\n> two\n\nx\n\n> y\n\n> z';
    const { again, paragraphs, otherwise } = await trip(withOwn(ALERT, spaced), file, true);
    expect(again).toBe(`${file}\n`);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [undefined, ''],
      ['Block Quote', 'two'],
      [undefined, ''],
      [undefined, 'x'],
      ['Block Quote', 'y'],
      [undefined, ''],
      ['Block Quote', 'z'],
    ]);
    expect(otherwise).toEqual([ENDS_IN_BREAK]);
  });
});
