/**
 * Compiled text read back by the format's own styles. A paragraph style writes its prefix once
 * before a run of paragraphs, and its suffix once after it. It writes its line marker and paragraph
 * prefix at the start of each line. A character style writes its prefix and suffix around a run of
 * text inside a paragraph. A run of paragraphs can start with the text that a style writes before
 * its own, and end with the text it writes after. Such a run comes back in that style, without that
 * text. A run of text between a character style's texts does too, outside code. The block quote
 * style keeps its text, which Markdown reads as a quote, and the run takes the style. So do the
 * code blocks style and a style that opens a code fence, where Markdown reads their text as the
 * same code: a fence on a line of its own, or the code blocks setting's tab alone. Code in another
 * form, such as a fence with no line break after it, has its code on the fence's line. Its run
 * comes back by the style's own text, line by line, as typed. A table's lines start no run, since
 * the compile writes a style's text inside a cell, not before the table. A table's rows end at the
 * first line that is no row, as the compile writes each row on a line that starts with `|`. A line
 * in brackets right under them is the table's caption, in the format's captions style. A run that
 * styles start alike, and that each of them ends, takes none: it says which styles fit it, for the
 * uncompile's settings to decide.
 */
import { escapedMarks } from '../document/resolve-markup.ts';
import { asTypedBy } from '../markdown/typed-text.ts';
import { formatLookStyles } from '../document/unwritten-looks.ts';
import type { LookStyles } from '../markdown/look-styles.ts';
import { codeAsTextOf } from './code-as-text.ts';
import type { AsTyped } from '../markdown/typed-text.ts';
import { separatorsBack } from '../markdown/separator-texts.ts';
import type { RootContent } from 'mdast';
import { compileWriting } from '../markdown/compile-writing.ts';
import { tagStyleOf } from '../markdown/inline-tags.ts';
import type { ListLines } from '../markdown/character-runs.ts';
import { runBackOf } from '../markdown/classify-steps.ts';
import type { Opening } from '../markdown/classify-steps.ts';
import { withoutCharacters } from './character-cuts.ts';
import { FENCE, FENCE_CHARACTERS, opensFence } from '../markdown/fence-languages.ts';
import { blocksIn, pointAt } from './block-places.ts';
import { definitionsIn, withDefinitions } from './piece-definitions.ts';
import { rawPieces } from './text-pieces.ts';
import type { Piece } from './text-pieces.ts';
import { goesOn, startsTable } from './line-reads.ts';
import { tableAt } from './table-places.ts';
import { markdownBlocks } from '../markdown/read-markdown.ts';
import type { Atom, Block, TextBlock } from '../markdown/markdown-tree.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { readOptions } from './raw-items-back.ts';
import { isByPlace } from './styles-by-place.ts';
import type { RawItemsBack } from './raw-items-back.ts';

/** The format's styles that run back, as the uncompile reads them. */
export interface StylesBack {
  /** The paragraph styles that run back, by their text, with and without the marks of their look. */
  openings: Opening[];
  /** The character styles that run back, by their text, the longest first. */
  characters: Opening[];
  /** The paragraph styles that open alike, by their text, the longest first. */
  alike: Opening[];
  /** The styles that the format writes text for. */
  marked: ReadonlySet<string>;
  /** The format's block quote style, whose text Markdown reads itself. */
  quote?: string;
  /** How the compile writes the marks of lists. */
  marks?: MarkdownStyle;
  /** The format's code blocks style, whose text Markdown reads itself as code. */
  code?: string;
  /** The format's captions style, whose paragraph under a table is the table's caption. */
  caption?: string;
  /** The format's character style that writes Markdown's marks of bold around its text. */
  bold?: string;
  /** The format's character style for the HTML tags in a sentence, which writes them as they stand. */
  tagStyle?: string;
  /** The format's character styles that write the marks of looks. */
  looks?: LookStyles;
  /** The texts that the format can write between two sections, as `separatorsBack` gives them. */
  separators: readonly string[];
  /**
   * Whether the compile writes the text as it stands, with no escapes of its own. Then each
   * backslash and character reference in the Markdown is the text's own. Where the compile converts
   * rich text, it still escapes a star and an underscore.
   */
  asTyped?: AsTyped;
  /**
   * Which backticks in a line are the text's own. The compile writes them only around text in a
   * character style, so all are where the format's style for code spans is a paragraph style. Where
   * the text is as typed, so are those that the compile would write in another way.
   */
  codeAsText?: 'all' | 'unwritten';
  /**
   * Whether the compile writes each paragraph on its own line, with no empty line between two, and
   * no layout writes a text in the place of an empty line.
   */
  ownLines?: boolean;
  /** What reads the parts of a list that a project can't hold, where the text that changes holds some. */
  rawItems?: RawItemsBack;
  /**
   * What a block of code or an element of an MDX file comes back as, for such a file: its paragraphs, or why it can't
   * come back. None where it is text. An empty line can part it from text after it.
   */
  mdxCode?: (code: string, isParted: boolean) => TextBlock[] | string | undefined;
  /**
   * What an alert comes back as where no style writes it, for a file with an alert: its lines as raw
   * markup, or why they can't come back. None where a style writes the alert.
   */
  rawAlert?: (alert: string, isParted: boolean) => TextBlock[] | string | undefined;
}

/** Markdown's marks of bold, as a style writes them. */
const BOLD = '**';

/**
 * The styles of a model's format that run back, by the steps of its compile.
 *
 * @param model - The model, whose format gives the styles.
 */
export async function stylesBackOf(model: ScrivenerModel): Promise<StylesBack> {
  const { openings, characters, alike, marked, chain } = await runBackOf(model);
  const layouts = [...model.format.layouts.values()].map((layout) => ({ layout }));
  const used = [...layouts, { layout: undefined }];
  const { separators } = await separatorsBack(model, chain, used);
  const bold = characters.find(({ text, closing }) => text === BOLD && closing === BOLD)?.style;
  const tagStyle = tagStyleOf(model.format);
  const asTyped = asTypedBy(escapedMarks(model.settings.text.richText));
  const { blockQuoteStyle: quote, codeBlockStyle: code, captionStyle: caption } = model.format;
  const isOpening = ({ style }: Opening) => !isByPlace(model, style);
  return {
    openings: openings.filter(isOpening),
    characters,
    alike: alike.filter(isOpening),
    marked,
    separators,
    ...(bold === undefined ? {} : { bold }),
    ...(tagStyle === undefined ? {} : { tagStyle }),
    looks: formatLookStyles(model),
    ...(quote === undefined ? {} : { quote }),
    ...(code === undefined ? {} : { code }),
    ...(caption === undefined ? {} : { caption }),
    marks: model.format.markdown ?? {},
    asTyped,
    ...codeAsTextOf(model, asTyped),
    ownLines:
      compileWriting(model).ownLines(undefined) &&
      !layouts.some(({ layout }) => layout.blankLineSeparator.trim() !== ''),
  };
}

/** Whether a place in the text starts a block: the text's start, or the line after an empty one. */
const startsBlock = (text: string, at: number) =>
  at === 0 || (text[at - 1] === '\n' && (at === 1 || text[at - 2] === '\n'));

/**
 * Where a run of paragraphs in a style ends. A style with text after its own ends at the first
 * line that ends with that text. One with none ends at its paragraph's end. None where no line
 * ends with its text.
 */
function runEnd(
  text: string,
  at: number,
  { text: opening, closing, lineEnd: each }: Opening,
): number | undefined {
  // Where each line ends as the run does, only the end of the block ends the run.
  if (closing === each) {
    const blank = text.indexOf('\n\n', at);
    const end = blank < 0 ? text.length : blank;
    return text.slice(at, end).endsWith(closing) ? end : undefined;
  }
  for (let close = text.indexOf(closing, at + opening.length); close >= 0;) {
    const end = close + closing.length;
    if (end === text.length || text[end] === '\n') {
      return end;
    }
    close = text.indexOf(closing, close + 1);
  }
  return undefined;
}

/** The last line of a prefix as a fence with words after its characters, such as a language. */
const FENCE_WITH_WORDS = new RegExp(`(?:^|\\n)${FENCE_CHARACTERS}[^\`\\n]*\\n$`);

/** Whether Markdown reads the text after a style's prefix as code: a fence starts the line before it. */
const startsCode = (prefix: string) => FENCE.test(prefix) || FENCE_WITH_WORDS.test(prefix);

/**
 * Whether Markdown reads a code style's run as code with the same text: the style writes a fence
 * on a line of its own, or the code blocks setting's tab and nothing more.
 */
const readsAsCode = ({ text, line, style }: Opening, styles: StylesBack) =>
  startsCode(text) || (style === styles.code && text === line);

/** A run of paragraphs in a style, without the text that the style writes around and in it. */
function ownText(text: string, opening: Opening): string {
  const inner = text.slice(opening.text.length, text.length - opening.closing.length);
  const { line: before, lineEnd: after } = opening;
  if (before === '' && after === '') {
    return inner;
  }
  return inner
    .split('\n')
    .map((line) => (line.startsWith(before) ? line.slice(before.length) : line))
    .map((line, at, lines) =>
      at < lines.length - 1 && line.endsWith(after)
        ? line.slice(0, line.length - after.length)
        : line,
    )
    .join('\n');
}

/**
 * The run of paragraphs that starts at a place: by the longest text that a style writes before its
 * own and that starts there, of the styles whose text after their own ends it. Where more than one
 * style writes the same text around it, it says which. None where no style's run starts there.
 */
function fitAt(text: string, at: number, { openings, alike }: StylesBack) {
  const ends = [...openings, ...alike]
    .filter(({ text: open }) => text.startsWith(open, at))
    .map((opening) => ({ opening, end: runEnd(text, at, opening) }))
    .filter(({ end }) => end !== undefined)
    .toSorted((a, b) => b.opening.text.length - a.opening.text.length);
  const [first] = ends;
  if (first === undefined) {
    return undefined;
  }
  const same = ends.filter(
    ({ opening, end }) =>
      opening.text === first.opening.text &&
      opening.closing === first.opening.closing &&
      end === first.end,
  );
  const alikeStyles = same.length > 1 ? { alike: same.map(({ opening }) => opening.style) } : {};
  return { opening: first.opening, end: first.end!, ...alikeStyles };
}

/** A run of paragraphs in a style as a piece, as Markdown or as the style's own text reads it. */
function pieceOf(
  run: string,
  opening: Opening,
  named: Pick<Piece, 'style' | 'alike' | 'start' | 'end'>,
  styles: StylesBack,
  code: boolean,
): Piece {
  if (code && !readsAsCode(opening, styles)) {
    return { text: ownText(run, opening), ...named, code, lines: true };
  }
  if (code || opening.style === styles.quote) {
    return { text: run, ...named, kept: true, ...(code ? { code } : {}) };
  }
  const own = { text: ownText(run, opening), ...named };
  return goesOn(opening.text) ? { ...own, begun: true } : own;
}

/** Code as the style's own text gives it: a line of code for each line, as typed. */
const codeLines = (text: string): Block[] =>
  text.split('\n').map((value, line) => ({
    kind: 'text',
    shape: { kind: 'code' },
    atoms: [{ value }],
    ...(line === 0 ? { fence: true as const } : {}),
  }));

/** The text in pieces: each run of paragraphs in a style, and the text between them. */
function piecesOf(text: string, styles: StylesBack): Piece[] {
  const pieces: Piece[] = [];
  const codes = rawPieces(text, styles);
  let from = 0;
  let at = 0;
  while (at < text.length) {
    const code = codes.get(at);
    if (code !== undefined) {
      pieces.push({ text: text.slice(from, at), start: from, end: at }, code);
      from = code.end;
      at = from;
      continue;
    }
    const table = startsBlock(text, at) && startsTable(text, at);
    if (table) {
      const { rows, caption } = tableAt(text, at, styles);
      pieces.push({ text: text.slice(from, rows), start: from, end: rows });
      if (caption !== undefined) {
        pieces.push(caption);
      }
      from = caption?.end ?? rows;
      at = from;
      continue;
    }
    const fit = startsBlock(text, at) ? fitAt(text, at, styles) : undefined;
    if (fit !== undefined) {
      const { opening, end, alike } = fit;
      pieces.push({ text: text.slice(from, at), start: from, end: at });
      const run = text.slice(at, end);
      const isCode =
        opening.style === styles.code || opensFence(opening.text) || startsCode(opening.text);
      const named = alike === undefined ? { style: opening.style } : { alike };
      pieces.push(pieceOf(run, opening, { ...named, start: at, end }, styles, isCode));
      from = end;
      at = end;
      continue;
    }
    const next = text.indexOf('\n', at);
    at = next < 0 ? text.length : next + 1;
  }
  pieces.push({ text: text.slice(from), start: from, end: text.length });
  return pieces.filter(
    ({ text: piece, style, alike }) => piece !== '' || style !== undefined || alike !== undefined,
  );
}

/**
 * A text's atom in a paragraph style, with the style that writes the marks of bold in place of the
 * look, where Markdown's other marks made it bold, such as `__one__`. A paragraph style can be bold
 * itself, such as a heading's, and the compile writes no marks for a look that the style has.
 */
function boldStyled(atom: Atom, bold: string | undefined): Atom {
  const { bold: isBold, ...plain } = atom;
  return isBold && bold !== undefined && atom.style === undefined && !atom.code
    ? { ...plain, style: bold }
    : atom;
}

/**
 * Text, run back through the text steps, read as Markdown blocks in the format's styles: a run of
 * paragraphs takes the paragraph style whose text stands around it, and a run of text inside a
 * paragraph the character style whose text does.
 *
 * @param text - The text, run back through the text steps.
 * @param styles - The format's styles that run back.
 * @param listed - Which lines that start with a bullet mark are list lines, whose mark opens no
 *   run of a character style that writes the same text. None by default.
 * @param begun - Whether the text goes on in a line, so that its first line starts no block.
 * @returns The blocks, and what stops the read of the Markdown, if anything.
 */
export function styledBlocks(
  text: string,
  styles: StylesBack,
  listed?: ListLines,
  begun = false,
): { blocks: Block[]; problems: string[] } {
  const blocks: Block[] = [];
  const problems: string[] = [];
  const definitions = definitionsIn(text);
  for (const piece of piecesOf(text, styles)) {
    if (typeof piece.raw === 'string') {
      problems.push(piece.raw);
      continue;
    }
    if (piece.raw !== undefined) {
      blocks.push(...piece.raw);
      continue;
    }
    const { text: cut, runs } = piece.code
      ? { text: piece.text, runs: [] }
      : withoutCharacters(withDefinitions(piece.text, definitions), styles, listed);
    const read = piece.lines
      ? { blocks: codeLines(cut), problems: [] }
      : markdownBlocks(cut, runs, {
          ...readOptions(styles, cut, runs),
          begun: piece.begun === true || (begun && piece.start === 0),
        });
    problems.push(...read.problems);
    blocks.push(
      ...read.blocks.map((block) => {
        if (block.kind !== 'text') {
          return block;
        }
        if (piece.alike !== undefined) {
          return { ...block, alike: piece.alike };
        }
        const atoms = block.atoms.map((atom) => boldStyled(atom, styles.bold));
        return piece.style === undefined ? block : { ...block, atoms, style: piece.style };
      }),
    );
  }
  return { blocks, problems };
}

/**
 * Where the runs of paragraphs in a style are in a text, each with the text that its style writes.
 *
 * @param text - The compiled text.
 * @param styles - The format's styles that run back.
 */
export const runPlaces = (text: string, styles: StylesBack): BlockPlace[] =>
  piecesOf(text, styles)
    .filter(({ style, alike }) => style !== undefined || alike !== undefined)
    .map(({ start, end }) => ({ start, end }));

/**
 * A compiled file's top-level blocks, as Markdown reads them, with each run of code in a form that
 * Markdown does not read as one block of code. A fence with no line break after it has its code on
 * the fence's line, so Markdown would read that code as the fence's language, and the code after
 * it, to the end of the file. The uncompile reads the compiled files by these blocks.
 *
 * @param text - The compiled text.
 * @param styles - The format's styles that run back.
 * @param first - Where its Markdown starts: just past the metadata block, where it has one.
 * @returns The blocks, each with its place in the text.
 */
export function compiledBlocks(text: string, styles: StylesBack, first = 0): RootContent[] {
  const blocks: RootContent[] = [];
  const isMdx = styles.mdxCode !== undefined;
  let from = first;
  for (const piece of piecesOf(text.slice(first), styles).filter(({ lines }) => lines)) {
    const [start, end] = [first + piece.start, first + piece.end];
    blocks.push(...blocksIn(text, from, start, isMdx));
    blocks.push({
      type: 'code',
      value: text.slice(start, end),
      position: { start: pointAt(text, start), end: pointAt(text, end) },
    });
    from = end;
  }
  blocks.push(...blocksIn(text, from, text.length, isMdx));
  return blocks;
}
