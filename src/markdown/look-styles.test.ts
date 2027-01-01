import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureStyle, FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { openInMemory } from '../project/project.ts';
import { lookedText, lookStyles, shownLooks, withLookStyle } from './look-styles.ts';
import type { LookStyles } from './look-styles.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleRoles } from './style-mapping.ts';

/** A character style of the format, by its name and the marks before and after its text. */
type Written = [name: string, prefix: string, suffix?: string];

/** A project whose format writes these marks for these styles. */
const written = (styles: Written[], options: Partial<FixtureOptions> = {}) =>
  fixtureProject({
    items: [],
    styles: styles.map(([name]): FixtureStyle => ({ name, id: `S-${name}`, type: 'Char' })),
    format: ({ styles: held }: Scrformat) => {
      for (const [name, prefix, suffix = prefix] of styles) {
        held!.push({ name, id: `F-${name}`, type: 'Char', prefix, suffix });
      }
    },
    ...options,
  });

/** The styles for looks of such a project. */
async function found(styles: Written[], options?: Partial<FixtureOptions>) {
  const project = await written(styles, options);
  return await lookStyles(project, styleRoles(project));
}

const deletesStruck: FixtureOptions['compile'] = ({ projectSettings: { options } }) =>
  void (options.deleteStruckThroughText = true);

const lacksFormat: FixtureOptions['compile'] = (settings) =>
  void (settings.lastUsedFormats = { mmd: 'GONE' });

const converts: FixtureOptions['compile'] = ({ projectSettings: { options } }) =>
  void (options.convertRichTextToMmd = { convert: true });

describe('the styles that stand for looks', () => {
  it('are those whose marks Markdown reads as each look, whatever their names', async () => {
    expect(
      await found([
        ['Loud', '__'],
        ['Soft', '_'],
        ['Both', '**_', '_**'],
        ['Gone', '~~'],
        ['Keyboard', '<kbd>', '</kbd>'],
        ['Uneven', '**', '*'],
      ]),
    ).toEqual({ bold: 'Loud', italic: 'Soft', boldItalic: 'Both', strike: 'Gone' });
  });

  it('are the styles of the roles before others with the same marks', async () => {
    const styles: Written[] = [
      ['Loud', '**'],
      ['Strong', '**'],
      ['Soft', '*'],
      ['Emphasis', '*'],
    ];
    expect(await found(styles)).toEqual({ bold: 'Strong', italic: 'Emphasis' });
  });

  it('are none that the project lacks, or that delete their text', async () => {
    const lacks = await found([['Loud', '**']], { styles: [] });
    expect(lacks).toEqual({});
    const deletes = await found([], {
      styles: [{ name: 'Loud', id: 'S-L', type: 'Char' }],
      format: ({ styles }) =>
        void styles!.push({
          name: 'Loud',
          id: 'F-L',
          type: 'Char',
          prefix: '**',
          suffix: '**',
          deleteText: true,
        }),
    });
    expect(deletes).toEqual({});
  });

  it('leave struck text alone where the compile deletes it', async () => {
    expect(await found([['Gone', '~~']], { compile: deletesStruck })).toEqual({});
  });

  it('are none where the compile converts rich text, or the project has none to compile with', async () => {
    expect(await found([['Loud', '**']], { compile: converts })).toBeUndefined();
    expect(await found([['Loud', '**']], { neverCompiled: true })).toBeUndefined();
  });
});

describe('the styles that stand for looks, with no format to read', () => {
  it('are none where the project lacks its format', async () => {
    expect(await found([['Loud', '**']], { compile: lacksFormat })).toBeUndefined();
  });

  it('are none where the compile settings hold what scriv-tools does not read', async () => {
    const { dir, files } = fixtureFiles({ items: [] });
    const file = `${dir}/Settings/compile.xml`;
    const settings = await files.promises.readFile(file, 'utf8');
    await files.promises.writeFile(
      file,
      settings.replace('<CompileSettings>', '<CompileSettings Made="Elsewhere">'),
    );
    const project = await openInMemory(dir, files);
    expect(await lookStyles(project, styleRoles(project))).toBeUndefined();
  });

  it('stop on a format whose read fails', async () => {
    const { project, locked } = await unreadVersion(fixtureFiles({ items: [] }));
    const format = 'Settings/Compile Formats/Fixture-Format.scrformat';
    locked.add(format);
    await expect(lookStyles(project, styleRoles(project))).rejects.toThrow(refusalOf(format));
  });
});

describe('text in looks', () => {
  const STYLES: LookStyles = { bold: 'Strong', italic: 'Emphasis', strike: 'Gone' };
  const ALL: LookStyles = { ...STYLES, boldItalic: 'Both' };

  it('shows its direct formatting and what its style stands for', () => {
    expect([...shownLooks({ style: 'Both', strike: true }, ALL)].toSorted()).toEqual([
      'bold',
      'italic',
      'strike',
    ]);
    expect([...shownLooks({ style: 'Gone' }, ALL)]).toEqual(['strike']);
    expect([...shownLooks({ style: 'Emphasis' }, ALL)]).toEqual(['italic']);
    expect([...shownLooks({ style: 'Keyboard' }, ALL)]).toEqual([]);
    expect([...shownLooks({ style: 'Strong' })]).toEqual([]);
  });

  it('takes the style that stands for the most of them, and the rest as formatting', () => {
    expect(lookedText(new Set(['bold']), undefined, STYLES)).toEqual({ style: 'Strong' });
    expect(lookedText(new Set(['bold', 'italic']), 'Emphasis', ALL)).toEqual({ style: 'Both' });
    expect(lookedText(new Set(['bold', 'italic']), 'Emphasis', STYLES)).toEqual({
      style: 'Emphasis',
      bold: true,
    });
    expect(lookedText(new Set(['italic']), 'Strong', STYLES)).toEqual({ style: 'Emphasis' });
    expect(lookedText(new Set(), 'Strong', STYLES)).toEqual({});
  });

  it('keeps a style that stands for no look, and plain formatting with no style for it', () => {
    expect(lookedText(new Set(['bold']), 'Keyboard', STYLES)).toEqual({
      style: 'Keyboard',
      bold: true,
    });
    expect(lookedText(new Set(['bold']), undefined)).toEqual({ bold: true });
  });
});

/** The roles of a project whose compile writes the marks of Strong and Emphasis. */
async function roles() {
  const project = await written([
    ['Strong', '**'],
    ['Emphasis', '*'],
    ['Gone', '~~'],
    ['Keyboard', '<kbd>', '</kbd>'],
  ]);
  const plain = styleRoles(project);
  return { ...plain, looks: (await lookStyles(project, plain))! };
}

/** The pieces of one paragraph after its Markdown is changed. */
async function changed(text: WrittenParagraph['text'], change: (markdown: string) => string) {
  const by = await roles();
  const before = [{ text }];
  const [now] = markdownParagraphs(
    readMarkdown(change(paragraphsMarkdown(before, by))),
    before,
    by,
  );
  return now!.text;
}

describe('Markdown over text in the styles that stand for looks', () => {
  it('shows their marks', async () => {
    const text = [
      { text: 'a', style: 'Strong' },
      { text: ' and ' },
      { text: 'b', style: 'Emphasis' },
      { text: ' and ' },
      { text: 'c', style: 'Gone' },
      { text: ' and ' },
      { text: 'd', style: 'Keyboard' },
    ];
    expect(paragraphsMarkdown([{ text }], await roles())).toBe('**a** and *b* and ~~c~~ and d\n');
  });

  it('takes typed marks as those styles', async () => {
    expect(await changed([{ text: 'one' }], () => 'one **two** *three* ~~four~~\n')).toEqual([
      { text: 'one ' },
      { text: 'two', style: 'Strong' },
      { text: ' ' },
      { text: 'three', style: 'Emphasis' },
      { text: ' ' },
      { text: 'four', style: 'Gone' },
    ]);
  });

  it('takes the style off with its marks, and keeps another style', async () => {
    const text = [
      { text: 'one', style: 'Strong' },
      { text: ' ' },
      { text: 'key', style: 'Keyboard' },
    ];
    expect(await changed(text, (markdown) => markdown.replaceAll('*', ''))).toEqual([
      { text: 'one ' },
      { text: 'key', style: 'Keyboard' },
    ]);
  });

  it('keeps the space at the edge of a style, which shows outside its marks', async () => {
    const text = [{ text: 'one ', style: 'Strong' }, { text: 'two' }];
    expect(await changed(text, (markdown) => markdown.replace('two', 'three'))).toEqual([
      { text: 'one ', style: 'Strong' },
      { text: 'three' },
    ]);
  });

  it('keeps a line break in the style of the text beside it, for as long as that has it', async () => {
    const text = [{ text: 'one\u2028two', style: 'Strong' }];
    expect(await changed(text, (markdown) => markdown.replace('two', 'three'))).toEqual([
      { text: 'one\u2028three', style: 'Strong' },
    ]);
    expect(await changed(text, (markdown) => markdown.replaceAll('*', ''))).toEqual([
      { text: 'one\u2028two' },
    ]);
  });
});

describe('text put in the style of a look', () => {
  it('leaves the spaces at its ends plain, and all other text as it is', async () => {
    const by = await roles();
    const paragraphs: WrittenParagraph[] = [
      {
        text: [
          { text: ' one ', bold: true },
          { text: 'two', bold: true, style: 'Keyboard' },
          { text: 'three', italic: true },
          { text: 'four', style: 'Emphasis', bold: true },
        ],
      },
      { text: [{ text: 'five', bold: true }], style: 'Code Block' },
      { text: [{ text: 'six' }] },
    ];
    expect(withLookStyle(paragraphs, 'bold', by)).toEqual([
      {
        text: [
          { text: ' ' },
          { text: 'one', style: 'Strong' },
          { text: ' ' },
          { text: 'two', bold: true, style: 'Keyboard' },
          { text: 'three', italic: true },
          { text: 'four', style: 'Emphasis', bold: true },
        ],
      },
      { text: [{ text: 'five', bold: true }], style: 'Code Block' },
      { text: [{ text: 'six' }] },
    ]);
    const { looks: _looks, ...plain } = by;
    expect(withLookStyle(paragraphs, 'bold', plain)).toEqual(paragraphs);
  });
});
