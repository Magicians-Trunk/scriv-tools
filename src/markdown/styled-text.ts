/**
 * Text in a character style, as the Markdown reader reads it. A run of text that a character
 * style wrote stands at places in the Markdown, so each character of a text node takes the style
 * of the run that its place is in.
 */
import type { Html, InlineCode, Text } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { looksOfStyle } from './look-styles.ts';
import type { LookStyles, StyledLook } from './look-styles.ts';
import type { Atom } from './markdown-tree.ts';
import { isAsTyped, isInTyped } from './typed-places.ts';
import { unescapeEmphasis } from '../rtf/markdown-escapes.ts';

/** A run of text in a character style, by its place in the Markdown that the reader reads. */
export interface StyleRun {
  /** The style's name. */
  style: string;
  /** Where the run starts. */
  start: number;
  /** Where it ends. */
  end: number;
}

/** The Markdown that the reader reads, and its runs of text in a character style. */
export interface StyledMarkdown {
  markdown: string;
  runs: readonly StyleRun[];
  /** The styles that write the marks of looks, whose runs give the code in them the look. */
  looks?: LookStyles | undefined;
  /**
   * Whether the text keeps its escapes and character references as the Markdown writes them, for a
   * compile that writes the text with no escapes of its own.
   */
  keepsEscapes?: boolean;
  /** Whether that text leaves out the escape of a star and an underscore, which the compile writes. */
  dropsEmphasisEscapes?: boolean;
  /** The places of text in styles that keep it as typed, whose escapes stay as `keepsEscapes` has them. */
  typed?: readonly BlockPlace[];
  /**
   * Whether inline code is text with its backticks: all of it, for a compile that writes none of its
   * own, or only code that the compile would write with other backticks or spaces.
   */
  codeAsText?: 'all' | 'unwritten';
  /**
   * Whether the text is in a table's cell. Markdown takes the backslash of a bar away there, and the
   * compile writes code as it stands, so the project holds a bar in code with its backslash.
   */
  inCell?: boolean;
  /** Whether each paragraph of a list item is a paragraph of its own, as styles give them their text. */
  partsItems?: boolean;
  /**
   * Whether a line break in HTML in a table's cell is text, for a compile that writes it as it stands.
   * Without it, the break parts two paragraphs of the cell.
   */
  keepsCellBreaks?: boolean;
}

/** Markdown with no runs in a character style. */
export const UNSTYLED: StyledMarkdown = { markdown: '', runs: [] };

/** Splits text into the characters that a reader sees, so that none splits inside one. */
const CHARACTERS = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A text's characters, as a reader sees them. */
const charactersOf = (text: string) =>
  Array.from(CHARACTERS.segment(text), ({ segment }) => segment);

/** What each line after the first starts with: spaces, and the marks of the quotes around it. */
const LINE_START = /^[ \t>]*/;

/** The spaces at the end of a line, which are no part of the text. */
const LINE_END = /[ \t\r]*$/;

/** The end of a line in a block, with the spaces around it and the marks that start the next line. */
const LINES_MEET = /[ \t\r]*\n[ \t>]*/g;

/** Text whose lines meet with nothing between them but their end. */
export const linesEvened = (text: string): string => text.replaceAll(LINES_MEET, '\n');

/**
 * Whether the compile writes a code span back as its Markdown, but for the soft wraps in it. It writes
 * one backtick on each side, and the whitespace at the end of the code after the second one.
 *
 * @param code - The code span.
 * @param markdown - The Markdown that it was read from.
 */
export const isWrittenBack = ({ value, position }: InlineCode, markdown: string): boolean =>
  value === value.trimEnd() &&
  linesEvened(markdown.slice(position!.start.offset, position!.end.offset)) ===
    linesEvened(`\`${value}\``);

/** Code, with the looks of a run whose style writes the marks of looks. Code has the style of code alone. */
export function codeInRun(
  { position }: InlineCode,
  { runs, looks = {} }: StyledMarkdown,
): Pick<Atom, StyledLook | 'code'> {
  const at = position!.start.offset!;
  const style = runs.find((run) => run.start <= at && at < run.end)?.style;
  const own = (looksOfStyle(style, looks) ?? []).map((look) => [look, true]);
  return { ...Object.fromEntries(own), code: true };
}

/** Text, code or HTML as atoms, as its Markdown writes it, each piece in the style of the run it is in. */
export function writtenText(
  node: Text | InlineCode | Html,
  { markdown, runs, typed = [], dropsEmphasisEscapes = false }: StyledMarkdown,
  around: Omit<Atom, 'value'>,
): Atom[] {
  const { start, end } = node.position!;
  const atoms: Atom[] = [];
  const isDropped = dropsEmphasisEscapes && node.type === 'text';
  const add = (written: string, at: number) => {
    const place = { start: at, end: at + written.length };
    const value = isDropped && !isInTyped(place, typed) ? unescapeEmphasis(written) : written;
    const style = runs.find((run) => run.start <= at && at < run.end)?.style;
    const last = atoms.at(-1);
    if (last && last.style === style) {
      last.value += value;
    } else if (value !== '') {
      atoms.push({ ...around, value, ...(style === undefined ? {} : { style }) });
    }
  };
  let at = start.offset!;
  const lines = markdown.slice(at, end.offset).split('\n');
  for (const [number, line] of lines.entries()) {
    if (number > 0) {
      add('\n', at - 1);
    }
    const from = at + (number === 0 ? 0 : LINE_START.exec(line)![0].length);
    const to = at + (number === lines.length - 1 ? line.length : LINE_END.exec(line)!.index);
    const edges = runs
      .flatMap((run) => [run.start, run.end])
      .filter((edge) => edge > from && edge < to);
    const places = [from, ...edges, to];
    for (const [piece, place] of places.slice(0, -1).entries()) {
      add(markdown.slice(place, places[piece + 1]), place);
    }
    at += line.length + 1;
  }
  return atoms;
}

/**
 * Where each character of a text node's text stands in its Markdown, where an escape alone makes
 * them differ. None where a character reference or anything else does.
 */
function placesIn(characters: string[], markdown: string, start: number): number[] | undefined {
  const places: number[] = [];
  let at = start;
  for (const character of characters) {
    if (markdown[at] === '\\' && markdown.startsWith(character, at + 1)) {
      at += 1;
    }
    if (!markdown.startsWith(character, at)) {
      return undefined;
    }
    places.push(at);
    at += character.length;
  }
  return places;
}

/**
 * A text node as atoms, each piece in the character style of the run it is in. Each character
 * takes its place in the Markdown. Where a character reference makes the node's text differ from
 * its Markdown, the whole node takes the style of the run it starts in. With `keepsEscapes`, and in
 * text as typed, the text is the node's Markdown itself.
 */
export function styledText(
  node: Text,
  styled: StyledMarkdown,
  around: Omit<Atom, 'value'>,
): Atom[] {
  const { markdown, runs, keepsEscapes, typed = [] } = styled;
  if (keepsEscapes || isAsTyped(node, typed)) {
    return writtenText(node, styled, around);
  }
  if (runs.length === 0) {
    return [{ ...around, value: node.value }];
  }
  const start = node.position!.start.offset!;
  const characters = charactersOf(node.value);
  const places = placesIn(characters, markdown, start);
  const inRun = (at: number) => runs.find((run) => run.start <= at && at < run.end)?.style;
  const atoms: Atom[] = [];
  for (const [at, character] of characters.entries()) {
    const style = inRun(places?.[at] ?? start);
    const last = atoms.at(-1);
    if (last && last.style === style) {
      last.value += character;
    } else {
      atoms.push({ ...around, value: character, ...(style === undefined ? {} : { style }) });
    }
  }
  return atoms;
}
