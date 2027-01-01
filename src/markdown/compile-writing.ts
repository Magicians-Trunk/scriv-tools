/** How the compile of a model writes text, as far as the blocks of a file need to know. */
import { heldStyle, styleIn } from './held-styles.ts';
import { escapedMarks } from '../document/resolve-markup.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { emptyLines, linesOf, tightStyles } from '../document/paragraph-spacing.ts';
import { keepsAsTyped } from '../document/paragraph-styles.ts';
import { sampleOf } from '../edit/edit-pieces.ts';
import { pointsIn, TWIPS_PER_POINT } from '../edit/paragraph-spacing.ts';
import type { ParagraphSpace } from '../edit/paragraph-spacing.ts';
import { textSizes } from '../edit/text-sizes.ts';
import { storedLook } from '../rtf/plain-look.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { styleRoles } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';
import { hasOnlySingleReturns, hasSingleReturn } from './kept-returns.ts';
import { spacesStyle as formatSpaces } from './style-runs.ts';

/** The empty lines that the compile writes before and after a paragraph for its space. */
export interface SpaceLines {
  /** How many it writes before the paragraph. */
  before: number;
  /** How many it writes after the paragraph. */
  after: number;
}

/** What the blocks need to know of how the compile writes text. */
export interface CompileWriting {
  /** Whether the compile escapes Markdown's punctuation in the text. */
  escapes: boolean;
  /** Whether the compile escapes a star and an underscore in the text, and no other mark. */
  escapesEmphasis: boolean;
  /** Whether the compile writes the text of a style as it stands, with no escapes and no marks. */
  keepsAsTyped: (style: string | undefined) => boolean;
  /** Whether the compile converts rich text to MultiMarkdown. */
  scripts: boolean;
  /** Whether the compile turns paragraph spacing into empty lines. */
  spaces: boolean;
  /** Whether the compile writes an empty line around each paragraph of a style. */
  spacesStyle: (style: string) => boolean;
  /** How many line breaks end the text that a style writes after a run, and after each paragraph. */
  breaksOfStyle: (style: string | undefined) => {
    /** How many end the text after a run. */
    run: number;
    /** How many end the text after each paragraph. */
    paragraph: number;
  };
  /**
   * Whether the compile writes each paragraph of a style, or of none, on its own line, with no empty
   * line and no text of the style between two. Each line of the text is then a paragraph.
   */
  ownLines: (style: string | undefined) => boolean;
  /**
   * Whether the compile writes no empty line between two paragraphs of a raw markup style, by the
   * style. It sets text apart in a format of rich text, and not raw markup.
   */
  rawLines: (style: string | undefined) => boolean;
  /** Whether the format has a block quote style, whose every line the compile starts with `>`. */
  marksQuotes: boolean;
  /** The styles whose space the format sets itself, to no empty line. */
  tightStyles: ReadonlySet<string | undefined>;
  /** Whether a list style is one of those. */
  tightLists: boolean;
  /** How many empty lines the project's own space of a paragraph style comes to after it. */
  linesAfterStyle: (style: string) => number;
  /** How many empty lines the space of a style comes to after it: the format's, or else its own. */
  linesAfterEither: (style: string) => number;
  /** The space that the project gives the paragraphs of a style, or those of none, in points. */
  styleSpace: (style: string | undefined) => Required<ParagraphSpace>;
  /** Whether the format sets the space of a style, over that of the paragraph and of the project. */
  setsSpace: (style: string) => boolean;
  /**
   * The empty lines that the compile writes for a space, in points, of a paragraph in a style, whose
   * text has a size.
   */
  spaceLines: (
    style: string | undefined,
    space: Required<ParagraphSpace>,
    size?: number,
  ) => SpaceLines;
  /** Whether the format writes text of its own around the text of a style. */
  marks: (style: string) => boolean;
  /** Whether a paragraph style writes text once, before or after a run of its paragraphs. */
  writesOnce: (style: string) => boolean;
  /** The style of a code block in no language. */
  codeStyle: string;
  /** Whether the format has a style. */
  hasStyle: (style: string) => boolean;
  /** Whether the compile cuts the whitespace at the end of each document. */
  trims: boolean;
  /**
   * Whether the list styles write a line break after a run. A list of more than one run then takes no
   * style, or the line break would stand between its items.
   */
  endsLists: boolean;
  /** Whether the compile writes curly quotes as straight ones. */
  straightQuotes: boolean;
  /**
   * Whether an empty line is a paragraph of its own: a single return goes between the sections, and
   * the compile turns no paragraph spacing into empty lines.
   */
  keepsReturns: boolean;
  /**
   * Whether a single return goes between two texts with no title, in a format that turns paragraph
   * spacing into empty lines and keeps the white space at the end of each document. It ends the empty
   * line that the space after the first one writes.
   */
  returnsAfterSpace: boolean;
  /** How the compile writes the marks of lists. */
  markdown: MarkdownStyle;
  /**
   * Whether a single return goes between two texts with no title. After a section that ends in no line
   * break of its own, the compile writes it as two spaces and a line break, with no empty line.
   */
  singleReturns: boolean;
}

/** How many line breaks end a text. */
export const endBreaks = (text: string) => /\n*$/.exec(text)![0].length;

/** How the compile of a model writes text, with the size of the plain text that its project stores. */
export async function writingOf(model: ScrivenerModel): Promise<CompileWriting> {
  return compileWriting(model, (await storedLook(model.project))?.character.size);
}

/** Whether a list style of the format writes a line break after its text, so that no list goes on past it. */
export const endsLists = (
  { styles }: ScrivenerModel['format'],
  { bullet, numbered }: Pick<StyleRoles, 'bullet' | 'numbered'>,
): boolean =>
  [bullet, numbered].some((name) => endBreaks(styles.get(name ?? '')?.suffix ?? '') > 0);

/** Whether the compile writes each paragraph of a style on a line of its own, with no mark on it. */
function writesOwnLines(
  { format, settings }: Pick<ScrivenerModel, 'format' | 'settings'>,
  tight: CompileWriting['tightStyles'],
  name: string | undefined,
): boolean {
  const { of } = heldStyle(name) ?? {};
  if (of !== undefined && of === format.blockQuoteStyle) {
    // The mark of a quote starts each paragraph, and a quote in a list item has no space.
    return !formatSpaces(format, of);
  }
  const { paraPrefix, paraSuffix } = styleIn(format, name) ?? {};
  const isAlone = format.paragraphSpacing ? tight.has(name) : settings.text.richText === undefined;
  return isAlone && !paraPrefix && !paraSuffix;
}

/**
 * How the compile of a model writes text.
 *
 * @param model - The model.
 * @param plainSize - The size of the project's plain text, in points, which a style that sets none keeps.
 */
export function compileWriting(
  { format, settings, project }: ScrivenerModel,
  plainSize?: number,
): CompileWriting {
  const sizes = textSizes(project.styles, plainSize);
  const linesAfterStyle = (name: string) => {
    const style = project.styles.find((each) => each.name === name);
    if (style === undefined) {
      return 0;
    }
    return emptyLines(sampleOf(style).format.spaceAfter, sizes(name));
  };
  const tight: CompileWriting['tightStyles'] = tightStyles(format);
  const roles = styleRoles(project);
  const { code } = roles;
  return {
    escapes: settings.text.richText?.escape === true,
    escapesEmphasis: escapedMarks(settings.text.richText) === 'emphasis',
    keepsAsTyped: (name) => {
      const style = styleIn(format, name);
      return style !== undefined && keepsAsTyped({ name: name!, style }, format);
    },
    scripts: settings.text.richText !== undefined,
    spaces: format.paragraphSpacing,
    trims: settings.text.removeTrailingWhitespace === true,
    endsLists: endsLists(format, roles),
    straightQuotes: format.removeSmartPunctuation,
    keepsReturns: !format.paragraphSpacing && hasSingleReturn(format),
    returnsAfterSpace:
      format.paragraphSpacing &&
      settings.text.removeTrailingWhitespace !== true &&
      hasOnlySingleReturns(format),
    singleReturns: hasOnlySingleReturns(format),
    spacesStyle: (style) => formatSpaces(format, style),
    breaksOfStyle: (name) => {
      const { suffix = '', paraSuffix = '' } = styleIn(format, name) ?? {};
      return { run: endBreaks(paraSuffix + suffix), paragraph: endBreaks(paraSuffix) };
    },
    ownLines: (name) => writesOwnLines({ format, settings }, tight, name),
    rawLines: (name) => !format.paragraphSpacing || tight.has(name),
    marksQuotes: format.blockQuoteStyle !== undefined,
    tightStyles: tight,
    tightLists: [roles.bullet, roles.numbered].some((name) => tight.has(name)),
    styleSpace: (name) => {
      const style = project.styles.find((each) => each.name === name);
      return pointsIn(style && sampleOf(style).format);
    },
    setsSpace: (name) => styleIn(format, name)?.spacing !== undefined,
    spaceLines: (name, { spaceBefore, spaceAfter }, size) => {
      if (!format.paragraphSpacing) {
        return { before: 0, after: 0 };
      }
      const set = styleIn(format, name)?.spacing;
      return set
        ? linesOf(set)
        : {
            before: emptyLines(spaceBefore * TWIPS_PER_POINT, size),
            after: emptyLines(spaceAfter * TWIPS_PER_POINT, size),
          };
    },
    marks: (name) => {
      const style = styleIn(format, name);
      return [style?.prefix, style?.suffix, style?.paraPrefix, style?.paraSuffix].some(Boolean);
    },
    writesOnce: (name) => {
      const style = styleIn(format, name);
      return Boolean(style?.prefix) || Boolean(style?.suffix);
    },
    markdown: format.markdown ?? {},
    codeStyle: code,
    hasStyle: (name) => format.styles.has(name),
    linesAfterEither: (name) => {
      const spacing = styleIn(format, name)?.spacing;
      return spacing === undefined ? linesAfterStyle(name) : linesOf(spacing).after;
    },
    linesAfterStyle,
  };
}
