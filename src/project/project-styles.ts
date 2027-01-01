/** The project's styles, from `Files/styles.xml`: each with its formatting as a sample document. */
import * as path from 'pathe';
import { z } from 'zod';
import { documentRichText, plainDocument, rtfText, withFont } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { isThere } from './file-reads.ts';
import type { FileReads } from './file-reads.ts';
import type { Project } from './project.ts';
import { refuseUnknown } from './unsupported.ts';
import { rewriteIn, styleCuts } from '../rtf/rich-text-rewrite.ts';
import type { Alignment, ParagraphFormat } from '../rtf/rich-text.ts';
import { newTextFont } from '../rtf/text-font.ts';
import type { FontOf } from '../rtf/text-font.ts';
import {
  attribute,
  element,
  optionalAttribute,
  optionalList,
  repeated,
  string,
  textChild,
  textElement,
  newUnread,
} from '../xml/xml-codec.ts';
import { color, oneOf } from '../xml/xml-values.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec, Unread, Value } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';

/** What a stylesheet's style styles, as Scrivener writes it. */
export const STYLE_TYPES = ['Para', 'Char', 'Para+Char'] as const;

/** What a stylesheet's style styles. See `STYLE_TYPES`. */
export type StyleType = (typeof STYLE_TYPES)[number];

/** The schema of what a style styles. Its values are `STYLE_TYPES`. */
export const styleTypeSchema = z.enum({
  /** A paragraph style. */
  Para: 'Para',
  /** A character style. */
  Char: 'Char',
  /** A style of both the paragraph and its characters. */
  'Para+Char': 'Para+Char',
} satisfies Record<StyleType, StyleType>);

/** One of the project's styles, as `Files/styles.xml` holds it. */
export interface ProjectStyle {
  /** Its name, as the Format menu shows it. */
  name: string;
  /** Its ID, which documents' style markers name it by. */
  id: string;
  /** What it styles. */
  type: StyleType;
  /** Which font settings it changes, such as `Size`. */
  fontChange?: string;
  /** The highlight box Scrivener draws around its text: red, green and blue, each from 0 to 1. */
  box?: number[];
  /** The style the next paragraph takes. */
  next?: string;
  /** The keyboard shortcut that applies it, as Scrivener writes it. */
  shortcut?: string;
  /** Its formatting: a sample of text in the style, as RTF read into markup. */
  format: DocumentText;
  /** A list style's markers, by level. */
  lists?: string[];
}

/** The word that each of Scrivener's style samples holds, in a paragraph of the style's look. */
export const SAMPLE_TEXT = 'Attributes';

/**
 * A style's sample in a font, where it has none. One with no words takes Scrivener's word, since
 * only words have a font there.
 */
export function sampleInFont(format: DocumentText, fontOf?: FontOf): DocumentText {
  const isEmpty = format.fonts.length === 0 && format.paragraphs.length === 0;
  return withFont(isEmpty ? plainDocument(SAMPLE_TEXT) : format, fontOf);
}

/** A style's sample, written over its source with the styles' own cuts. */
const sample: Value<DocumentText> = {
  read: rtfText.read,
  write: (format) => rewriteIn(styleCuts, format.source, documentRichText(format)),
};

const style = element<ProjectStyle>('Style', {
  name: attribute('Name', string),
  id: attribute('ID', string),
  type: attribute('Type', oneOf('style type', STYLE_TYPES, 'Para')),
  fontChange: optionalAttribute('FontChange', string),
  box: optionalAttribute('Box', color),
  next: optionalAttribute('Next', string),
  shortcut: optionalAttribute('Shortcut', string),
  format: textChild('Format', sample, true),
  lists: optionalList('Lists', textElement('ListItem', string)),
});

/** The `Files/styles.xml` file. */
export const stylesFile: Codec<{ styles: ProjectStyle[] }> = element('Styles', {
  styles: repeated(style),
});

/** What a style does to the characters in it, as far as its sample says. */
export interface StyleLook {
  /** Whether its sample sets bold, or names a bold face such as Black or Heavy. */
  bold: boolean;
  /** Whether its sample sets italic, or names an italic or oblique face. */
  italic: boolean;
  /** Whether its sample names a monospaced font, such as Menlo or Courier. */
  monospace: boolean;
}

/** A font's name says what the RTF may not: a style can name a bold face and never set `\b`. */
const BOLD_FONT = /bold|black|heavy/i;
const ITALIC_FONT = /italic|oblique/i;
const MONOSPACE_FONT = /mono|menlo|courier|consolas/i;

/**
 * What a style's sample does to characters: a paragraph style's sample does nothing to them.
 *
 * @param style - The style.
 * @returns What it does to characters. All are `false` for a style that is not a character style.
 */
export function styleLook({ type, format }: ProjectStyle): StyleLook {
  const looks = type.includes('Char')
    ? documentRichText(format).paragraphs.flatMap(({ content }) => content.map((run) => run.format))
    : [];
  const fontIs = (font: RegExp) => looks.some((look) => font.test(look.font?.name ?? ''));
  return {
    bold: looks.some((look) => look.bold) || fontIs(BOLD_FONT),
    italic: looks.some((look) => look.italic) || fontIs(ITALIC_FONT),
    monospace: fontIs(MONOSPACE_FONT),
  };
}

/** RTF measures in twips: twenty to a point. */
const TWIPS_PER_POINT = 20;

/** The line spacing RTF calls single, in twips: a multiple's `\sl` is this many to each line. */
const SINGLE_LINE_TWIPS = 240;

/** A style's line spacing: a multiple of single, or an exact height. */
export type StyleLineSpacing =
  | {
      /** How many single lines each line takes: `1.5` for one and a half. */
      times: number;
    }
  | {
      /** Each line's exact height, in points. */
      points: number;
    };

/** How a style looks, as typed fields: what its sample's first paragraph sets, and the style's own choices. */
export interface StyleFormat {
  /** What it styles. */
  type: StyleType;
  /** Its font's name, when the sample names one. */
  font: string | undefined;
  /** Its size in points, when the sample sets one. */
  size: number | undefined;
  /** Bold, by the sample's formatting or its font's face. */
  bold: boolean;
  /** Italic, by the sample's formatting or its font's face. */
  italic: boolean;
  /** How its lines line up, when it sets that. */
  alignment: Alignment | undefined;
  /** The left indent, in points. */
  leftIndent: number | undefined;
  /** The first line's indent from the left indent, in points. */
  firstIndent: number | undefined;
  /** The right indent, in points. */
  rightIndent: number | undefined;
  /** The space before each paragraph, in points. */
  spaceBefore: number | undefined;
  /** The space after each paragraph, in points. */
  spaceAfter: number | undefined;
  /** Its line spacing, when it sets one. */
  lineSpacing: StyleLineSpacing | undefined;
  /** The ID of the style the next paragraph takes. */
  next: string | undefined;
  /** The keyboard shortcut that applies it, as Scrivener writes it. */
  shortcut: string | undefined;
  /** The highlight box around its text: red, green and blue, each from 0 to 1. */
  box: number[] | undefined;
}

const points = (twips: number | undefined) =>
  twips === undefined ? undefined : twips / TWIPS_PER_POINT;

function lineSpacing(format: ParagraphFormat): StyleLineSpacing | undefined {
  const spacing = format.lineSpacing;
  if (!spacing) {
    return undefined;
  }
  return spacing.multiple === 1
    ? { times: spacing.twips / SINGLE_LINE_TWIPS }
    : { points: spacing.twips / TWIPS_PER_POINT };
}

/**
 * How a style looks, read as typed fields beside `styleLook`: its sample's first paragraph gives
 * the font, size and paragraph formatting, its first run's character formatting.
 *
 * @param styled - The style.
 * @returns Its look and its own choices. What its sample does not set is `undefined`.
 */
export function styleFormat(styled: ProjectStyle): StyleFormat {
  const first = documentRichText(styled.format).paragraphs[0];
  const paragraph = first?.format ?? {};
  const run = first?.content[0]?.format ?? first?.end.format ?? {};
  const font = run.font?.name;
  return {
    type: styled.type,
    font,
    size: run.size,
    bold: run.bold === true || BOLD_FONT.test(font ?? ''),
    italic: run.italic === true || ITALIC_FONT.test(font ?? ''),
    alignment: paragraph.alignment,
    leftIndent: points(paragraph.leftIndent),
    firstIndent: points(paragraph.firstIndent),
    rightIndent: points(paragraph.rightIndent),
    spaceBefore: points(paragraph.spaceBefore),
    spaceAfter: points(paragraph.spaceAfter),
    lineSpacing: lineSpacing(paragraph),
    next: styled.next,
    shortcut: styled.shortcut,
    box: styled.box,
  };
}

/** What a paragraph style does to a paragraph's shape: how its lines line up, and its indents. */
export type StyleShape = Pick<
  ParagraphFormat,
  'alignment' | 'leftIndent' | 'firstIndent' | 'rightIndent'
>;

/**
 * What a style's sample does to a paragraph's shape: a character style's does nothing to it.
 *
 * @param style - The style.
 * @returns The alignment and indents its sample sets, and nothing it leaves at the default.
 */
export function styleShape({ type, format }: ProjectStyle): StyleShape {
  const [first] = type.startsWith('Para') ? documentRichText(format).paragraphs : [];
  const { alignment, leftIndent, firstIndent, rightIndent } = first?.format ?? {};
  return Object.fromEntries(
    Object.entries({ alignment, leftIndent, firstIndent, rightIndent }).filter(
      ([, value]) => value !== undefined,
    ),
  );
}

/**
 * The project's styles as their file, as Scrivener writes it. Refuses the styles when the read of
 * their file found anything that the library does not know.
 *
 * @param project - The project's styles, and what the read of its styles file found that the
 *   library does not know.
 * @param fontOf - Gives the font for a style whose sample has none. The one of a new project by
 *   default.
 * @returns The `Files/styles.xml` file's text.
 * @throws {@link UnsupportedError} When the read of the styles file found anything that the library
 *   does not know, or anything missing.
 */
export function writeStyles(
  { styles, unsupported }: Pick<Project, 'styles' | 'unsupported'>,
  fontOf: FontOf = newTextFont,
): string {
  return stylesText(styles, unsupported.styles, fontOf);
}

/**
 * Styles as the text of their file, as `writeStyles` writes a project's. `unread` is what the read of
 * their file found that the library does not know. A style whose sample has no font takes the one
 * that `fontOf` gives, and stays as it was where nothing gives one. Its `fontChange` still says
 * whether text in the style takes that font.
 */
export function stylesText(styles: ProjectStyle[], unread: Unread, fontOf?: FontOf): string {
  refuseUnknown('the styles file', unread);
  return stylesXml(styles, fontOf);
}

/** Styles as the text of their file, whatever the read of it found that the library does not know. */
export function stylesXml(styles: ProjectStyle[], fontOf?: FontOf): string {
  const written = fontOf
    ? styles.map((held) => ({ ...held, format: sampleInFont(held.format, fontOf) }))
    : styles;
  return writeXml(stylesFile.write({ styles: written }));
}

/**
 * The path of a project's styles file, `Files/styles.xml`, which names the styles that its
 * documents' style markers number.
 *
 * @param dir - The project's `.scriv` folder.
 * @returns The file's path.
 */
export const stylesFilePath = (dir: string): string => path.join(dir, 'Files', 'styles.xml');

/**
 * A project's styles, from its `Files/styles.xml`. None when it has no such file.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - The file system that holds it.
 * @param unread - Where the read puts what the file holds that the library does not know.
 * @returns The styles.
 */
export async function readStyles(
  dir: string,
  files: FileReads,
  unread: Unread = newUnread(),
): Promise<ProjectStyle[]> {
  const file = stylesFilePath(dir);
  if (!(await isThere(files, file))) {
    return [];
  }
  return stylesFile.read(await readXmlAsync(file, 'Styles', files, { unread }), unread).styles;
}
