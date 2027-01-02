/** The empty lines between the blocks of an item, where the compile writes more or fewer. */
import type { RootContent } from 'mdast';
import { isWrittenAfterQuote, linesBetween } from './block-space.ts';
import { joinInProject } from './joined-blocks.ts';
import { holdsList, listGaps } from './list-gaps.ts';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import { styleAtEnd, writtenAfter } from './written-ends.ts';

/** A block with what the compile takes it as. */
export interface GapBlock {
  node: RootContent;
  /** Its first construct. */
  first: ClassifiedConstruct;
  /** Its last construct. */
  last: ClassifiedConstruct;
  /** Whether it is a list whose marks are Markdown's own. */
  isList: boolean;
}

/** Whether a block is a table of the project, and no raw markup. */
export const isTable = ({ node, last }: GapBlock) =>
  node.type === 'table' && last.style.by !== 'raw';

/** Whether a list or a table starts or ends between two blocks. The compile sets the two apart. */
const isEdge = (one: GapBlock, next: GapBlock) =>
  one.isList !== next.isList || isTable(one) !== isTable(next);

/** Whether a block is a list with an empty line between two items, whose last one has one after it. */
export const isLoose = ({ node, isList }: Pick<GapBlock, 'node' | 'isList'>): boolean =>
  isList && node.type === 'list' && listGaps(node).includes(true);

/** Whether a block is a list with a list in it. */
const isNested = ({ node }: GapBlock) => node.type === 'list' && holdsList(node);

/** How many empty lines the compile writes after a block for its space, the file's where it holds them. */
export function linesOfSpace({ reading }: FileReading, one: GapBlock, inFile: number): number {
  const { writing } = reading;
  const { last } = one;
  if (isTable(one)) {
    return 0;
  }
  if (one.isList) {
    const byItems = Number(isLoose(one) && writing.spaces);
    if (byItems === 0 && writing.spaces && writing.endsLists && isNested(one)) {
      // Its items are in no style, and the space of the last one holds an empty line of the file.
      return Math.min(inFile, 1);
    }
    return Math.max(byItems, writing.breaksOfStyle(styleAtEnd(last)).run);
  }
  if (last.style.by === 'raw') {
    return writing.spaces || writing.keepsReturns ? inFile : 0;
  }
  const style = styleAtEnd(last);
  // A style that the Markdown alone means, such as that of code, takes no space from the file.
  const isMeant = style === undefined || (writing.spaces && last.style.by === 'markdown');
  const isSet = !isMeant && writing.spaces && writing.setsSpace(style);
  if (isMeant ? last.kind !== 'paragraph' : isSet || writing.spacesStyle(style)) {
    return writtenAfter(reading, last);
  }
  const byStyle = style === undefined ? 0 : writing.breaksOfStyle(style).run;
  return writing.spaces || writing.keepsReturns ? Math.max(inFile, byStyle) : byStyle;
}

/** Whether a block goes on in the run of a style with no space, whose empty paragraphs hold the lines. */
const isHeldInRun = ({ reading }: FileReading, { last }: GapBlock): boolean =>
  last.continues === true && reading.writing.tightStyles.has(styleAtEnd(last));

/** The style that the text of a block, and not its Markdown alone, gives it, if any. */
const styleByText = ({ style }: ClassifiedConstruct, own: string | undefined): string | undefined =>
  style.by === 'markdown' ? undefined : own;

/** The style of a construct, if any. */
const styleOf = ({ style }: ClassifiedConstruct) => ('style' in style ? style.style : undefined);

/** Whether an empty paragraph stands between two blocks, which the project would join. */
const isParted = ({ reading }: FileReading, one: GapBlock, next: GapBlock): boolean =>
  one.last.style.by !== 'raw' &&
  next.first.style.by !== 'raw' &&
  next.first.continues !== true &&
  joinInProject(
    { node: one.node, style: styleByText(one.last, styleAtEnd(one.last)) },
    { node: next.node, style: styleByText(next.first, styleOf(next.first)) },
    reading.writing,
  );

/** How many empty lines stand between two blocks that an empty paragraph parts. */
function linesParted({ reading }: FileReading, { last }: GapBlock, inFile: number): number {
  const { writing, roles } = reading;
  const own = styleAtEnd(last);
  // A style for code in a language that the format does not have is made from its style for code.
  const style = last.kind === 'code' && !writing.hasStyle(own!) ? roles.code : own;
  const isSet = style !== undefined && (writing.setsSpace(style) || writing.spacesStyle(style));
  const byStyle = isSet ? writtenAfter(reading, last) : writing.breaksOfStyle(style).run;
  return Math.max(writing.spaces ? inFile : 0, byStyle + 1);
}

/** Whether two lists take no style where one stands right under the other, as `withSpace` has it. */
const standsBeside = ({ reading: { writing } }: FileReading, one: GapBlock, next: GapBlock) =>
  writing.spaces &&
  writing.endsLists &&
  one.isList &&
  next.isList &&
  [one.last, next.first].every(({ style }) => style.by === 'markdown');

/**
 * How many empty lines the compile writes between two blocks of one item. A list and a table have
 * one between them and other text, and so do two blocks of rich text, but for two of raw markup. The
 * conversion of rich text writes none after a table that opens an item, but for one before a list, so
 * an empty paragraph stands there.
 *
 * @param opens - Whether the first block is the first one of its item.
 */
export function writtenBetween(
  read: FileReading,
  one: GapBlock,
  next: GapBlock,
  opens: boolean,
): number {
  const { scripts } = read.reading.writing;
  const lines = linesBetween(one.node, next.node);
  if (isParted(read, one, next) && !(read.reading.writing.keepsReturns && lines > 0)) {
    return linesParted(read, one, lines);
  }
  if (scripts && opens && isTable(one) && !next.isList) {
    return Math.max(read.reading.writing.spaces ? lines : 0, 1);
  }
  if (lines === 0 && standsBeside(read, one, next)) {
    return 0;
  }
  const areRaw = one.last.style.by === 'raw' && next.last.style.by === 'raw';
  const byRichText = scripts && !areRaw && !(one.isList && next.isList);
  // A quote that comes in raw after another starts past the line that can hold the first one's mark.
  const isPast =
    next.last.style.by === 'raw' &&
    one.node.type === 'blockquote' &&
    next.node.type === 'blockquote';
  const least = isEdge(one, next) || byRichText || isPast ? 1 : 0;
  const isQuote = one.node.type === 'blockquote' && one.last.style.by !== 'raw';
  const after = { type: next.node.type, isList: next.isList, isRaw: next.last.style.by === 'raw' };
  if (isQuote && isWrittenAfterQuote(after, read.reading.writing)) {
    return least;
  }
  // A paragraph's own space holds the lines of the file, or empty paragraphs after it do.
  const held = read.reading.writing.spaces || isHeldInRun(read, next) ? lines : 0;
  return isHeldInRun(read, next) ? held : Math.max(least, held, linesOfSpace(read, one, lines));
}
