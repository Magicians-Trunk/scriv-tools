import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { readCompileChoices } from '../src/compile/compile-choices.ts';
import { imageSize } from 'image-size';
import { findFormatFile, listFormats } from '../src/compile/compile-format.ts';
import type { FoundFormat } from '../src/compile/compile-format.ts';
import { headerLevel } from '../src/compile/format-left-out.ts';
import { FILE_TYPES } from '../src/compile/file-type.ts';
import { BoundText } from '../src/rtf/bound-text.ts';
import { newReplacer } from '../src/compile/replacements.ts';
import { NONE_ID, flatten } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { readSnapshots } from '../src/project/snapshots.ts';
import {
  documentRichText,
  documentRtf,
  projectDocuments,
  readDocumentText,
} from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import { attributesOf, children, parseXml, text as elementText } from '../src/xml/xml.ts';
import type { XmlElement } from '../src/xml/xml.ts';
import { filesOf } from './sitting-build.ts';
import type { SittingFiles } from './sitting-build.ts';
import {
  BASE_FORMAT,
  COMPILE_FORMATS,
  EBOOK_FORMAT,
  everyPlaceholder,
  FORMAT_REPLACEMENTS,
  HAND_PARTS,
  handStyle,
  LAYOUT_PARTS,
  LEVEL_LAYOUT,
  LEVELS,
  METADATA,
  NAMES,
  layoutName,
  levelPrefix,
  PART_CHAR,
  PART_FORMAT,
  PART_LAYOUTS,
  PART_PARA,
  STAGE,
} from './sitting-project-1.ts';
import {
  BOLD_PARTS,
  CUSTOM_SEPARATOR,
  EDITOR_SIZE,
  EDITOR_SPACING,
  HEADING_STYLES,
  IMAGE_SEPARATOR,
  LAYOUT_SPACING,
  LEVEL_STYLE,
  LINK_LAYOUTS,
  OPTION_LAYOUTS,
  PADDING,
  PREFIX_BLOCKS,
  SPACING_LAYOUT,
} from './sitting-project-1-cases.ts';
import {
  DELETED_STYLE,
  DELETED_TITLE,
  LATE_SUFFIX,
  LEVEL_PARTS,
  TWIN_STYLE,
} from './sitting-project-1-parts.ts';
import {
  GONE_LABEL,
  GROUPS_FORMAT,
  MATTER,
  PICKS_COLLECTION,
  PICKS_SEARCH,
  PLACE,
  SEARCHES,
  TYPES_COLLECTION,
  TYPES_FORMAT,
} from './sitting-project-2.ts';
import {
  DOCUMENT_TYPES,
  FOLDER_TYPES,
  GROUP_MATTER,
  LEVELS_COLLECTION,
  LEVELS_FORMAT,
} from './sitting-project-3.ts';
import {
  BARE_FORMAT,
  DEEPEST,
  LIST_SEPARATORS,
  RICH_TEXT_FOLDER,
  SAMPLE_REPLACEMENTS,
  SAMPLES_FORMAT,
  TABLES_FOLDER,
} from './sitting-project-4.ts';
import { ALL_TEXT_FORMAT, BOOK, CONTENTS_FORMAT, MAIN_TEXT_FORMAT } from './sitting-project-5.ts';
import { COUNTED } from './sitting-outputs.ts';
import { stripedPng } from './sitting-image.ts';
import {
  COLOURS,
  INCLUDED,
  INCLUDING_LAYOUTS,
  PICTURE,
  TEXT_ALONE,
  ENDS_IN_RAW,
} from './sitting-project-1-text.ts';
import { committedProject, SITTING_PROJECTS } from './sitting-projects.ts';

/** The text of a file of a project. */
const textOf = (building: SittingFiles, file: string) =>
  new TextDecoder().decode(filesOf(building).get(file));

/** The items whose lines the replacements are for. */
const REPLACED_ITEMS = ['Replacements', 'Marks to Replace'];

/** Each text that the layouts and styles of the base format write, with the layout's or style's name. */
async function layoutTexts(building: SittingFiles): Promise<(readonly [string, string])[]> {
  const { model } = await findFormatFile(building.project, BASE_FORMAT);
  const layouts = model.sectionLayouts.flatMap(({ name, titles, prefix, suffix, separators }) =>
    [
      titles?.prefix?.text,
      titles?.suffix?.text,
      separators?.before.text,
      ...[prefix, suffix].flatMap((part) => (part ? paragraphTexts(part.document) : [])),
    ].map((text) => [name, text ?? ''] as const),
  );
  const styles = model.styles!.flatMap(({ name, prefix, suffix, paraPrefix }) =>
    [prefix, suffix, paraPrefix].map((text) => [name, text ?? ''] as const),
  );
  return [...layouts, ...styles];
}

/** The text of each paragraph of a document. */
const paragraphTexts = (document: DocumentText): string[] =>
  documentRichText(document).paragraphs.map(({ content }) =>
    content.map((run) => ('text' in run ? run.text : '')).join(''),
  );

/** Each text of the items of a project, with the title of its item. */
function compiledTexts(building: SittingFiles): (readonly [string, string])[] {
  const texts: [string, string][] = [];
  const files = [...filesOf(building)];
  for (const { id, title = '' } of flatten(building.project.binder)) {
    texts.push([title, title]);
    for (const [file, bytes] of files) {
      if (file.startsWith(`Files/Data/${id}/`)) {
        const text = new TextDecoder().decode(bytes);
        if (file.endsWith('.rtf')) {
          const paragraphs = paragraphTexts(readDocumentText(text));
          texts.push(...paragraphs.map((each): [string, string] => [title, each]));
        } else if (file.endsWith('synopsis.txt')) {
          texts.push([title, text]);
        }
      }
    }
  }
  return texts;
}

/** The item of a project with this title. */
const itemTitled = ({ project }: SittingFiles, title: string) =>
  flatten(project.binder).find((item) => item.title === title)!;

/** The text of an item's `content.rtf`. */
const contentOf = (building: SittingFiles, title: string) =>
  textOf(building, `Files/Data/${itemTitled(building, title).id}/content.rtf`);

/**
 * The value at a register path in a file's XML: an element's text, or an attribute after `@`. It
 * takes the first element of each name on the way.
 */
function valueAt(xml: string, at: string): string | undefined {
  const [elements = '', attribute] = at.split('@');
  const [root = '', ...names] = elements.split('/');
  let element: XmlElement | undefined = parseXml(xml, root);
  for (const name of names) {
    element = children(element, name)[0];
  }
  if (attribute !== undefined) {
    return element && attributesOf(element).find(([name]) => name === attribute)?.[1];
  }
  return element === undefined ? undefined : elementText(element);
}

describe('project 1 of the sitting', () => {
  let building: SittingFiles;
  beforeAll(async () => {
    building = await committedProject('sitting-1');
  });

  const typeOf = (title: string) => {
    const id = itemTitled(building, title).metadata!.sectionType?.id;
    return building.project.sectionTypes.definitions.find((type) => type.id === id)?.name;
  };

  it('gives each part of a section Part Para or Part Char, in a layout with Override on and off', async () => {
    for (const format of [BASE_FORMAT, ...COMPILE_FORMATS.map(({ name }) => name)]) {
      const { model } = await findFormatFile(building.project, format);
      const styleIds = new Map(model.styles!.map(({ name, id }) => [name, id]));
      for (const { part, key } of LAYOUT_PARTS) {
        for (const style of [PART_PARA, PART_CHAR]) {
          for (const override of [true, false]) {
            const layout = model.sectionLayouts.find(
              ({ name }) => name === layoutName(part, style.name, override),
            )!;
            expect(layout.formatting!.override ?? false).toBe(override);
            expect(layout.formatting![key]?.styleIds).toEqual([styleIds.get(style.name)]);
          }
        }
      }
      const styles = model.styles!.filter(({ name }) => name.startsWith('Part '));
      expect(styles.map(({ name, prefix, suffix }) => [name, prefix, suffix])).toEqual([
        [PART_PARA.name, PART_PARA.prefix, PART_PARA.suffix],
        [PART_CHAR.name, PART_CHAR.prefix, PART_CHAR.suffix],
      ]);
    }
  });

  it('has an item of each layout-style section type, with every part to format', () => {
    const name = layoutName('Title', PART_CHAR.name, true);
    const item = itemTitled(building, name);
    const type = building.project.sectionTypes.definitions.find(
      ({ id }) => id === item.metadata!.sectionType?.id,
    );
    expect(type?.name).toBe(name);
    expect(textOf(building, `Files/Data/${item.id}/synopsis.txt`)).toBe(`The synopsis of ${name}.`);
    expect(textOf(building, `Files/Data/${item.id}/notes.rtf`)).toContain(`The notes of ${name}.`);
  });

  it('holds each setting of the seven formats, and the compile settings of the first', () => {
    for (const { name, format } of COMPILE_FORMATS) {
      const xml = textOf(building, `Settings/Compile Formats/${name}.scrformat`);
      for (const [{ at }, value] of format) {
        expect([name, at, valueAt(xml, at)]).toEqual([name, at, value]);
      }
    }
    const compile = textOf(building, 'Settings/compile.xml');
    for (const [{ at }, value] of COMPILE_FORMATS[0]!.panel) {
      expect([at, valueAt(compile, at)]).toEqual([at, value]);
    }
    expect(readCompileChoices(building.project)).toMatchObject({
      ...NAMES,
      metadata: METADATA,
      convertRichText: false,
      removeAnnotations: false,
      removeComments: false,
    });
  });

  it('writes every placeholder in a binder five levels deep, each level placeholder for each level', async () => {
    const placeholders = everyPlaceholder();
    expect(placeholders).toContain('<$aon>');
    const { model } = await findFormatFile(building.project, BASE_FORMAT);
    const prefix = model.sectionLayouts.find(({ name }) => name === LEVEL_LAYOUT)!.titles?.prefix;
    expect(prefix?.text).toBe(levelPrefix());
    const type = building.project.sectionTypes.definitions.find(
      ({ name }) => name === LEVEL_LAYOUT,
    )!;
    let item = itemTitled(building, 'Every Placeholder');
    for (let level = 1; level <= LEVELS; level += 1) {
      for (const placeholder of [`<$hn_level${level}>`, `<$level${level}_title>`]) {
        expect(placeholders).toContain(placeholder);
        expect(prefix?.text).toContain(placeholder);
      }
      item = item.children[0]!;
      expect([item.title, item.metadata!.sectionType?.id]).toEqual([`Level ${level}`, type.id]);
      const text = contentOf(building, `Level ${level}`);
      for (const placeholder of placeholders) {
        expect(text).toContain(placeholder);
      }
    }
  });

  it('has the items whose placeholders read keywords, snapshots and a List field', async () => {
    const { project } = building;
    const [outer, plain] = project.keywords!;
    expect([outer!.id, outer!.children[0]!.id, plain!.id]).toEqual(['0', '1', '2']);
    expect(itemTitled(building, 'Two Keywords').keywords).toEqual([
      plain!.id,
      outer!.children[0]!.id,
    ]);
    expect(itemTitled(building, 'No Keywords').keywords).toEqual([]);
    const snapshots = await readSnapshots(
      project.dir,
      itemTitled(building, 'Snapshot Item').id,
      building.files.promises,
    );
    expect(snapshots.map(({ title }) => title)).toEqual(['Before']);
    expect(project.customFields.map(({ title, type }) => [title, type])).toEqual([
      [STAGE.title, 'List'],
    ]);
  });

  it('writes struck and underlined words, a Preserve Formatting block, a footnote and an annotation', () => {
    const rtf = contentOf(building, 'Text');
    for (const control of [String.raw`\strike`, String.raw`\ul`]) {
      expect(rtf).toContain(control);
    }
    expect(rtf).toContain(String.raw`\{\\Scrv_ps=A Preserve Formatting block.\\end_Scrv_ps\}`);
    expect(rtf).toContain(String.raw`\{\\Scrv_fn=The footnote.\\end_Scrv_fn\}`);
    expect(rtf).toContain(
      String.raw`\{\\Scrv_annot \\color=\{\\R=1.0\\G=0.0\\B=0.0\} \\text=The annotation.\\end_Scrv_annot\}`,
    );
  });

  it('keeps annotations in compile 4, which converts them', () => {
    const pandoc = COMPILE_FORMATS.find(({ name }) => name === 'Sitting 4 Pandoc')!;
    expect(pandoc.panel.map(([{ at }, value]) => [at, value])).toContainEqual([
      'CompileSettings/ProjectSettings/Options/RemoveAnnotations',
      'No',
    ]);
  });

  it('sets the layout options in each format: run-in, padding, a custom separator and a prefix', async () => {
    for (const format of [BASE_FORMAT, ...COMPILE_FORMATS.map(({ name }) => name)]) {
      const xml = textOf(building, `Settings/Compile Formats/${format}.scrformat`);
      expect(valueAt(xml, 'CompileFormat/FormattingOptions/IncludeSubtitles')).toBe('Yes');
      const { model } = await findFormatFile(building.project, format);
      const layout = (name: string) => model.sectionLayouts.find((each) => each.name === name)!;
      expect(layout(OPTION_LAYOUTS[0]!.name).titles?.runInHead).toBe(true);
      expect(layout('Option Padded').pagePadding).toBe(Number(PADDING));
      const separator = layout('Option Separator').separators!;
      expect([separator.useDefault, separator.before.type, separator.before.text]).toEqual([
        false,
        'Custom',
        CUSTOM_SEPARATOR,
      ]);
      const prefix = layout('Option Section Prefix').prefix!.document;
      expect(documentRtf(prefix)).toContain('HYPERLINK "https://example.com"');
      expect(documentRtf(layout('Option Section Prefix').suffix!.document)).toContain('A suffix.');
    }
  });

  it('puts a list and a table in a section prefix and suffix, and an image in a separator', async () => {
    const { model } = await findFormatFile(building.project, BASE_FORMAT);
    const layout = (name: string) => model.sectionLayouts.find((each) => each.name === name)!;
    const { prefix, suffix } = layout(PREFIX_BLOCKS);
    for (const part of [prefix!, suffix!]) {
      const rtf = documentRtf(part.document);
      expect(rtf).toContain('Prefix item one');
      expect(rtf).toContain(String.raw`\trowd`);
    }
    expect(layout('Option Image Separator').separators!.before.text).toBe(IMAGE_SEPARATOR);
  });

  it('gives the item Fields to Fill the choice Final, and a layout that writes it', () => {
    const { project } = building;
    const item = itemTitled(building, 'Fields to Fill');
    const [stage] = project.customFields;
    const final = stage!.listOptions!.options.find(({ name }) => name === STAGE.choices[1])!;
    expect(item.metadata!.custom).toEqual({ [stage!.id]: final.id });
  });

  it('has bold on the parts of a layout, on a style and in a section prefix', async () => {
    const { model } = await findFormatFile(building.project, COMPILE_FORMATS[0]!.name);
    const layout = (name: string) => model.sectionLayouts.find((each) => each.name === name)!;
    const bold = layout(BOLD_PARTS).formatting!;
    for (const part of [bold.title!, bold.titlePrefix!, bold.text!]) {
      expect(documentRichText(part.document).paragraphs[0]!.content[0]!.format.bold).toBe(true);
    }
    expect(documentRtf(layout(PREFIX_BLOCKS).prefix!.document)).toContain(String.raw`\b bold`);
    expect(model.replacements).toEqual(FORMAT_REPLACEMENTS);
  });

  it('counts all text in the first format alone, and main text with no notes in the second', async () => {
    const counts = [];
    for (const { name } of COMPILE_FORMATS) {
      const { statistics } = (await findFormatFile(building.project, name)).model;
      counts.push([statistics!.countAllText, statistics!.includeFootnotes]);
    }
    expect(counts.slice(0, 3)).toEqual([
      [true, true],
      [undefined, undefined],
      [undefined, true],
    ]);
    const { model } = await findFormatFile(building.project, EBOOK_FORMAT);
    expect(model.supportedTypes).toEqual(['epub3']);
  });

  it('links to a target of each kind of title prefix', () => {
    const rtf = contentOf(building, 'Links');
    for (const { name } of LINK_LAYOUTS) {
      expect(rtf).toContain(`HYPERLINK "scrivlnk://${itemTitled(building, name).id}"`);
    }
  });

  it('writes an include, a page number, paragraph spacing and paragraphs in the heading styles', async () => {
    expect(contentOf(building, 'Includes')).toContain('<$include:Level 1>');
    expect(contentOf(building, 'Includes')).toContain('<$np>');
    const spaced = readDocumentText(contentOf(building, 'Paragraph Spacing'));
    const [first] = documentRichText(spaced).paragraphs;
    expect(first!.format).toMatchObject(EDITOR_SPACING);
    expect(first!.content[0]!.format.size).toBe(EDITOR_SIZE);
    const { model } = await findFormatFile(building.project, BASE_FORMAT);
    const spacingLayout = model.sectionLayouts.find(({ name }) => name === SPACING_LAYOUT)!;
    expect(spacingLayout.formatting!.override).toBe(true);
    for (const sample of [spacingLayout.formatting!.title, spacingLayout.formatting!.text]) {
      expect(sample!.document.paragraphs[0]!.format).toMatchObject(LAYOUT_SPACING);
    }
    const type = building.project.sectionTypes.definitions.find(
      ({ name }) => name === SPACING_LAYOUT,
    )!;
    expect(itemTitled(building, 'Paragraph Spacing').metadata!.sectionType?.id).toBe(type.id);
    const style = (name: string) => model.styles!.find((each) => each.name === name)!;
    expect(style('Raw Heading').rawMarkup).toBe(true);
    expect(style('Prefixed Heading').prefix).toBe('## ');
    const headings = contentOf(building, 'Header Levels');
    HEADING_STYLES.forEach(({ name }, index) => {
      expect(headings).toContain(
        `<$Scr_Ps::${index}>A paragraph in ${name}<!$Scr_H::2><!$Scr_Ps::${index}>`,
      );
    });
  });

  it('has a text that ends in raw markup, with 12 points after each paragraph and no title', () => {
    const rtf = contentOf(building, ENDS_IN_RAW);
    const { paragraphs } = documentRichText(readDocumentText(rtf));
    expect(paragraphs.map(({ format }) => format?.spaceAfter)).toEqual([240, 240]);
    expect(rtf).toContain('<$Scr_Ps::0><div>x</div><!$Scr_Ps::0>');
    const type = building.project.sectionTypes.definitions.find(({ name }) => name === TEXT_ALONE)!;
    expect(itemTitled(building, ENDS_IN_RAW).metadata!.sectionType?.id).toBe(type.id);
  });

  let written: (readonly [title: string, text: string])[];
  beforeAll(async () => {
    written = [...compiledTexts(building), ...(await layoutTexts(building))];
  });

  it.each([
    ['the project', () => readCompileChoices(building.project).replacements],
    ['the format', () => FORMAT_REPLACEMENTS],
  ])('has no replacement of %s that changes a text outside the lines made for it', (_, read) => {
    const rows = read();
    expect(rows.length).toBeGreaterThan(0);
    const elsewhere = written.filter(([title]) => !REPLACED_ITEMS.includes(title));
    const changed = rows.flatMap((row) => {
      const run = newReplacer();
      return elsewhere
        .filter(([, text]) => run(BoundText.of(text), [{ ...row, ignore: false }]).text !== text)
        .map(([title]) => [row.replace, title]);
    });
    expect(changed).toEqual([]);
  });

  it('gives the project replacements Whole Word, alone, with RegEx and with $@, and rows of marks to escape', () => {
    const replacements = readCompileChoices(building.project).replacements;
    expect(
      replacements.map(({ replace, wholeWord, regex }) => [replace, wholeWord, regex]),
    ).toEqual([
      ['variable', undefined, undefined],
      ['constant', undefined, undefined],
      ['whole', true, undefined],
      [String.raw`digit \d+`, true, true],
      ['<<x:$@>>', true, undefined],
      ['&', undefined, undefined],
      ['pepper ->', undefined, undefined],
    ]);
  });

  it('turns on Pandoc’s syntax and Paragraph spacing in the one format that each belongs to', async () => {
    const on = [];
    for (const { name } of COMPILE_FORMATS) {
      const { mmd, transformations } = (await findFormatFile(building.project, name)).model;
      on.push([mmd!.usePandocSyntax === true, transformations!.plainTextConversion!.state]);
    }
    expect(on).toEqual([
      [false, 'Off'],
      [false, 'Off'],
      [false, 'Off'],
      [true, 'Off'],
      [false, 'On'],
      [false, 'Off'],
      [false, 'On'],
    ]);
  });

  it('gives Plain Text the two formats of its compiles', async () => {
    for (const { name } of COMPILE_FORMATS) {
      const { model } = await findFormatFile(building.project, name);
      expect([name, model.supportedTypes.includes('txt')]).toEqual([
        name,
        name.includes('Plain Text'),
      ]);
    }
  });

  it('has a format whose parts wait for a style by hand: its styles, and three layouts of every part', async () => {
    const { model } = await findFormatFile(building.project, PART_FORMAT);
    const styles = model.styles!.map(({ name }) => name);
    expect(styles).toEqual(
      expect.arrayContaining([...HAND_PARTS, 'Characters', 'More Characters'].map(handStyle)),
    );
    for (const name of PART_LAYOUTS) {
      const layout = model.sectionLayouts.find((each) => each.name === name)!;
      expect(layout.formatting?.override).toBe(true);
      expect(layout.include).toMatchObject({
        titles: true,
        metadata: true,
        synopses: true,
        notes: true,
        text: true,
      });
    }
  });

  it('writes the tables and lists that no sample shows', () => {
    expect(contentOf(building, 'Justified Cell')).toContain(String.raw`\qj`);
    expect(contentOf(building, 'Bar in a Cell')).toContain('one | two');
    expect(contentOf(building, 'Adjacent Tables').match(/\\lastrow/g)).toHaveLength(2);
    expect(contentOf(building, 'Nested List')).toContain(String.raw`\ilvl1`);
  });

  it('writes the notes: linked ones of two paragraphs, and one comment for each colour', () => {
    const notes = readDocumentText(contentOf(building, 'Notes over Paragraphs'));
    expect(notes.paragraphs.length).toBeGreaterThan(1);
    const comments = textOf(
      building,
      `Files/Data/${itemTitled(building, 'Notes over Paragraphs').id}/content.comments`,
    );
    expect(comments).toContain('Second note paragraph.');
    const coloured = textOf(
      building,
      `Files/Data/${itemTitled(building, 'Comment Colours').id}/content.comments`,
    );
    expect(coloured.match(/<Comment /g)).toHaveLength(COLOURS.length);
  });

  it('embeds a whole picture, with its name and with none', () => {
    const rtf = contentOf(building, 'Embedded Images');
    expect(rtf.match(/pngblip/g)).toHaveLength(2);
    expect(rtf.match(/nisusfilename/g)).toHaveLength(1);
    const { width, height } = imageSize(stripedPng(PICTURE.width, PICTURE.height));
    expect({ width, height }).toEqual(PICTURE);
  });

  it('writes the headings of Text Alone with no title, and links to an item with none', () => {
    const { project } = building;
    const folder = itemTitled(building, 'Repeated Headings');
    const untitled = folder.children.find(({ title }) => title === undefined)!;
    const type = project.sectionTypes.definitions.find(({ name }) => name === TEXT_ALONE)!;
    expect(untitled.metadata!.sectionType?.id).toBe(type.id);
    expect(contentOf(building, 'Links to Headings')).toContain(`scrivlnk://${untitled.id}`);
  });

  it('includes a document in the prefix of one layout, and in the title prefix of another', async () => {
    const { model } = await findFormatFile(building.project, BASE_FORMAT);
    const [inPrefix, inTitlePrefix] = INCLUDING_LAYOUTS.map((name) =>
      model.sectionLayouts.find((each) => each.name === name)!,
    );
    const include = `<$include:${INCLUDED}>`;
    expect(documentRtf(inPrefix!.prefix!.document)).toContain(include);
    expect(inTitlePrefix!.titles?.prefix?.text).toContain(include);
  });

  describe('the parts of a layout', () => {
    let model: FoundFormat['model'];

    beforeAll(async () => {
      model = (await findFormatFile(building.project, COMPILE_FORMATS[1]!.name)).model;
    });

    const layoutOf = (name: string) => model.sectionLayouts.find((each) => each.name === name)!;
    const styleOf = (name: string) => model.styles!.find((each) => each.name === name)!;

    it('sets a header level in the text, in a style, in the samples of a layout, and in no style', () => {
      const text = contentOf(building, 'Header Levels');
      HEADING_STYLES.forEach((_, index) => {
        expect(text).toContain(`<$Scr_H::2><$Scr_Ps::${index}>`);
      });
      expect(text).toContain('<$Scr_H::3>A paragraph in no style<!$Scr_H::3>');
      expect(headerLevel(styleOf(LEVEL_STYLE).format!)).toBe(2);
      const { formatting } = layoutOf(LEVEL_PARTS);
      expect(headerLevel(formatting!.text!.document)).toBe(3);
      expect(headerLevel(formatting!.notes!.document)).toBe(4);
      expect(typeOf(LEVEL_PARTS)).toBe(LEVEL_PARTS);
    });

    it('gives the subtitles bold in one layout and spacing in another, with a synopsis to divide', () => {
      for (const name of [BOLD_PARTS, SPACING_LAYOUT]) {
        expect(layoutOf(name).include).toMatchObject({ synopses: true, text: true });
      }
      const { subtitles } = layoutOf(BOLD_PARTS).formatting!;
      expect(documentRichText(subtitles!.document).paragraphs[0]!.content[0]!.format.bold).toBe(
        true,
      );
      const spaced = layoutOf(SPACING_LAYOUT).formatting!;
      for (const part of [spaced.subtitles, spaced.titlePrefix, spaced.titleSuffix]) {
        expect(part!.document.paragraphs[0]!.format).toMatchObject(LAYOUT_SPACING);
      }
      for (const title of [BOLD_PARTS, 'Paragraph Spacing']) {
        const { id } = itemTitled(building, title);
        expect(textOf(building, `Files/Data/${id}/synopsis.txt`)).toContain('synopsis');
      }
    });

    it('runs a suffix after subdocuments on into a list, before each separator', () => {
      const layout = layoutOf(LATE_SUFFIX);
      expect(layout.suffix!.afterSubdocs).toBe(true);
      for (const separator of ['Single', 'PageBreak', 'Custom']) {
        const parent = itemTitled(building, `Suffix before ${separator}`);
        expect(parent.children).toHaveLength(1);
        expect(typeOf(parent.title!)).toBe(LATE_SUFFIX);
        const next = `List after ${separator}`;
        expect(layoutOf(next).separators!.before.type).toBe(separator);
        expect(typeOf(next)).toBe(next);
        expect(contentOf(building, next)).toContain('List item');
      }
    });

    it('has a style that deletes a whole title, and two styles of one name', () => {
      expect(styleOf(DELETED_STYLE).deleteText).toBe(true);
      expect(documentRtf(layoutOf(DELETED_TITLE).formatting!.title!.document)).toContain(
        'Scr_Cs::0',
      );
      const twins = model.styles!.filter(({ name }) => name === TWIN_STYLE);
      expect(twins.map(({ type }) => type)).toEqual(['Para', 'Char']);
      expect(new Set(twins.map(({ id }) => id)).size).toBe(2);
      expect(contentOf(building, 'Styled Words')).toContain('in the style of two names');
    });

    it('has a footnote and a table in the text of each style that writes text', () => {
      for (const { name } of [PART_PARA, PART_CHAR]) {
        const layout = layoutName('Text', name, true);
        expect(typeOf(`${name} with a Footnote`)).toBe(layout);
        expect(contentOf(building, `${name} with a Footnote`)).toContain('Scrv_fn');
        expect(typeOf(`${name} with a Table`)).toBe(layout);
        expect(contentOf(building, `${name} with a Table`)).toContain(String.raw`\trowd`);
      }
    });

    it('writes styles in cells and across the edge of a table, and captions in brackets there', () => {
      expect(contentOf(building, 'Styles in Cells')).toContain('<$Scr_Ps::0>Quoted one');
      expect(contentOf(building, 'Style across a Table')).toMatch(
        /<\$Scr_Ps::0>Before[\s\S]*\\trowd[\s\S]*<!\$Scr_Ps::0>/,
      );
      expect(contentOf(building, 'Image Captions')).toContain('[A quoted caption in brackets]');
      expect(contentOf(building, 'Image Caption in a Cell')).toContain('[A caption in brackets]');
    });

    it('holds a word for each row with a wildcard alone that the sitting types', () => {
      const text = contentOf(building, 'Replacements');
      expect(text).toMatch(/\wend\b/);
      expect(text).toMatch(/\wlight\b/);
      expect(text).toMatch(/\blamp \w/);
    });

    it('has more documents than letters, so that <$ahn> goes past z', () => {
      const letters = itemTitled(building, 'Letters by Level').children;
      expect(letters).toHaveLength(28);
      expect(contentOf(building, letters.at(-1)!.title!)).toContain('<$ahn> <$AHN>');
    });
  });
});

describe('project 2 of the sitting', () => {
  let building: SittingFiles;
  beforeAll(async () => {
    building = await committedProject('sitting-2');
  });

  it('gives Ticked the choice of a List field, and leaves the Checkbox fields to the sitting', () => {
    const { project } = building;
    expect(project.customFields.map(({ title, type }) => [title, type])).toEqual([
      [PLACE.title, 'List'],
    ]);
    const [place] = project.customFields;
    const home = place!.listOptions!.options.find(({ name }) => name === PLACE.choices[0])!;
    expect(itemTitled(building, 'Ticked').metadata!.custom).toEqual({ [place!.id]: home.id });
    expect(itemTitled(building, 'Never').metadata!.custom).toEqual({});
  });

  it('gives Never the label that the sitting removes', () => {
    const { labels } = building.project.labelSettings;
    const gone = labels.find(({ name }) => name === GONE_LABEL)!;
    expect(itemTitled(building, 'Never').metadata!.labelId).toBe(gone.id);
  });

  it('gives each search only the attributes that Scrivener for the Mac writes', () => {
    const xml = textOf(building, 'sitting-2.scrivx');
    const searches = [...xml.matchAll(/<SearchSettings [^>]*>/g)].map(([tag]) => tag);
    expect(searches).toHaveLength(Object.keys(SEARCHES).length);
    for (const tag of searches) {
      expect(tag).not.toMatch(/CompileSetting|Scope="All"/);
    }
    expect(xml).not.toMatch(/<MetaData\/>|<MetaData>\s*<\/MetaData>/);
  });

  it('shows the format of its groups for Plain Text too, which the lock of the matter needs', async () => {
    const { model } = await findFormatFile(building.project, GROUPS_FORMAT);
    expect(model.supportedTypes).toContain('txt');
  });

  it('keeps the searches in the form of the Scrivener manual’s own', () => {
    const kept = building.project.collections.flatMap(({ title, searchSettings }) =>
      searchSettings === undefined || !(title in SEARCHES)
        ? []
        : [[title, searchSettings.operator, searchSettings.search]],
    );
    expect(kept).toEqual(
      Object.entries(SEARCHES).map(([title, { operator, search }]) => [title, operator, search]),
    );
  });

  it('has the format of every Markdown type, with a page break before each file', async () => {
    const { model } = await findFormatFile(building.project, TYPES_FORMAT);
    expect(model.supportedTypes).toEqual(FILE_TYPES);
    const { textSeparators } = model.separatorSettings;
    expect([textSeparators.before.type, textSeparators.between.type]).toEqual([
      'PageBreak',
      'PageBreak',
    ]);
    const types = building.project.collections.find(({ title }) => title === TYPES_COLLECTION)!;
    expect(types.binderIds).toEqual(
      ['Type One', 'Type Two', 'Type Three'].map((title) => itemTitled(building, title).id),
    );
  });

  it('has a folder of its own at the top of the binder for each kind of matter', () => {
    const tops = building.project.binder.map(({ title }) => title);
    expect(tops).toEqual(expect.arrayContaining(Object.keys(MATTER)));
    expect(contentOf(building, 'Front LaTeX Page')).toContain(MATTER['Front LaTeX']);
  });

  it('has a collection and a saved search that each hold an item outside the Draft folder', () => {
    const { project } = building;
    const outside = itemTitled(building, 'Outside Note');
    const research = project.binder.find(({ type }) => type === 'ResearchFolder')!;
    expect(research.children).toContain(outside);
    const picks = project.collections.find(({ title }) => title === PICKS_COLLECTION)!;
    expect(picks.binderIds).toContain(outside.id);
    const search = project.collections.find(({ title }) => title === PICKS_SEARCH)!;
    expect(search.searchSettings?.search).toBe('picked');
    expect(contentOf(building, 'Outside Note')).toContain('picked');
  });

  it('shows on each item its number, the compile group and the count of documents', () => {
    for (const title of [
      'Opening',
      'Group Folder',
      'Ticked',
      'Unticked',
      'Never',
      'Red Draft',
      'Status Only',
    ]) {
      expect(contentOf(building, title)).toContain(
        'Number <$n>. Group <$compilegroup>. Documents <$doccount>.',
      );
    }
    const labelled = itemTitled(building, 'Red Draft').metadata!;
    expect([labelled.labelId, labelled.statusId]).not.toContain(NONE_ID);
  });

  it('holds the settings of the first compile: its format, and a filter on No Label', async () => {
    const choices = readCompileChoices(building.project);
    expect(choices.filter).toEqual({ field: 'label', value: NONE_ID, keep: true });
    const { model } = await findFormatFile(building.project);
    expect(model.name).toBe(GROUPS_FORMAT);
  });
});

describe('project 3 of the sitting', () => {
  let project: Project;
  beforeAll(async () => {
    ({ project } = await committedProject('sitting-3'));
  });

  it('has a folder of matter for the compile group Part, inside each folder of matter', () => {
    for (const title of GROUP_MATTER) {
      const folder = project.binder.find((item) => item.title === title)!;
      expect(folder.children.map((child) => child.title)).toEqual([`${title} Page`, 'Part']);
    }
  });

  it('gives each level of folders and of documents a type, whose layout writes its name', async () => {
    const { definitions, levels } = project.sectionTypes;
    const named = (ids: string[]) =>
      ids.map((id) => definitions.find((type) => type.id === id)!.name);
    expect(named(levels.folders)).toEqual(FOLDER_TYPES);
    expect(named(levels.files)).toEqual(DOCUMENT_TYPES);
    const { model } = await findFormatFile(project);
    expect(model.name).toBe(LEVELS_FORMAT);
    for (const name of [...FOLDER_TYPES, ...DOCUMENT_TYPES]) {
      const layout = model.sectionLayouts.find((each) => each.name === name)!;
      expect(layout.titles?.prefix?.text).toBe(`${name} `);
    }
    const levelled = project.collections.find(({ title }) => title === LEVELS_COLLECTION)!;
    expect(levelled.binderIds).toHaveLength(4);
  });
});

/** The item of this title in the binder. */
const itemOf = (project: Project, title: string) =>
  flatten(project.binder).find((item) => item.title === title)!;

describe('project 4 of the sitting', () => {
  let opened: SittingFiles;
  let formats: FoundFormat[];
  beforeAll(async () => {
    opened = await committedProject('sitting-4');
    formats = await Promise.all(
      [SAMPLES_FORMAT, BARE_FORMAT].map((name) => findFormatFile(opened.project, name)),
    );
  });

  it('numbers items down to two levels past the last that a sample shows', () => {
    const levels = Array.from({ length: DEEPEST - 1 }, (_, index) => index + 2);
    let inside = itemOf(opened.project, 'Layouts').children;
    for (const level of levels) {
      expect(inside[0]!.title).toBe(`Outline ${level}`);
      inside = inside[0]!.children;
    }
    expect(inside).toEqual([]);
  });

  it('has a list at the end of a document before each kind of separator', async () => {
    const documents = projectDocuments(opened.project.dir, opened.files).promises;
    for (const { type } of LIST_SEPARATORS) {
      const { paragraphs } = await documents.text(itemOf(opened.project, `Ends in ${type}`).id);
      expect(paragraphs.at(-1)!.format.list).toBeDefined();
      const layout = formats[0]!.model.sectionLayouts.find(({ name }) => name === `After ${type}`)!;
      expect(layout.separators!.before.type).toBe(type);
    }
  });

  it('gives the two formats the settings that differ', () => {
    const [samples, bare] = formats.map(({ model }) => ({
      ordinals: model.transformations?.superscriptOrdinals,
      placeholders: model.formattingOptions?.plainPlaceholderTitles,
    }));
    expect(samples).toEqual({ ordinals: true, placeholders: undefined });
    expect(bare).toEqual({ ordinals: undefined, placeholders: true });
  });

  it('has a replacement that empties its paragraph', () => {
    const { replacements } = opened.project.compileSettings!.projectSettings;
    expect(replacements).toMatchObject(SAMPLE_REPLACEMENTS);
  });

  it('keeps the tables that a person edits out of the Draft', () => {
    const research = opened.project.binder.find(({ type }) => type === 'ResearchFolder')!;
    expect(research.children.map(({ title }) => title)).toEqual([TABLES_FOLDER]);
    expect(itemOf(opened.project, RICH_TEXT_FOLDER).type).toBe('Folder');
  });
});

describe('project 5 of the sitting', () => {
  let project: Project;
  beforeAll(async () => {
    ({ project } = await committedProject('sitting-5'));
  });

  it('has a folder with one document for each kind of text, and the book', () => {
    const [, ...folders] = project.binder[0]!.children;
    expect(folders.map(({ title }) => title)).toEqual([...COUNTED, BOOK]);
    for (const folder of folders.slice(0, -1)) {
      expect(folder.children).toHaveLength(1);
    }
  });

  it('counts all text in one format, and the main text alone in the other', async () => {
    const [all, main] = await Promise.all(
      [ALL_TEXT_FORMAT, MAIN_TEXT_FORMAT].map((name) => findFormatFile(project, name)),
    );
    expect(all!.model.statistics?.countAllText).toBe(true);
    expect(main!.model.statistics?.countAllText).toBeUndefined();
    expect(main!.model.statistics?.countMainText).toBe(true);
  });

  it('starts a file at each section of the book, and leaves one out of the contents', async () => {
    const { model } = await findFormatFile(project, CONTENTS_FORMAT);
    expect(model.supportedTypes).toEqual(['epub3']);
    expect(model.separatorSettings.textSeparators.before.type).toBe('PageBreak');
    const hidden = model.sectionLayouts.filter(({ hideInToc }) => hideInToc);
    expect(hidden).toHaveLength(1);
  });
});

describe.each(SITTING_PROJECTS)('$name, as scriv-tools checks it', ({ name }) => {
  it('opens with nothing unread, reads each document, and saves with no change', async () => {
    const { project: opened, files } = await committedProject(name);
    expect(opened.unsupported).toEqual({
      scrivx: newUnread(),
      styles: newUnread(),
      compileSettings: newUnread(),
    });
    for (const { unsupported } of await listFormats(opened)) {
      expect(unsupported).toEqual(newUnread());
    }
    const documents = projectDocuments(opened.dir, files);
    for (const { id } of flatten(opened.binder)) {
      expect((await documents.promises.text(id)).unsupported).toEqual(newUnread());
    }
    expect((await saveProject(opened)).written).toEqual([]);
  });
});
