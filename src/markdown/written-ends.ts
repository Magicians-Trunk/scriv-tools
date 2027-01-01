/** The line breaks that the compile writes after a block that takes no space from its file. */
import type { RootContent } from 'mdast';
import { isEmptyLine } from '../compile/layout-lines.ts';
import { hasSpaceAfter } from './block-space.ts';
import { endBreaks } from './compile-writing.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import { spanOf } from './typed-places.ts';

/** What to say of a file that ends in more line breaks than the compile writes. */
export const LOST_LINE = 'The file ends in a line break that the compile does not write.';

/** What the review says of a file that ends in no line break, where the compile writes one. */
export const MORE_LINE = 'The compile ends the file in a line break that the file does not have.';

/** The style that the text of a block ends in, if any. */
export function styleAtEnd({ style, more }: ClassifiedConstruct): string | undefined {
  const last = more?.at(-1);
  if (last) {
    return last.style;
  }
  return 'style' in style ? style.style : undefined;
}

/**
 * Whether the compile writes the mark of a quote on the line after a block that takes no space. A quote
 * whose style ends in a line break has none there.
 */
export const endsInMark = ({ reading }: FileReading, last: ClassifiedConstruct): boolean =>
  styleAtEnd(last) === reading.roles.quote &&
  reading.writing.breaksOfStyle(reading.roles.quote).run === 0 &&
  writtenAfter(reading, last) > 0;

/**
 * How many line breaks the compile writes after a block, from the space of its style and the text
 * that ends the style. Plain text has the space of the project's
 * plain text. A table and a footnote have none.
 */
export function writtenAfter(
  { writing, roles, plainLines }: FileReading['reading'],
  last: ClassifiedConstruct,
): number {
  if (last.kind === 'table' || last.kind === 'footnoteDefinition') {
    return 0;
  }
  const own = styleAtEnd(last);
  if (own === undefined) {
    return writing.spaces ? plainLines : 0;
  }
  // A style for code in a language that the format does not have is made from its style for code.
  const style = last.kind === 'code' && !writing.hasStyle(own) ? roles.code : own;
  // The ingest gives the last paragraph of a quote no space, where the format leaves it to the text.
  if (style === roles.quote && last.style.by !== 'markdown' && !writing.setsSpace(style)) {
    return writing.breaksOfStyle(style).run;
  }
  return writing.breaksOfStyle(style).run + (writing.spaces ? writing.linesAfterEither(style) : 0);
}

/**
 * Whether the project holds the line breaks that end a file. The space after the last paragraph
 * holds them, where the format turns that space into empty lines. Raw markup holds them as text, and
 * an empty paragraph can hold them, which a compile can take off the end of a document. A list and a
 * table at the end of an item take no empty paragraph, since text that comes after them later would
 * then have an empty line too many.
 */
function holdsEnd(
  { reading: { writing } }: FileReading,
  node: RootContent,
  { style, kind }: ClassifiedConstruct,
): boolean {
  const { spaces, keepsReturns, trims, spacesStyle, setsSpace } = writing;
  if (!spaces || style.by === 'raw') {
    return (spaces || keepsReturns) && !trims;
  }
  const isGiven = style.by === 'rules' || style.by === 'format';
  const isSet = isGiven && (node.type === 'list' ? spacesStyle : setsSpace)(style.style);
  return (
    hasSpaceAfter(node, style, writing) &&
    node.type !== 'blockquote' &&
    node.type !== 'code' &&
    (isGiven ? !isSet : kind === 'paragraph')
  );
}

/**
 * Whether a project holds the line breaks at the end of an item, where a single return goes between two
 * items. An empty paragraph holds each one that the last block does not write. The compile writes no
 * line break for one empty paragraph after a table, and none after the footnotes of a file. Where it
 * sets a table apart, it writes at least one.
 */
export function isHeldByLines(
  { reading }: FileReading,
  last: ClassifiedConstruct,
  breaks: number,
): boolean {
  const { writing } = reading;
  if (!writing.returnsAfterSpace || last.kind === 'footnoteDefinition') {
    return false;
  }
  if (last.kind === 'table') {
    return writing.markdown.tablesApart ? breaks > 0 : breaks !== 1;
  }
  const style = styleAtEnd(last);
  // The space of plain text, and of a style with none in the format, is the paragraph's own.
  const isOwn = last.kind === 'paragraph' && (style === undefined || !writing.setsSpace(style));
  const least = isOwn ? writing.breaksOfStyle(style).run : writtenAfter(reading, last);
  return breaks >= least;
}

/** The line breaks at the end of a file. */
interface FileEnd {
  /** How many stand after its last block, those of lines of spaces too. */
  all: number;
  /** How many end it, after any spaces. */
  last: number;
}

/** The line breaks that end a file after its last block. */
function endAfter({ body }: FileReading, node: RootContent): FileEnd {
  const after = body.slice(spanOf(node).end);
  return { all: after.split('\n').length - 1, last: endBreaks(after) };
}

/**
 * What to say of the end of a file, given how many line breaks the compile writes there. A line of
 * spaces that the compile leaves out has words of its own, and takes no line break off the end.
 */
function endWords({ all, last }: FileEnd, written: number): string[] {
  if (written > all) {
    return [MORE_LINE];
  }
  return written < last ? [LOST_LINE] : [];
}

/** What to say of the end of a file whose last block is a title that the layout writes. */
export const titleEnd = (read: FileReading, title: RootContent): string[] =>
  endWords(endAfter(read, title), Number(read.reading.writing.spaces));

/**
 * How many line breaks end the text that a layout writes after an item, given how many the file has
 * there: as many as the suffix of a layout ends in, and no more than the file has where one does.
 */
export function breaksOfSuffix({ reading: { model } }: FileReading, inFile: number): number {
  const held = [...model.format.layouts.values()].map(
    ({ suffixLines: lines }) =>
      lines.length - 1 - lines.findLastIndex((line) => !isEmptyLine(line)),
  );
  return Math.min(inFile, Math.max(...held));
}

/** What to say of the end of a file whose last text is what a layout writes after an item. */
export function suffixEnd(read: FileReading): string[] {
  // The last block can be code that no fence closes, which goes on to the end of the file.
  const after = /\s*$/.exec(read.body)![0];
  const inFile = { all: after.split('\n').length - 1, last: endBreaks(after) };
  const least = Number(read.reading.writing.spaces);
  return endWords(inFile, Math.max(least, breaksOfSuffix(read, inFile.all)));
}

/** What to say of the end of a file that holds front matter alone, which comes in as raw markup. */
export function frontEnd({ spaces, trims }: CompileWriting, text: string): string[] {
  const breaks = endBreaks(text);
  return trims ? endWords({ all: breaks, last: breaks }, Number(spaces)) : [];
}

/**
 * What to say of the line breaks that end a file, where the compile writes another number of them.
 *
 * @param read - The file.
 * @param node - Its last top-level block.
 * @param last - The last construct of that block, with none inside a line.
 */
export function lostEnd(read: FileReading, node: RootContent, last: ClassifiedConstruct): string[] {
  if (holdsEnd(read, node, last)) {
    return [];
  }
  const inFile = endAfter(read, node);
  const { writing } = read.reading;
  // Where the project cannot hold the end of a file, the compile ends the file in a line break.
  const written = Math.max(writtenAfter(read.reading, last), Number(writing.spaces));
  const isHeld = inFile.all > written && isHeldByLines(read, last, inFile.all);
  return isHeld ? [] : endWords(inFile, written);
}
