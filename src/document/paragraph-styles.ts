/**
 * A format's styles as the build of a paragraph reads them, and the markup each puts around its
 * text or at the start of a line.
 */
import { styleNamed } from '../compile/style-named.ts';
import type { CompileFormat, FormatStyle } from '../compile/compile-format.ts';
import type { LeftOut } from '../compile/left-out.ts';
import { lookMarker, withGiven } from './direct-look.ts';
import type { DirectLook, GivenLook, LookGiver } from './direct-look.ts';
import type { RichTextOptions } from './resolve-markup.ts';
import type { LookStyles } from '../markdown/look-styles.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { TextInput } from './document-text.ts';
import { markup } from '../compile/output.ts';
import type { GivenMarks, OutputNode } from '../compile/output.ts';
import type { Shaper } from '../rtf/shaper.ts';

/** The styles a format gives MultiMarkdown's own meanings. */
export type StyleFunctions = Pick<
  CompileFormat,
  'codeSpanStyle' | 'blockQuoteStyle' | 'codeBlockStyle'
>;

/** What a style counts for: a paragraph, or a run of text inside one. */
type StyleScope = Parameters<typeof styleNamed>[2];

/** A format style, with the name the document's style markers give it. */
export interface NamedStyle {
  name: string;
  style: FormatStyle;
  /** The setting of the section layout that gives it, in a compile that keeps the shapers. */
  by?: Shaper;
}

/** The styles open where a paragraph starts, or ends: they carry on from one to the next. */
export interface OpenStyles {
  /** The open paragraph style. The section layout's style for the text when none is. */
  paragraph: NamedStyle | undefined;
  character: NamedStyle | undefined;
}

/** The styles that write the marks of looks, and the look that a style gives its text in the project. */
interface AroundCode {
  styles: LookStyles;
  lookOf: (style: string | undefined) => CharacterFormat;
}

/** What the build of paragraphs reads: the format's styles, and the layout's style for the text. */
export interface StyleEnvironment {
  format: StyleFunctions;
  styleOf: (name: string, scope: StyleScope) => NamedStyle;
  textStyle: NamedStyle | undefined;
  /** Convert rich text to MultiMarkdown, when it is on. */
  richText?: RichTextOptions;
  /** Takes each setting that the compile goes on without. */
  leftOut?: LeftOut | undefined;
  /** Marks each range with the settings that shaped it. */
  keepsShapers?: true;
  /** What writes the marks of a look around code too, where the compile does that. */
  aroundCode?: AroundCode;
  /** The setting of the section layout that puts text in its styles, where the shapers are kept. */
  layoutShaper?: Shaper;
}

export const NO_STYLE: FormatStyle = {
  prefix: '',
  suffix: '',
  paraPrefix: '',
  deleteText: false,
  paragraphOnly: false,
  rawMarkup: false,
};

/** A style of the format, by its name. It takes what the style sets that the compile goes on without. */
export function namedStyle(
  name: string,
  { format, leftOut, settings }: TextInput,
  scope: StyleScope,
): NamedStyle {
  const style = styleNamed(format, name, scope) ?? NO_STYLE;
  leftOut?.addParts(
    style.leftOut ?? [],
    `the style "${name}"`,
    settings.text.richText !== undefined,
  );
  return { name, style };
}

/** A character style's prefix and suffix. A code span also gets MultiMarkdown's backticks. */
export function styleEnds({ name, style }: NamedStyle, format: StyleFunctions) {
  const tick = name === format.codeSpanStyle ? '`' : '';
  return { open: tick + style.prefix, close: style.suffix + tick };
}

/**
 * A character style's run. Scrivener writes the whitespace at the end of a code span after its
 * backtick, where Markdown keeps it out of the code.
 */
function styleRun(
  style: NamedStyle,
  format: StyleFunctions,
  look?: GivenMarks,
  typed = false,
): Extract<OutputNode, { kind: 'run' }> {
  const run: Extract<OutputNode, { kind: 'run' }> = {
    kind: 'run',
    ...styleEnds(style, format),
    children: [],
    ...(look ? { endLook: look } : {}),
    ...(typed ? { typedEnds: typed } : {}),
  };
  if (style.name === format.codeSpanStyle) {
    run.spaceAfter = true;
  }
  return run;
}

/** What MultiMarkdown needs at the start of each line of a block quote or code block. */
export function lineMarker(name: string, format: StyleFunctions): string {
  if (name === format.blockQuoteStyle) {
    return '> ';
  }
  return name === format.codeBlockStyle ? '\t' : '';
}

/**
 * The look of a piece of text: its own, with the bold and italics that its styles give it. None
 * where the compile converts no rich text.
 */
export function styledLook(
  look: DirectLook | undefined,
  { paragraph, character }: OpenStyles,
): DirectLook | undefined {
  if (!look) {
    return undefined;
  }
  const givers = [paragraph, character].map((open): [GivenLook | undefined, LookGiver] => [
    open?.style.look,
    { setting: 'styles/look-unplaced', holder: `the style "${open?.name}"` },
  ]);
  const giver = givers.findLast(([given]) => given !== undefined);
  const given = withGiven(look, ...givers.map(([each]) => each));
  return giver ? { ...given, given: giver[1] } : given;
}

/**
 * The bold and italics of what the open styles write at the ends of their text: those of the text
 * itself, to match L&L manual 24.5.3, Compile Style Options.
 */
function endLook(open: OpenStyles, environment: StyleEnvironment): GivenMarks | undefined {
  const { format, richText } = environment;
  if (openKeepsAsTyped(open, format)) {
    return undefined;
  }
  const look = styledLook(richText && { bold: false, italic: false }, open);
  return look?.given && { marker: lookMarker(look), ...look.given };
}

/** The settings of a character style that shape the text in it, and those that put the text in it. */
export function characterShapers(
  { name, style, by }: NamedStyle,
  format: StyleFunctions,
): Shaper[] {
  return [
    {
      style: name,
      settings: [
        ...(style.prefix === '' ? [] : ['styles/character-style-prefix' as const]),
        ...(style.suffix === '' ? [] : ['styles/character-style-suffix' as const]),
        ...(style.rawMarkup ? ['styles/raw-markup' as const] : []),
        ...(style.look ? ['styles/look' as const] : []),
      ],
    },
    ...(name === format.codeSpanStyle
      ? [{ settings: ['markdown-options/code-span-style' as const] }]
      : []),
    ...(by ? [by] : []),
  ];
}

/**
 * The settings of a paragraph style that shape a paragraph in it as a whole, and those that put it in
 * the style. What the style writes at the ends has marks of its own.
 */
export function paragraphShapers(
  { name, style, by }: NamedStyle,
  isHeading: boolean,
  format: StyleFunctions,
): Shaper[] {
  return [
    {
      style: name,
      settings: [
        ...(style.rawMarkup ? ['styles/raw-markup' as const] : []),
        ...(style.look ? ['styles/look' as const] : []),
        ...(isHeading ? ['styles/header-level' as const] : []),
      ],
    },
    ...(name === format.blockQuoteStyle
      ? [{ settings: ['markdown-options/block-quote-style' as const] }]
      : []),
    ...(name === format.codeBlockStyle
      ? [{ settings: ['markdown-options/code-block-style' as const] }]
      : []),
    ...(by ? [by] : []),
  ];
}

/** The run of a character style that opens, whose prefix and suffix are in the look of its text. */
export function openedRun(
  character: NamedStyle,
  paragraph: NamedStyle | undefined,
  environment: StyleEnvironment,
): ReturnType<typeof styleRun> {
  const open = { paragraph, character };
  const look = endLook(open, environment);
  const run = styleRun(character, environment.format, look, escapesEnds(open, environment));
  return environment.keepsShapers
    ? { ...run, shapers: characterShapers(character, environment.format) }
    : run;
}

/**
 * Whether the compile escapes what the open styles write at the ends of their text, as it does the
 * text itself.
 */
const escapesEnds = (
  { paragraph, character }: OpenStyles,
  { format, richText }: StyleEnvironment,
): boolean => richText?.escape === true && !openKeepsAsTyped({ paragraph, character }, format);

/** The settings of what a paragraph style writes at the ends of its text, and of each paragraph. */
const END_SETTINGS = {
  prefix: 'styles/paragraph-style-prefix',
  suffix: 'styles/paragraph-style-suffix',
  paraPrefix: 'styles/paragraph-prefix',
  paraSuffix: 'styles/paragraph-suffix',
} as const;

/** What a paragraph style writes at an end of its text, in the bold and italics of that text. */
export function endMarkup(
  end: keyof typeof END_SETTINGS,
  paragraph: NamedStyle,
  environment: StyleEnvironment,
): OutputNode {
  const { name, style } = paragraph;
  const text = style[end] ?? '';
  const side = end === 'prefix' || end === 'paraPrefix' ? 'open' : 'close';
  const open = { paragraph, character: undefined };
  const look = endLook(open, environment);
  const node = markup(text, look && { ...look, side }, escapesEnds(open, environment));
  return environment.keepsShapers && text !== ''
    ? { ...node, shapers: [{ style: name, settings: [END_SETTINGS[end]] }] }
    : node;
}

/** What a style writes before a paragraph. An empty one takes no indent. */
export const linePrefix = (
  paragraph: NamedStyle,
  environment: StyleEnvironment,
  isEmpty: boolean,
): OutputNode =>
  isEmpty && paragraph.style.paraPrefix.trim() === ''
    ? markup('')
    : endMarkup('paraPrefix', paragraph, environment);

/** Whether a style keeps its text as typed: raw markup, a code span or a code block. */
export const keepsAsTyped = (
  { name, style }: NamedStyle,
  { codeSpanStyle, codeBlockStyle }: StyleFunctions,
): boolean => style.rawMarkup || name === codeSpanStyle || name === codeBlockStyle;

/** Whether one of the open styles keeps its text as typed: raw markup, a code span or block. */
export const openKeepsAsTyped = (
  { paragraph, character }: OpenStyles,
  format: StyleFunctions,
): boolean =>
  [paragraph, character].some((open) => open !== undefined && keepsAsTyped(open, format));
