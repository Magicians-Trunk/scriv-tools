import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import {
  annotation,
  codeSpan,
  footnote,
  link,
  PARA,
  preserved,
  rtfDocument,
  struck,
} from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder } from '../project/project.ts';
import { compileModel, readText } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

const bold = (text: string) => `{\\b ${text}}`;
const italic = (text: string) => `{\\i ${text}}`;

const OFF =
  'as Convert rich text to MultiMarkdown is off. To keep it, turn on Convert rich text to MultiMarkdown, or add a character style to the format that writes';

/** The styles that write the marks of bold and italics, beside the fixture's own. */
const STYLES: FixtureStyle[] = [
  { name: 'Strong', id: 'S-STRONG', type: 'Char' },
  { name: 'Emphasis', id: 'S-EMPHASIS', type: 'Char' },
];

const writesLooks = ({ styles }: Scrformat) =>
  void styles!.push(
    { name: 'Strong', id: 'F-STRONG', type: 'Char', prefix: '**', suffix: '**' },
    { name: 'Emphasis', id: 'F-EMPHASIS', type: 'Char', prefix: '*', suffix: '*' },
  );

/** Writes the marks of bold and italics at once too, by a style of their own. */
function writesBoth(format: Scrformat) {
  writesLooks(format);
  format.styles!.push({ name: 'Both', id: 'F-BOTH', type: 'Char', prefix: '***', suffix: '***' });
}

const converts = ({ projectSettings: { options } }: CompileXml) =>
  void (options.convertRichTextToMmd = { convert: true });

function keeps({ projectSettings: { options } }: CompileXml) {
  options.removeFootnotes = false;
  options.removeAnnotations = false;
}

const deletes = ({ projectSettings: { options } }: CompileXml) =>
  void (options.deleteStruckThroughText = true);

/** What the compile of a project warns of. */
async function warned(
  items: FixtureOptions['items'],
  options: Partial<FixtureOptions> = {},
): Promise<CompileWarning[]> {
  const warnings: CompileWarning[] = [];
  const project = await fixtureProject({ items, ...options });
  await compileModel(await readModel(project), { onWarning: (each) => warnings.push(each) });
  return warnings;
}

/** What it warns of one document, A, where the format writes the marks of bold and italics. */
const warnedOf = (text: string, options: Partial<FixtureOptions> = {}) =>
  warned([{ id: 'A', title: 'First', text }], { styles: STYLES, format: writesLooks, ...options });

/** The fixes for text in bold and italics at once, in the style of bold. */
const bothFixes = async (options: Partial<FixtureOptions> = {}) =>
  (await warnedOf(bold(italic('two')), options)).map(({ fix }) => fix);

/** How many looks it warns of in a document, where the compile keeps the notes unless told. */
const looks = async (text: string, options: Partial<FixtureOptions> = { compile: keeps }) =>
  (await warnedOf(text, options)).length;

/** A document's text in a character style, as Scrivener saves it, by the style's place in its list. */
const inStyle = (at: number, text: string) => `<$Scr_Cs::${at}>${text}<!$Scr_Cs::${at}>`;

/** Has the format delete the text of a style. */
const drops =
  (type: 'Char' | 'Para', name: string) =>
  ({ styles }: Scrformat) =>
    void styles!.push({ name, id: 'F-GONE', type, deleteText: true });

/** What the compile writes and warns of one document, whose text is in these styles by their order. */
async function compiledStyled(
  text: string,
  options: Partial<FixtureOptions> = {},
  markdown?: MarkdownStyle,
) {
  const found: string[] = [];
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'First', styles: ['S-STRONG', 'S-KEY', 'S-CODESPAN'], text }],
    styles: [...STYLES, { name: 'Keyboard', id: 'S-KEY', type: 'Char' }],
    format: writesLooks,
    compile: keeps,
    ...options,
  });
  const key = project.styles.find(({ name }) => name === 'Keyboard')!;
  key.format = readDocumentText(rtfDocument(bold('Attributes')));
  const model = await readModel(project);
  const format = { ...model.format, ...(markdown && { markdown }) };
  const file = await compileModel(
    { ...model, format },
    {
      onWarning: ({ message }) => found.push(message),
    },
  );
  return { file, found };
}

describe('a compile that writes a look by its style', () => {
  it.each([
    ['text that its style makes bold', inStyle(0, bold('two')), '**two**'],
    ['a footnote', `one${footnote(inStyle(0, bold('two')))}`, '**two**'],
    ['Preserve Formatting', inStyle(0, preserved(bold('two'))), '**two**'],
    [
      'code between bold words',
      `${inStyle(0, bold('run '))}${inStyle(2, bold('vp'))}${inStyle(0, bold(' now'))}`,
      '**run **`vp`** now**',
    ],
    ['a style that is bold by design', inStyle(1, bold('two')), 'two'],
  ])('says nothing of the bold in %s', async (_, text, written) => {
    const { file, found } = await compiledStyled(text);
    expect(file).toContain(written);
    expect(found).toEqual([]);
  });

  it.each([
    ['code beside bold words', `${inStyle(0, bold('run '))}${inStyle(2, bold('vp'))}`],
    ['a footnote in bold text', inStyle(0, `one${footnote(bold('two'))}`)],
    ['italics in bold text', inStyle(0, italic(bold('two')))],
  ])('warns of what the file does not show, in %s', async (_, text) => {
    expect((await compiledStyled(text)).found).toHaveLength(1);
  });

  it('says nothing of bold code where the marks of bold go around code', async () => {
    const text = `${inStyle(0, bold('run'))}${bold(' ')}${inStyle(2, bold('vp'))}`;
    const { file, found } = await compiledStyled(text, {}, { looksAroundCode: true });
    expect(file).toContain('**run `vp`**');
    expect(found).toEqual([]);
  });

  it('warns of text in the style that means bold, where the format does not have that style', async () => {
    const text = inStyle(0, 'two');
    const found = await warned([{ id: 'A', title: 'First', styles: ['S-STRONG'], text }], {
      styles: STYLES,
    });
    expect(found.map(({ message }) => message)).toEqual([
      expect.stringMatching(/^The compile leaves out the bold in "First"/),
    ]);
  });

  it('warns of bold in a code block, whose marks are words of the code', async () => {
    const text = `<$Scr_Ps::0>${bold('two')}<!$Scr_Ps::0>`;
    const found = await warned([{ id: 'A', title: 'First', styles: ['S-CODEBLOCK'], text }], {
      styles: STYLES,
      format: writesLooks,
    });
    expect(found.map(({ fix }) => fix)).toEqual([undefined]);
  });

  it('says nothing of text that a style deletes', async () => {
    const key = { format: drops('Char', 'Keyboard') };
    expect((await compiledStyled(`a ${inStyle(1, italic('two'))}`, key)).found).toEqual([]);
    const block = await warned(
      [
        {
          id: 'A',
          title: 'First',
          styles: ['S-GONE'],
          text: `<$Scr_Ps::0>${bold('two')}<!$Scr_Ps::0>`,
        },
      ],
      {
        styles: [{ name: 'Gone', id: 'S-GONE', type: 'Para' }],
        format: drops('Para', 'Gone'),
      },
    );
    expect(block).toEqual([]);
  });
});

describe('a compile that leaves out a look', () => {
  it('names the notes of an item that hold it, and offers no change to its text', async () => {
    const item = { id: 'A', title: 'First', text: `one ${italic('two')}`, notes: bold('three') };
    const found = await warned([item], {
      styles: STYLES,
      format: (model) => {
        writesLooks(model);
        for (const layout of model.sectionLayouts) {
          layout.include = { ...layout.include, notes: true };
        }
      },
    });
    expect(found.map(({ message, fix }) => [message.split(',')[0], fix?.kind])).toEqual([
      ['The compile leaves out the italics in "First"', 'look-style'],
      ['The compile leaves out the bold in the notes of "First"', undefined],
    ]);
  });

  it('warns once for each document and look, with how to keep it', async () => {
    const found = await warned([
      { id: 'A', title: 'First', text: `${bold('one')} ${bold('two')} ${italic('three')}` },
      { id: 'B', title: 'Second', text: `${bold('one')} ${struck('two')}` },
      { id: 'C', title: 'Third', text: 'plain' },
    ]);
    expect(found).toEqual([
      {
        message: `The compile leaves out the bold in "First", ${OFF} ** before and after its text.`,
        item: 'A',
      },
      {
        message: `The compile leaves out the italics in "First", ${OFF} * before and after its text.`,
        item: 'A',
      },
      {
        message: `The compile leaves out the bold in "Second", ${OFF} ** before and after its text.`,
        item: 'B',
      },
      {
        message:
          'The compile leaves out the strikethrough in "Second", as Convert rich text to MultiMarkdown is off. To keep it, add a character style to the format that writes ~~ before and after its text.',
        item: 'B',
      },
    ]);
  });

  it('offers the style of the format that writes the marks', async () => {
    expect(await warnedOf(`one ${bold('two')}`)).toEqual([
      {
        message:
          'The compile leaves out the bold in "First", as Convert rich text to MultiMarkdown is off. To keep it, give the text the style "Strong".',
        item: 'A',
        fix: { kind: 'look-style', look: 'bold', style: 'Strong', document: 'A' },
      },
    ]);
  });

  it('offers no style where all of the text is in code or in another style', async () => {
    const item = {
      id: 'A',
      title: 'First',
      styles: ['S-SPAN'],
      text: codeSpan(0, bold('two')),
    };
    const styles = [...STYLES, { name: 'Code Span', id: 'S-SPAN', type: 'Char' as const }];
    const found = await warned([item], { styles, format: writesLooks });
    expect(found).toEqual([
      {
        message:
          'The compile leaves out the bold in "First", as Convert rich text to MultiMarkdown is off. The text is in code, or in another character style, and text takes one style. Take the bold off, or give the text the style "Strong" alone. To keep bold and italics at once, add a character style to the project, and have the format write *** before and after its text.',
        item: 'A',
      },
    ]);
  });

  it('offers the style of bold with italics, where the project and its format can take it', async () => {
    const strong = { kind: 'look-style', look: 'bold', style: 'Strong', document: 'A' };
    expect(await bothFixes()).toEqual([
      strong,
      { kind: 'both-looks-style', style: 'Strong Emphasis' },
    ]);
    const named = { name: 'Strong Emphasis', id: 'S-NAMED' };
    expect(await bothFixes({ styles: [...STYLES, { ...named, type: 'Para' }] })).toEqual([
      strong,
      undefined,
    ]);
    // A style of that name with another look is the person's own.
    expect(await bothFixes({ styles: [...STYLES, { ...named, type: 'Char' }] })).toEqual([
      strong,
      undefined,
    ]);
    const format = readDocumentText(rtfDocument(bold(italic('sample'))));
    expect(await bothFixes({ styles: [...STYLES, { ...named, type: 'Char', format }] })).toEqual([
      strong,
      { kind: 'both-looks-style', style: 'Strong Emphasis' },
    ]);
    const writesOther = (design: Scrformat) => {
      writesLooks(design);
      design.styles!.push({ ...named, type: 'Char', prefix: '<b>', suffix: '</b>' });
    };
    expect(await bothFixes({ format: writesOther })).toEqual([strong, undefined]);
  });

  it('offers the style of bold with italics that the project has, for text in both', async () => {
    const both: FixtureStyle = { name: 'Both', id: 'S-BOTH', type: 'Char' };
    const found = await warned(
      [{ id: 'A', title: 'First', styles: ['S-STRONG'], text: inStyle(0, italic('two')) }],
      { styles: [...STYLES, both], format: writesBoth },
    );
    expect(found).toEqual([
      {
        message:
          'The compile leaves out the italics in "First", as Convert rich text to MultiMarkdown is off. To keep it, give the text the style "Both".',
        item: 'A',
        fix: { kind: 'look-style', look: 'italic', style: 'Both', isOfBoth: true, document: 'A' },
      },
    ]);
  });

  it('warns of the looks in the notes that it writes, and in Preserve Formatting', async () => {
    expect(await looks(`one${footnote(bold('two'))}`)).toBe(1);
    expect(await looks(`one${annotation(bold('two'))}`)).toBe(1);
    expect(await looks(`one${preserved(italic('two'))}`)).toBe(1);
    const linked = link('https://example.com', bold('two'));
    expect(await looks(`one${footnote(linked)}`)).toBe(1);
    expect(await looks(linked)).toBe(1);
    const both = `one${footnote(bold('two'))}${annotation(bold('two'))}`;
    expect(await looks(both, {})).toBe(0);
  });

  it('says nothing of spaces, of struck text that it deletes, or of rich text that it converts', async () => {
    expect(await warnedOf(`one${bold(' ')}two`)).toEqual([]);
    expect(await warnedOf(`one ${struck('two')}`, { compile: deletes })).toEqual([]);
    expect(await warnedOf(`one ${bold('two')}`, { compile: converts })).toEqual([]);
  });

  it('names no style to add for bold and italics at once, where the project has one', async () => {
    const found = await warned(
      [{ id: 'A', title: 'First', styles: ['S-SPAN'], text: codeSpan(0, bold('two')) }],
      {
        styles: [
          ...STYLES,
          { name: 'Both', id: 'S-BOTH', type: 'Char' },
          { name: 'Code Span', id: 'S-SPAN', type: 'Char' },
        ],
        format: writesBoth,
      },
    );
    expect(found.map(({ message }) => message)).toEqual([
      expect.stringMatching(/give the text the style "Strong" alone\.$/),
    ]);
  });

  it('names the document that holds the text, where another includes it', async () => {
    const found = await warned([{ id: 'A', title: 'First', text: '<$include:Beta>' }], {
      topLevel: [{ id: 'B', title: 'Beta', text: bold('two'), include: false }],
    });
    expect(found.map(({ item }) => item)).toEqual(['B']);
    expect(found[0]!.message).toContain('"Beta"');
  });

  it('warns once of a document that compiles and is included too', async () => {
    const found = await warned([
      { id: 'A', title: 'First', text: `<$include:Beta>${PARA}` },
      { id: 'B', title: 'Beta', text: bold('two') },
    ]);
    expect(found.map(({ item }) => item)).toEqual(['B']);
  });

  it('warns in the text of one document', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'First', text: bold('a') }] });
    const warnings: CompileWarning[] = [];
    const model = await readModel(project);
    const item = findItem(indexBinder(project.binder), 'A');
    await readText(model, item, { onWarning: (each) => warnings.push(each) });
    expect(warnings.map(({ item: about }) => about)).toEqual(['A']);
  });

  it('warns of struck text that it converts once for each document, with how to keep it', async () => {
    const found = await warned(
      ['A', 'B'].map((id) => ({ id, title: id, text: `one ${struck('two')}` })),
      { compile: converts },
    );
    expect(found.map(({ item, setting }) => [item, setting?.id])).toEqual([
      ['A', 'text-to-markdown/strikethrough'],
      ['B', 'text-to-markdown/strikethrough'],
    ]);
    expect(found[0]!.message).toContain(
      'To keep it, give the text a character style that writes ~~ before and after its text. It is in "A".',
    );
  });
});
