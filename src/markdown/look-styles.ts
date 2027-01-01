/**
 * The character styles that stand for bold, italics and struck text in a project whose compile
 * leaves direct formatting out. There only the marks that a style writes around its text reach the
 * compiled file, so text in a look needs the style that writes the marks of that look.
 */
import { CHARACTER, findFormatFile } from '../compile/compile-format.ts';
import { readCompileChoices } from '../compile/compile-choices.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { StyleDesign } from '../compile/format-design.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { isFailedRead } from '../project/held-files.ts';
import type { Project } from '../project/project.ts';
import { isCodeStyle } from './code-styles.ts';
import type { StyleRoles } from './style-mapping.ts';

/** A look of text that a style can stand for. */
export type StyledLook = 'bold' | 'italic' | 'strike';

/** The looks of text that a style can stand for. */
export const LOOKS = ['bold', 'italic', 'strike'] as const satisfies readonly StyledLook[];

/** The character style that writes the marks of each look, where the project has one. */
export interface LookStyles {
  /** The style that writes the marks of bold. */
  bold?: string;
  /** The style that writes the marks of italics. */
  italic?: string;
  /** The style that writes the marks of struck text. */
  strike?: string;
  /** The style that writes the marks of bold with italics. */
  boldItalic?: string;
}

/** What a piece of text has of the looks: as direct formatting, and by its character style. */
export type LookedText = Pick<Inline, StyledLook | 'style'>;

/** The marks that Markdown reads as each look, or as bold with italics, each with its closing marks. */
const MARKS: Readonly<Record<keyof LookStyles, Readonly<Record<string, string>>>> = {
  bold: { '**': '**', __: '__' },
  italic: { '*': '*', _: '_' },
  boldItalic: {
    '***': '***',
    ___: '___',
    '**_': '_**',
    '__*': '*__',
    '*__': '__*',
    '_**': '**_',
  },
  strike: { '~~': '~~' },
};

/** What a format's character style writes around its text. */
export type WritingStyle = Pick<StyleDesign, 'name' | 'prefix' | 'suffix' | 'deleteText'>;

/** Whether a style writes one of these marks around its text. */
const writes = (
  { prefix, suffix, deleteText }: Omit<WritingStyle, 'name'>,
  marks: Readonly<Record<string, string>>,
): boolean => !deleteText && prefix in marks && suffix === marks[prefix];

/** Whether a style writes the marks of bold with italics around its text. */
export const writesBothLooks = (style: Omit<WritingStyle, 'name'>): boolean =>
  writes(style, MARKS.boldItalic);

/**
 * The character styles of a format that write the marks of each look around their text. The style of
 * a role comes before another that writes the same marks.
 *
 * @param project - The project, whose list of styles holds each one.
 * @param styles - The format's character styles.
 * @param roles - Which style means what in the project.
 * @param isStruckKept - Whether the compile keeps struck text, which a style would put back.
 */
export function lookStylesIn(
  project: Pick<Project, 'styles'>,
  styles: readonly WritingStyle[],
  { strong, emphasis }: Pick<StyleRoles, 'strong' | 'emphasis'>,
  isStruckKept: boolean,
): LookStyles {
  const held = new Set(project.styles.map(({ name }) => name));
  const roleOf: LookStyles = {
    ...(strong === undefined ? {} : { bold: strong }),
    ...(emphasis === undefined ? {} : { italic: emphasis }),
  };
  const found: LookStyles = {};
  for (const look of ['bold', 'italic', 'boldItalic', 'strike'] as const) {
    const writing = styles.filter(
      (style) =>
        held.has(style.name) && writes(style, MARKS[look]) && (look !== 'strike' || isStruckKept),
    );
    const style = writing.find(({ name }) => name === roleOf[look]) ?? writing[0];
    if (style) {
      found[look] = style.name;
    }
  }
  return found;
}

/**
 * How a project that converts no rich text compiles: its choices, and the design of its format. None
 * where it converts rich text, or where the compile stops on its settings or its format, as the
 * compile itself says so.
 */
async function compiledWith(project: Project) {
  try {
    const choices = readCompileChoices(project);
    return choices.convertRichText
      ? undefined
      : { choices, design: readFormatDesign(await findFormatFile(project)) };
  } catch (error) {
    if (isFailedRead(error)) {
      throw error;
    }
    return undefined;
  }
}

/**
 * The character styles that a person's bold, italics and struck text go in, by what each writes
 * around its text in the format that the project compiles with. The style of a role comes before
 * another that writes the same marks.
 *
 * @param project - The project.
 * @param roles - Which style means what in the project.
 * @returns The styles, or nothing where the compile converts rich text, which writes the marks of
 *   direct formatting itself.
 * @throws Error What stopped a read of a format's file, as the files give it.
 */
export async function lookStyles(
  project: Project,
  roles: Pick<StyleRoles, 'strong' | 'emphasis'>,
): Promise<LookStyles | undefined> {
  if (!project.compileSettings) {
    return undefined;
  }
  const compiled = await compiledWith(project);
  if (!compiled) {
    return undefined;
  }
  const styles = compiled.design.styles.filter(({ type }) => type === CHARACTER);
  return lookStylesIn(project, styles, roles, !compiled.choices.deleteStruckThrough);
}

/** The looks that a character style stands for, or nothing for another style. */
export function looksOfStyle(
  style: string | undefined,
  { bold, italic, boldItalic, strike }: LookStyles,
): readonly StyledLook[] | undefined {
  switch (style) {
    case undefined:
      return undefined;
    case boldItalic:
      return ['bold', 'italic'];
    case bold:
      return ['bold'];
    case italic:
      return ['italic'];
    case strike:
      return ['strike'];
    default:
      return undefined;
  }
}

/** Whether a character style stands for this look, alone or with another. */
export const standsFor = (
  style: string | undefined,
  look: StyledLook,
  styles: LookStyles,
): boolean => looksOfStyle(style, styles)?.includes(look) === true;

/** Whether a character style stands for a look. */
export const standsForLook = (style: string | undefined, styles: LookStyles = {}): boolean =>
  looksOfStyle(style, styles) !== undefined;

/**
 * The looks that some text shows: its direct formatting, and what its character style stands for.
 *
 * @param text - The text.
 * @param styles - The styles that stand for looks, if the project has them.
 */
export function shownLooks(text: LookedText, styles: LookStyles = {}): Set<StyledLook> {
  return new Set([
    ...LOOKS.filter((look) => text[look]),
    ...(looksOfStyle(text.style, styles) ?? []),
  ]);
}

/**
 * Some text in these looks: in the style that stands for the most of them, and the rest as direct
 * formatting. Text has one character style, so text in a style that stands for no look keeps it,
 * and takes each look as direct formatting.
 *
 * @param looks - The looks that the text has from now on.
 * @param style - The character style that the text is in, if any.
 * @param styles - The styles that stand for looks, if the project has them.
 */
export function lookedText(
  looks: ReadonlySet<StyledLook>,
  style: string | undefined,
  styles: LookStyles = {},
): LookedText {
  const own = looksOfStyle(style, styles);
  let given = style;
  if (style === undefined || own !== undefined) {
    const both = looks.has('bold') && looks.has('italic') ? styles.boldItalic : undefined;
    const stays = own?.every((look) => looks.has(look)) ? style : undefined;
    const [first] = LOOKS.flatMap((look) => (looks.has(look) ? (styles[look] ?? []) : []));
    given = both ?? stays ?? first;
  }
  const covered = looksOfStyle(given, styles) ?? [];
  const text: LookedText = given === undefined ? {} : { style: given };
  for (const look of LOOKS) {
    if (looks.has(look) && !covered.includes(look)) {
      text[look] = true;
    }
  }
  return text;
}

/** What some text becomes in the style that stands for one of its looks, or nothing where it can't. */
function inStyleOf(piece: Inline, look: StyledLook, styles: LookStyles): Inline[] | undefined {
  const { bold: _bold, italic: _italic, strike: _strike, style, ...rest } = piece;
  const looked = lookedText(shownLooks(piece, styles), style, styles);
  if (!piece[look] || piece.note || standsFor(style, look, styles) || looked[look]) {
    return undefined;
  }
  const { text } = piece;
  const start = text.length - text.trimStart().length;
  const end = Math.max(start, text.trimEnd().length);
  // The marks of a look go right beside its words.
  return [
    { ...rest, text: text.slice(0, start) },
    { ...rest, ...looked, text: text.slice(start, end) },
    { ...rest, text: text.slice(end) },
  ].filter((each) => each.text !== '');
}

/**
 * The style that some of a paragraph's text can take for one of its looks, or nothing where none of
 * it can. Text in code takes no style, and text in a style that stands for no look keeps that.
 */
export function styleTaken(
  { style, text }: Pick<WrittenParagraph, 'style' | 'text'>,
  look: StyledLook,
  roles: StyleRoles,
): string | undefined {
  if (isCodeStyle(style, roles)) {
    return undefined;
  }
  const styled = text.flatMap((piece) => inStyleOf(piece, look, roles.looks ?? {}) ?? []);
  return styled.find((piece) => piece.style !== undefined)?.style;
}

/**
 * Paragraphs whose text with a look as direct formatting goes in the style that stands for the look,
 * wherever it can.
 *
 * @param paragraphs - The paragraphs, which stay as they are.
 * @param look - The look.
 * @param roles - Which style means what in the project, with the styles that stand for looks.
 */
export const withLookStyle = (
  paragraphs: readonly WrittenParagraph[],
  look: StyledLook,
  roles: StyleRoles,
): WrittenParagraph[] =>
  paragraphs.map((paragraph) =>
    styleTaken(paragraph, look, roles) !== undefined
      ? {
          ...paragraph,
          text: paragraph.text.flatMap((piece) => inStyleOf(piece, look, roles.looks!) ?? [piece]),
        }
      : paragraph,
  );
