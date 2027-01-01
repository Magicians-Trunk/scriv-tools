import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { formatOf, opened, withLayout } from '../../test/format-design-project.ts';
import { plainDocument, readDocumentText } from '../document/document.ts';
import { layoutLooks } from './layout-looks.ts';
import { headingTagOf } from '../rtf/markup.ts';
import { readFormatFile, writeFormat } from './compile-format.ts';
import { COMMENT_FORMAT } from './design-options.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign, StyleDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import type { FormatStyleModel } from './scrformat-layouts.ts';
import { writeScrformat } from './scrformat.ts';
import type { Scrformat } from './scrformat.ts';
import { DEEPEST_HEADER_LEVEL, setStyleLook, styleLookDesign } from './style-look.ts';

/** The project and its format, with a function that changes the format's design. */
async function changing() {
  const { project } = await opened();
  const found = await formatOf(project);
  const change = (given: Partial<FormatDesign>) => setFormatDesign(project, found, given);
  return { found, model: found.model, change, design: () => readFormatDesign(found) };
}

/** A sample of a style as Scrivener's own format Ebook has one, with a header level. */
const WITH_LEVEL = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
\pard\pardirnatural\partightenfactor0

\f0\fs24 \cf0 <$Scr_H::2>Attributes<!$Scr_H::2>}`;

/** Gives the first style of the format a sample, and changes its design. */
async function styleChanging(sample = WITH_LEVEL) {
  const made = await changing();
  const [style] = made.model.styles!;
  style!.type = 'Para+Char';
  style!.format = readDocumentText(sample);
  const design = () => made.design().styles[0]!;
  const change = (given: Partial<StyleDesign>) => {
    const [first, ...others] = made.design().styles;
    return made.change({ styles: [{ ...first!, ...given }, ...others] });
  };
  const levels = () =>
    style!.format!.paragraphs.flatMap(({ content }) =>
      content.flatMap((node) => headingTagOf(node) ?? []),
    );
  return { ...made, style: style!, design, change, levels };
}

describe('the look of a style', () => {
  it('has the bold, the italics and the header level of its sample', async () => {
    const { design } = await styleChanging();
    expect(design()).toMatchObject({ bold: false, italic: false, headerLevel: 2 });
  });

  it('changes its bold and italics, and keeps the rest of the sample', async () => {
    const { change, design, found } = await styleChanging();
    const before = writeFormat(found);
    await change({ bold: true });
    await change({ italic: true });
    expect(design()).toMatchObject({ bold: true, italic: true, headerLevel: 2 });
    await change({ italic: false });
    expect(design()).toMatchObject({ bold: true, italic: false });
    await change({ bold: false });
    expect(design()).toMatchObject({ bold: false, italic: false, headerLevel: 2 });
    expect(before).toContain('<$Scr_H::2>Attributes<!$Scr_H::2>');
  });

  it('changes its header level, with the tags around the text, and takes them off', async () => {
    const { change, design, levels } = await styleChanging();
    await change({ headerLevel: 3 });
    expect(design().headerLevel).toBe(3);
    expect(levels()).toEqual([
      { level: 3, closing: false },
      { level: 3, closing: true },
    ]);
    await change({ headerLevel: 0 });
    expect(design().headerLevel).toBe(0);
    expect(levels()).toEqual([]);
    await change({ bold: true, headerLevel: 1 });
    expect(design()).toMatchObject({ bold: true, headerLevel: 1 });
    await change({ bold: false, italic: true, headerLevel: 4 });
    expect(design()).toMatchObject({ bold: false, italic: true, headerLevel: 4 });
  });

  it.each(['bold', 'italic'] as const)(
    'takes a header level while its text is %s',
    async (look) => {
      const { change, design, levels } = await styleChanging();
      await change({ headerLevel: 0 });
      await change({ [look]: true });
      await change({ headerLevel: 2 });
      expect(design()).toMatchObject({ bold: false, italic: false, headerLevel: 2, [look]: true });
      expect(levels()).toEqual([
        { level: 2, closing: false },
        { level: 2, closing: true },
      ]);
    },
  );

  it('has no header level in a character style', async () => {
    const { change, design, style } = await styleChanging();
    style.type = 'Char';
    expect(design().headerLevel).toBeUndefined();
    expect(design().bold).toBe(false);
    await expect(change({ headerLevel: 1 })).rejects.toThrow(
      `The style "${style.name}" has no paragraph formatting of its own to give a header level.`,
    );
  });

  it('becomes a style of characters, and gets its spacing and its level back with its type', async () => {
    const { change, design, style, found } = await styleChanging();
    style.format!.paragraphs[0]!.format.spaceBefore = 240;
    const before = writeFormat(found);
    await change({ type: 'Char' });
    expect(design().type).toBe('Char');
    expect(design().spaceBefore).toBeUndefined();
    expect(design().headerLevel).toBeUndefined();
    await change({ type: 'Para+Char' });
    expect(writeFormat(found)).toBe(before);
    await expect(change({ type: 'Char', headerLevel: 5 })).rejects.toThrow(
      'has no paragraph formatting of its own to give a header level.',
    );
  });

  it('refuses a look where the style has no text to show one', async () => {
    const { change, design, style } = await styleChanging();
    delete style.format;
    expect(design().bold).toBeUndefined();
    await expect(change({ bold: true })).rejects.toThrow(
      `The style "${style.name}" has no formatting of its own to make bold or italic.`,
    );
    style.format = plainDocument('');
    expect(design().italic).toBeUndefined();
  });
});

/** The compile formats that the fixtures hold, as Scrivener wrote them. */
const FIXTURES = path.resolve(import.meta.dirname, '../../test/fixtures');
const scrivenerFormats = fs
  .readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.scrformat'))
  .map((file) => path.join(FIXTURES, file));

/** The styles of a format that have a header level, with the level. */
const headingStyles = ({ styles = [] }: Scrformat) =>
  styles.flatMap((style) => {
    const { headerLevel: level = 0 } = styleLookDesign(style);
    return level === 0 ? [] : [{ style, level }];
  });

/** The tags of a style's sample, in order, with a word for its text. */
const tagsOf = ({ format }: FormatStyleModel) =>
  format!.paragraphs.flatMap(({ content }) =>
    content.map((node) => (node.kind === 'tag' ? node.source : node.kind)),
  );

describe('the header level of a style in a format from Scrivener', () => {
  it.each(scrivenerFormats.map((file) => [path.relative(FIXTURES, file), file] as const))(
    'changes in the tags that are there, and back to the same bytes: %s',
    async (_, file) => {
      const found = await readFormatFile(file);
      const before = writeScrformat(found.model);
      for (const { style, level } of headingStyles(found.model)) {
        const tags = tagsOf(style);
        const other = (level % DEEPEST_HEADER_LEVEL) + 1;
        setStyleLook(style, { headerLevel: other });
        expect(tagsOf(style)).toEqual(
          tags.map((tag) => tag.replace(`$Scr_H::${level}>`, () => `$Scr_H::${other}>`)),
        );
        setStyleLook(style, { headerLevel: level });
        expect(writeScrformat(found.model)).toBe(before);
        // A level that goes and comes back stands after the tag for Keep with Next, as it stood.
        const own = structuredClone(style.format);
        setStyleLook(style, { headerLevel: 0 });
        setStyleLook(style, { headerLevel: level });
        expect(tagsOf(style)).toEqual(tags);
        style.format = own;
      }
    },
  );

  it('is there in a style of some of them', async () => {
    const found = await Promise.all(scrivenerFormats.map((file) => readFormatFile(file)));
    expect(found.flatMap(({ model }) => headingStyles(model)).length).toBeGreaterThan(0);
  });
});

describe('the new options of a format', () => {
  it('pads the top of a page with lines, and takes the setting out at 0', async () => {
    const { found, model, change, design } = await changing();
    const before = writeFormat(found);
    const layout = () => model.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
    const padded = (pagePadding: number) => change(withLayout({ pagePadding })(design()));
    expect(design().layouts[1]!.pagePadding).toBe(0);
    await padded(4);
    expect(layout().pagePadding).toBe(4);
    expect(writeFormat(found)).toContain('<PagePadding>4</PagePadding>');
    await padded(0);
    expect(design().layouts[1]!.pagePadding).toBe(0);
    expect(writeFormat(found)).toBe(before);
  });

  it('sets Convert to plain text to each choice whose name a format of Scrivener has', async () => {
    const { model, change, design } = await changing();
    const held = () => model.transformations?.plainTextConversion;
    delete model.transformations;
    expect(design().plainTextConversion).toBe('Off');
    for (const conversion of ['Para', 'Spacing+Indents', 'Script', 'Script+Margin']) {
      await change({ plainTextConversion: conversion });
      expect(held()).toEqual({ state: 'On', conversion });
      expect(design().plainTextConversion).toBe(conversion);
    }
    await change({ plainTextConversion: 'Off' });
    expect(held()).toEqual({ state: 'Off', conversion: 'Script+Margin' });
  });

  it('turns off a conversion that the format never had', async () => {
    const { model, change } = await changing();
    delete model.transformations;
    await change({ plainTextConversion: 'Off' });
    expect(model.transformations).toBeUndefined();
  });

  it('keeps a conversion that it does not write, and refuses a new one', async () => {
    const { model, change, design } = await changing();
    model.transformations = { plainTextConversion: { state: 'On', conversion: 'Other' } };
    expect(design().plainTextConversion).toBe('Other');
    await change({ plainTextConversion: 'Other', removeSmartPunctuation: true });
    expect(model.transformations.plainTextConversion!.conversion).toBe('Other');
    await expect(change({ plainTextConversion: 'All' })).rejects.toThrow(
      'No format from Scrivener shows how it writes the plain text conversion "All". Give Off, Para, Spacing+Indents, Script or Script+Margin.',
    );
  });

  it('turns the indent for each outline level on and off, and changes it', async () => {
    const { model, change, design } = await changing();
    delete model.transformations;
    expect(design()).toMatchObject({ outlineIndent: false, outlineIndentPoints: 18 });
    await change({ outlineIndent: true });
    expect(model.transformations!.outlineIndent).toEqual({ state: 'On', indent: '18.0' });
    await change({ outlineIndentPoints: 29.5 });
    expect(model.transformations!.outlineIndent).toEqual({ state: 'On', indent: '29.5' });
    await change({ outlineIndent: false });
    expect(model.transformations!.outlineIndent).toEqual({ state: 'Off', indent: '29.5' });
  });

  it('turns the format for comments on and off, and keeps its text', async () => {
    const { model, change, design } = await changing();
    const held = () => model.footnotesAndComments!.comments!.commentFormat;
    await change({ commentTemplate: '[<$cmt>]' });
    expect(design()).toMatchObject({ useCommentFormat: true, commentTemplate: '[<$cmt>]' });
    await change({ useCommentFormat: false });
    expect(held()).toMatchObject({ use: false, template: '[<$cmt>]' });
    expect(design()).toMatchObject({ useCommentFormat: false, commentTemplate: '[<$cmt>]' });
    await change({ useCommentFormat: true });
    expect(held()).toMatchObject({ use: true, template: '[<$cmt>]' });
  });

  it('turns on the format for comments of a format that has none', async () => {
    const { found, model, change, design } = await changing();
    delete model.footnotesAndComments;
    expect(design().useCommentFormat).toBe(false);
    await change({ useCommentFormat: true });
    expect(design()).toMatchObject({ useCommentFormat: true, commentTemplate: COMMENT_FORMAT });
    expect(writeFormat(found)).toContain(
      '<CommentFormatString Use="Yes">[&lt;$lnk&gt;]{&lt;$cmt&gt;}</CommentFormatString>',
    );
  });

  it('sets the LaTeX options, and takes an empty one out of the file', async () => {
    const { model, change, design } = await changing();
    delete model.mmd;
    const empty = { latexHeader: '', latexBeginDocument: '', latexFooter: '' };
    expect(design()).toMatchObject({ ...empty, latexDocumentClass: '' });
    const given = {
      latexDocumentClass: 'Custom',
      latexHeader: '\\documentclass{memoir}\n',
      latexBeginDocument: '\\begin{document}',
      latexFooter: '\\end{document}',
    };
    await change(given);
    expect(design()).toMatchObject(given);
    expect(model.mmd).toEqual({ metadata: [], ...given });
    await expect(change({ latexDocumentClass: 'Letter' })).rejects.toThrow(
      'No format from Scrivener has the LaTeX document class "Letter". Give None, Article, Manuscript, Memoir, Tufte Book or Custom.',
    );
    await change(empty);
    expect(model.mmd).toEqual({ metadata: [], latexDocumentClass: 'Custom' });
  });

  it("takes the LaTeX document class None, and writes it as Scrivener's manual's formats do", async () => {
    const { found, model, change, design } = await changing();
    await change({ latexDocumentClass: 'None' });
    expect(design().latexDocumentClass).toBe('None');
    expect(elementIn(writeFormat(found), 'LaTeXDocumentClass')).toBe(
      '<LaTeXDocumentClass>None</LaTeXDocumentClass>',
    );
    await change({ latexDocumentClass: 'Memoir' });
    expect(model.mmd!.latexDocumentClass).toBe('Memoir');
  });

  it('says which matter the counts leave out, and whether they take the main text', async () => {
    const { model, change, design } = await changing();
    delete model.statistics;
    const off = { countMainText: false, excludeFrontMatter: false, excludeBackMatter: false };
    const on = { countMainText: true, excludeFrontMatter: true, excludeBackMatter: true };
    expect(design()).toMatchObject(off);
    await change(on);
    expect(model.statistics).toEqual(on);
    await change({ excludeBackMatter: false });
    expect(design()).toMatchObject({ ...on, excludeBackMatter: false });
  });

  it('turns post-processing on and off, and keeps its settings', async () => {
    const { model, change, design } = await changing();
    model.postProcessing = { enabled: false, type: 'Path', path: '/bin/true' };
    expect(design().postProcess).toBe(false);
    await change({ postProcess: true });
    expect(model.postProcessing).toEqual({ enabled: true, type: 'Path', path: '/bin/true' });
    delete model.postProcessing;
    expect(design().postProcess).toBe(false);
    await change({ postProcess: true });
    expect(model.postProcessing).toEqual({ enabled: true, type: 'Script' });
  });

  it('sets the texts of post-processing, and takes an empty one away', async () => {
    const { model, change, design } = await changing();
    delete model.postProcessing;
    const texts = {
      postProcessScript: 'tr a b < "$1"',
      postProcessShell: '/bin/sh',
      postProcessPath: '/bin/cat',
      postProcessArguments: '-o "a b"',
      postProcessEnvironment: '/opt/bin',
    };
    await change(texts);
    expect(model.postProcessing).toEqual({
      enabled: false,
      type: 'Script',
      script: 'tr a b < "$1"',
      shell: '/bin/sh',
      path: '/bin/cat',
      args: '-o "a b"',
      env: '/opt/bin',
    });
    expect(design()).toMatchObject(texts);
    await change({
      postProcessScript: '',
      postProcessShell: '',
      postProcessPath: '',
      postProcessArguments: '',
      postProcessEnvironment: '',
    });
    expect(model.postProcessing).toEqual({ enabled: false, type: 'Script' });
  });

  it('chooses the script or the tool at a path, and keeps the other in the file', async () => {
    const { found, change, design } = await changing();
    await change({ postProcessScript: 'cat', postProcessShell: '/bin/sh -e' });
    await change({ postProcessRuns: 'Path', postProcessPath: '/bin/cat' });
    expect(design()).toMatchObject({ postProcessRuns: 'Path', postProcessScript: 'cat' });
    const [post] = /<PostProcessing [^]*<\/PostProcessing>/.exec(writeFormat(found))!;
    expect(post.replaceAll(/>\s+</g, '><')).toBe(
      '<PostProcessing Enabled="No" Type="Path"><Shell>/bin/sh -e</Shell><Script><![CDATA[cat]]></Script><Path>/bin/cat</Path></PostProcessing>',
    );
    await change({ postProcessRuns: 'Script' });
    expect(design().postProcessRuns).toBe('Script');
  });

  it('turns the superscript ordinals and the annotations in HTML on, and takes one that is off away', async () => {
    const { model, change, design } = await changing();
    const on = { superscriptOrdinals: true, htmlAnnotations: true };
    await change(on);
    expect(design()).toMatchObject(on);
    await change({ superscriptOrdinals: false, htmlAnnotations: false });
    expect(model.transformations).not.toHaveProperty('superscriptOrdinals');
    expect(model.footnotesAndComments!.comments).not.toHaveProperty('convertToHtml');
  });

  it('sets the markers round the suffix of a title in a link', async () => {
    const { model, change, design } = await changing();
    await change({ titleLinksSuffixOpen: '(' });
    await change({ titleLinksSuffixClose: ')' });
    expect(model.titleLinks!.suffixMarkers).toEqual({ open: '(', close: ')' });
    expect(design()).toMatchObject({ titleLinksSuffixOpen: '(', titleLinksSuffixClose: ')' });
  });
});

/** The first element of this name in a file, as the file writes it. */
const elementIn = (text: string, name: string) =>
  new RegExp(`<${name}[ >](?:[^]*?</${name}>)`).exec(text)?.[0];

/** The options of a format's file that one element holds, each with the element. */
const ELEMENTS = {
  OutlineIndent: ['outlineIndent', 'outlineIndentPoints'],
  CommentFormatString: ['useCommentFormat', 'commentTemplate'],
  LaTeXDocumentClass: ['latexDocumentClass'],
  ExcludeFrontMatter: ['excludeFrontMatter'],
  ExcludeBackMatter: ['excludeBackMatter'],
  CountMainText: ['countMainText'],
  SuperscriptPlainOrdinals: ['superscriptOrdinals'],
  ConvertMMDAnnotationsToHTML: ['htmlAnnotations'],
  Args: ['postProcessArguments'],
} as const satisfies Record<string, (keyof FormatDesign)[]>;

describe('the line that the file has for a new option', () => {
  it.each(Object.entries(ELEMENTS))('is as Scrivener writes it: %s', async (name, keys) => {
    const lines = new Set<string>();
    for (const file of scrivenerFormats) {
      const line = elementIn(fs.readFileSync(file, 'utf8'), name);
      if (line === undefined || lines.has(line)) {
        continue;
      }
      lines.add(line);
      const design = readFormatDesign(await readFormatFile(file));
      const { found, change, model } = await changing();
      delete model.transformations;
      delete model.footnotesAndComments;
      delete model.mmd;
      delete model.statistics;
      // A change writes only what differs, so each switch goes on first.
      await change({ outlineIndent: true, useCommentFormat: true });
      await change(Object.fromEntries(keys.map((key) => [key, design[key]])));
      expect(elementIn(writeFormat(found), name)).toBe(line);
    }
    expect(lines.size).toBeGreaterThan(0);
  });

  it('is as Scrivener writes it for Convert to plain text, on and off', async () => {
    const lines = scrivenerFormats.flatMap(
      (file) => elementIn(fs.readFileSync(file, 'utf8'), 'PlainTextConversion') ?? [],
    );
    const { found, change } = await changing();
    for (const plainTextConversion of ['Para', 'Spacing+Indents', 'Off']) {
      await change({ plainTextConversion });
      const line = elementIn(writeFormat(found), 'PlainTextConversion')!;
      // No fixture has the indents on, so their line compares with the one that has them off.
      const known = plainTextConversion === 'Spacing+Indents' ? line.replace('On', 'Off') : line;
      expect(lines).toContain(known);
    }
  });

  it('is as Scrivener writes it for the page padding and the post-processing', async () => {
    const texts = scrivenerFormats.map((file) => fs.readFileSync(file, 'utf8'));
    const { found, model, change, design } = await changing();
    await change(withLayout({ pagePadding: 3 })(design()));
    const padding = elementIn(writeFormat(found), 'PagePadding');
    expect(texts.map((text) => elementIn(text, 'PagePadding'))).toContain(padding);
    delete model.postProcessing;
    await change({ postProcess: true });
    await change({ postProcess: false });
    const off = '<PostProcessing Enabled="No" Type="Script"/>';
    expect(writeFormat(found)).toContain(off);
    expect(texts.some((text) => text.includes(off))).toBe(true);
  });

  it("is as Scrivener's own format Markdown Outline writes the LaTeX texts", async () => {
    const { found, change } = await changing();
    await change({ latexFooter: '\\end{document}' });
    expect(writeFormat(found)).toContain('<LaTeXFooter><![CDATA[\\end{document}]]></LaTeXFooter>');
  });
});

/** A prefix of a layout in bold alone. */
const BOLD = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl\f0\fswiss\fcharset0 Helvetica-Bold;}
\pard\sa240\pardirnatural\partightenfactor0

\f0\b\fs28 \cf0 Before <$n>}`;

/** The Text Section layout with a prefix of its own, and a change of the prefix's text. */
async function prefixed(rtf: string) {
  const made = await changing();
  const layout = made.model.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
  layout.prefix = { document: readDocumentText(rtf) };
  const put = (prefix: string) => made.change(withLayout({ prefix })(made.design()));
  return { ...made, layout, put };
}

describe('a new text for a section prefix or suffix', () => {
  it('keeps the one look of the text before it, on each line', async () => {
    const { layout, put, found, model } = await prefixed(BOLD);
    await put('New\nlines <$n>');
    const { paragraphs } = layout.prefix!.document;
    expect(paragraphs).toHaveLength(2);
    for (const { content, format } of paragraphs) {
      expect(format.spaceAfter).toBe(240);
      expect(content.every((node) => 'format' in node && node.format.bold === true)).toBe(true);
    }
    expect(writeFormat(found)).toContain('Helvetica-Bold');
    expect(layoutLooks(model).get('L-TEXT')!.formatted).toEqual([]);
  });

  it('keeps a text with several looks, and says why', async () => {
    const { model, put } = await prefixed(BOLD.replace('Before ', String.raw`Before \b0 plain `));
    expect(layoutLooks(model).get('L-TEXT')!.formatted).toEqual(['prefix']);
    await expect(put('New')).rejects.toThrow(
      'a style or several looks, which a new text would lose',
    );
  });
});

/** A text with neither bold nor italics. */
const NO_LOOK = { bold: false, italic: false };

describe('the looks of a layout', () => {
  it('gives the look of each part, and names a prefix or suffix that holds more than text', async () => {
    const { model } = await changing();
    const [layout] = model.sectionLayouts;
    const bold = readDocumentText(WITH_LEVEL.replace(String.raw`\cf0 `, String.raw`\b \cf0 `));
    bold.paragraphs[0]!.format.spaceAfter = 240;
    layout!.formatting = { title: { document: bold }, text: { document: plainDocument('Text') } };
    layout!.prefix = { document: plainDocument('Before') };
    layout!.suffix = {
      document: readDocumentText(
        String.raw`{\rtf1\ansi {\field{\*\fldinst{HYPERLINK "https://example.org"}}{\fldrslt link}}}`,
      ),
    };
    const plain = { bold: false, italic: false, headerLevel: 0, spaceBefore: 0, spaceAfter: 0 };
    expect(layoutLooks(model).get(layout!.id)).toEqual({
      parts: { title: { ...plain, bold: true, headerLevel: 2, spaceAfter: 240 }, text: plain },
      formatted: ['suffix'],
      prefix: NO_LOOK,
      suffix: NO_LOOK,
      keepsTabs: false,
      keepsAlignment: false,
    });
    const empty = { document: { ...plainDocument(''), paragraphs: [] } };
    layout!.formatting = { title: empty };
    expect(layoutLooks(model).get(layout!.id)!.parts).toEqual({ title: plain });
    delete layout!.formatting;
    delete layout!.suffix;
    expect(layoutLooks(model).get(layout!.id)).toMatchObject({ parts: {}, formatted: [] });
    layout!.formatting = { preserveTabsAndIndents: true, preserveUncommonAlignment: true };
    layout!.prefix = { document: bold };
    expect(layoutLooks(model).get(layout!.id)).toMatchObject({
      prefix: { bold: true, italic: false },
      keepsTabs: true,
      keepsAlignment: true,
    });
  });
});
