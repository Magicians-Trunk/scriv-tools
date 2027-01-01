/**
 * The empty lines of a file whose text comes in over that of an item. The item keeps its own space
 * and its own empty paragraphs wherever the compile writes the file's lines by them. Elsewhere it
 * takes the space that a new item takes from the file.
 */
import { plainText } from '../compare/text-compare.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ParagraphSpace } from '../edit/paragraph-spacing.ts';
import type { CompileWriting, SpaceLines } from './compile-writing.ts';
import { itemSpace, linesSpace } from './list-blocks.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import type { TextBlock } from './markdown-tree.ts';
import { same } from '../rtf/rich-text.ts';

/** A paragraph of an item, once a file came in over it. */
export interface TakenParagraph {
  /** The paragraph that the item takes, as the file has it. */
  paragraph: WrittenParagraph;
  /** The block of the file that it is. None for an empty paragraph that the item had. */
  block?: TextBlock | undefined;
  /** The paragraph of the item that the block came from, if any. */
  was?: WrittenParagraph | undefined;
}

/** What the space of an item's paragraphs goes by. */
export interface SpaceReading {
  writing: CompileWriting;
  /** The space of new plain text in the item, in points. */
  plain: Required<ParagraphSpace>;
  /** The size of each paragraph's text, which its space goes by. */
  sizes: TextSizes;
  /** Whether the item's text ends in a line break, which no edit of its paragraphs takes out. */
  endsInBreak: boolean;
}

/** An item's paragraphs with the empty lines of its file. */
export interface SpacedParagraphs {
  paragraphs: WrittenParagraph[];
  /** Each place where the compile writes more empty lines than the file has, in words. */
  left: string[];
}

/** A block of the file as a paragraph, with the empty paragraphs that the item had after it. */
interface Stretch extends TakenParagraph {
  block: TextBlock;
  empties: WrittenParagraph[];
}

/** Blocks without those that are empty lines, which the block before them holds as `empties`. */
export function emptiesHeld(blocks: readonly TextBlock[]): TextBlock[] {
  const held: TextBlock[] = [];
  for (const block of blocks) {
    const last = held.at(-1);
    if (block.isEmptyLine && last) {
      held[held.length - 1] = { ...last, empties: [...(last.empties ?? []), block] };
    } else {
      held.push(block);
    }
  }
  return held;
}

/** The size of a paragraph's text: that of the paragraph it was, or its style's. */
const sizeOf = ({ paragraph, was }: TakenParagraph, { sizes }: SpaceReading): number =>
  sizes(paragraph.style, {
    text: paragraph.text,
    ...(was?.look && was.style === paragraph.style ? { look: was.look } : {}),
  });

/** The space of a paragraph, in points: its own, or that of the paragraph it was, or its style's. */
function spaceOf({ paragraph, block, was }: TakenParagraph, { writing, plain }: SpaceReading) {
  const { style, list } = paragraph;
  const kept = was?.style === style ? was : undefined;
  const isPlain = block !== undefined && was === undefined && style === undefined && !list;
  const given = isPlain ? plain : writing.styleSpace(style);
  const side = (name: keyof ParagraphSpace) => paragraph[name] ?? kept?.[name] ?? given[name];
  return { spaceBefore: side('spaceBefore'), spaceAfter: side('spaceAfter') };
}

/** The empty lines that the compile writes for the space on each side of a paragraph. */
const linesOf = (taken: TakenParagraph, reading: SpaceReading): SpaceLines =>
  taken.paragraph.cell === undefined
    ? reading.writing.spaceLines(
        taken.paragraph.style,
        spaceOf(taken, reading),
        sizeOf(taken, reading),
      )
    : { before: 0, after: 0 };

/** Whether the compile sets two blocks apart where no space does. */
function areApart(one: Stretch, next: Stretch, { writing }: SpaceReading): boolean {
  const isEdge = (kind: 'list' | 'cell') =>
    (one.block.shape.kind === kind) !== (next.block.shape.kind === kind);
  return isEdge('list') || isEdge('cell') || (writing.scripts && one.block.shape.kind !== 'list');
}

/** The empty lines after a block that no change to its paragraph takes out. */
const linesSet = (next: Stretch | undefined, reading: SpaceReading): number =>
  next ? linesOf(next, reading).before : Number(reading.endsInBreak);

/** The empty lines between a block and the next that their space and the empty paragraphs write. */
function linesNow(one: Stretch, next: Stretch | undefined, reading: SpaceReading): number {
  const empty = one.empties.map((paragraph) => linesOf({ paragraph }, reading));
  return (
    linesOf(one, reading).after +
    empty.reduce((sum, { before, after }) => sum + before + 1 + after, 0) +
    linesSet(next, reading)
  );
}

/** How many empty lines the space after a block and the empty paragraphs there have to write. */
function linesWanted({ block }: Stretch, { writing }: SpaceReading): number | undefined {
  const { linesAfter, empties, inFile } = block;
  if (linesAfter !== undefined || empties !== undefined) {
    return (linesAfter ?? 0) + (empties?.length ?? 0);
  }
  const holdsAll = writing.keepsReturns ? inFile?.lines !== undefined : inFile?.isRaw;
  return holdsAll ? 0 : undefined;
}

/** Whether empty paragraphs hold the lines after a quote, whose own space would write its mark on them. */
const isUnmarked = ({ block }: Stretch): boolean =>
  block.shape.kind === 'quote' && block.empties !== undefined;

/** Whether the compile writes the file's empty lines after a block by what the item has there. */
function writesFile(
  one: Stretch,
  next: Stretch | undefined,
  wanted: number | undefined,
  reading: SpaceReading,
): boolean {
  if (isUnmarked(one) && linesOf(one, reading).after > 0) {
    return false;
  }
  const now = linesNow(one, next, reading);
  const { inFile, shape } = one.block;
  // The space after a quote writes the quote's mark on the empty line.
  const isCounted = reading.writing.keepsReturns || inFile?.isRaw || shape.kind === 'quote';
  if (now === wanted || inFile?.lines === undefined || isCounted) {
    return now === wanted;
  }
  const { style } = one.paragraph;
  const written = now + (style === undefined ? 0 : reading.writing.breaksOfStyle(style).run);
  const isApart = written === 0 && next !== undefined && areApart(one, next, reading);
  return inFile.lines === (isApart ? 1 : written);
}

/**
 * Gives a list item the empty lines that its file has before the next item: by its space, in no style
 * where the format sets its style's, or else by the empty paragraphs that the item of the project has
 * there.
 */
function spaceItem(one: Stretch, next: Stretch, reading: SpaceReading): void {
  const lines = Number(one.block.loose === true);
  if (linesNow(one, next, reading) === lines) {
    return;
  }
  if (!reading.writing.spaces) {
    one.empties = one.empties.slice(0, lines);
    return;
  }
  const { style, ...rest } = one.paragraph;
  const isSet = style !== undefined && reading.writing.setsSpace(style);
  one.paragraph = {
    ...(isSet ? rest : one.paragraph),
    ...itemSpace(one.block, sizeOf(one, reading)),
  };
  one.empties = [];
  dropBefore(next, reading);
}

/** Takes the space before a paragraph off, where that space writes an empty line. */
function dropBefore(next: Stretch | undefined, reading: SpaceReading): void {
  if (next && linesOf(next, reading).before > 0) {
    next.paragraph = { ...next.paragraph, spaceBefore: 0 };
  }
}

/** An empty paragraph for an empty line of the file, in the style of the run that holds it, if any. */
const emptyParagraph = (line: TextBlock | undefined): WrittenParagraph =>
  line?.style === undefined ? { text: [] } : { style: line.style, text: [] };

/** An empty paragraph of an item with no space of its own that the compile writes. */
function withoutSpace(paragraph: WrittenParagraph, reading: SpaceReading): WrittenParagraph {
  const { before, after } = linesOf({ paragraph }, reading);
  return before + after > 0 ? { ...paragraph, spaceBefore: 0, spaceAfter: 0 } : paragraph;
}

/** Whether an empty paragraph has to part a block from the next one, which the project would join. */
const isParted = ({ block: { empties = [] } }: Stretch): boolean =>
  empties.some(({ parts }) => parts);

/**
 * Gives the gap after a block the empty lines of the file: by the empty paragraphs that the item
 * had there, then by those that the file gives, and else by the space after the paragraph.
 *
 * @returns Whether the compile then writes no more empty lines there than the file has.
 */
function fillGap(
  one: Stretch,
  next: Stretch | undefined,
  wanted: number | undefined,
  reading: SpaceReading,
): boolean {
  dropBefore(next, reading);
  const { writing } = reading;
  const { style } = one.paragraph;
  const byStyle = style !== undefined && writing.setsSpace(style);
  if (isUnmarked(one) && !byStyle) {
    one.paragraph = { ...one.paragraph, spaceAfter: 0 };
  }
  const isSet = !writing.spaces || one.block.raw || byStyle || isUnmarked(one);
  const byFormat = (isSet ? linesOf(one, reading).after : 0) + linesSet(next, reading);
  const inFile = writing.spaces ? 0 : one.block.inFile!.lines!;
  const given = one.block.empties ?? [];
  const least = Number(isParted(one));
  const room = (wanted ?? inFile) - byFormat;
  const kept = one.empties.slice(0, Math.max(room, least));
  const missing = Math.max((wanted === undefined ? least : Math.max(room, least)) - kept.length, 0);
  one.empties = [
    ...kept.map((paragraph) => withoutSpace(paragraph, reading)),
    ...Array.from({ length: isSet ? missing : 0 }, (_, at) => emptyParagraph(given[at])),
  ];
  if (!isSet && wanted !== undefined) {
    // The empty paragraph that parts two blocks takes the place of a line of space.
    const lines = isParted(one) && kept.length === 0 ? missing - 1 : missing;
    if (isParted(one) && kept.length === 0) {
      one.empties = [{ ...emptyParagraph(undefined), spaceBefore: 0, spaceAfter: 0 }];
    }
    one.paragraph = {
      ...one.paragraph,
      spaceAfter: linesSpace(lines, sizeOf(one, reading)).spaceAfter!,
    };
  }
  return room >= 0;
}

/**
 * A paragraph with the space that it is to have. The edits can make it from another paragraph of
 * the item than the one it was, whose space it would keep. New plain text takes the space of the
 * plain text around it where that comes to the file's lines, and a new list item none of it.
 */
function withOwnSpace(one: TakenParagraph, reading: SpaceReading): WrittenParagraph {
  const { paragraph, block, was } = one;
  const { writing, plain, sizes } = reading;
  const { style, list, cell } = paragraph;
  if (cell !== undefined || !writing.spaces) {
    return paragraph;
  }
  const space = spaceOf(one, reading);
  if (block !== undefined && was === undefined && style === undefined && !list) {
    const isAsPlain = same(
      linesOf(one, reading),
      writing.spaceLines(undefined, plain, sizes(undefined)),
    );
    return { ...paragraph, ...(isAsPlain ? plain : space) };
  }
  const given = writing.styleSpace(style);
  const side = (name: keyof ParagraphSpace) => (space[name] === given[name] ? null : space[name]);
  return { ...paragraph, spaceBefore: side('spaceBefore'), spaceAfter: side('spaceAfter') };
}

/** Why the compile writes more empty lines after a block than the file has. */
function tooMany(one: Stretch, next: Stretch | undefined, reading: SpaceReading): string {
  const { line } = one.block.inFile!;
  if (next === undefined) {
    return `The compile writes a line break after line ${line} that the file does not have, since the text of the item ends in one.`;
  }
  const { style } = linesOf(next, reading).before > 0 ? next.paragraph : one.paragraph;
  return `The compile writes more empty lines after line ${line} than the file has, since the format sets the space of the style "${style}".`;
}

/**
 * A paragraph in no style where it kept one whose text the compile writes around it, and the file
 * has none of that text. So is raw markup that changed, and that the file has as plain text.
 */
function inFileStyle(taken: TakenParagraph, { writing }: SpaceReading): WrittenParagraph {
  const { paragraph, block, was } = taken;
  const { style, ...rest } = paragraph;
  if (style === undefined || was === undefined || style !== was.style) {
    return paragraph;
  }
  const isPlain = block?.shape.kind === 'paragraph' || (block?.shape.kind === 'list' && !was.list);
  const isChanged = !block?.raw && plainText(paragraph.text) !== plainText(was.text);
  const isWritten = writing.marks(style) || (writing.keepsAsTyped(style) && isChanged);
  return isPlain && isWritten && block.style === undefined && !block.alike?.includes(style)
    ? rest
    : paragraph;
}

/** The paragraphs that the file gives, each with the empty paragraphs that the item has after it. */
function stretchesOf(taken: readonly TakenParagraph[], reading: SpaceReading) {
  const lead: WrittenParagraph[] = [];
  const stretches: Stretch[] = [];
  for (const each of taken) {
    const { paragraph, block, was } = each;
    if (block !== undefined) {
      stretches.push({ paragraph: inFileStyle(each, reading), block, was, empties: [] });
    } else {
      (stretches.at(-1)?.empties ?? lead).push(paragraph);
    }
  }
  return { lead, stretches };
}

/** What the ingest says of the empty lines inside the list that a block ends, where one is lost. */
function gapsLeft(stretches: readonly Stretch[], at: number): string[] {
  const { gaps } = stretches[at]!.block.inFile ?? {};
  const inside = stretches.slice(0, at);
  const from = inside.findLastIndex(({ block }) => block.inFile !== undefined) + 1;
  const kept = inside.slice(from).filter(({ block, empties }) => block.loose && empties.length > 0);
  return gaps === undefined || kept.length === gaps.count ? [] : [gaps.said];
}

/** Whether a gap holds nothing of the item, so that it has the file's lines already. */
const isAsNew = (one: Stretch, next: Stretch | undefined, reading: SpaceReading): boolean =>
  one.was === undefined &&
  next?.was === undefined &&
  one.empties.length === 0 &&
  one.block.empties === undefined &&
  (next !== undefined || !reading.endsInBreak);

/**
 * An item's paragraphs with the empty lines of the file that came in over them. Where the compile
 * cuts the whitespace that ends an item, the item keeps what it has there.
 */
export function withFileSpaces(
  taken: readonly TakenParagraph[],
  reading: SpaceReading,
): SpacedParagraphs {
  const { writing } = reading;
  const { lead, stretches } = stretchesOf(taken, reading);
  const left: string[] = [];
  for (const [at, one] of stretches.entries()) {
    const next = stretches[at + 1];
    const { inFile, shape } = one.block;
    left.push(...gapsLeft(stretches, at));
    if (isAsNew(one, next, reading) || (next === undefined && writing.trims)) {
      continue;
    }
    if (next && inFile === undefined && shape.kind === 'list') {
      spaceItem(one, next, reading);
      continue;
    }
    if (next && inFile === undefined) {
      // An empty paragraph parts the lines of one block of Markdown.
      one.empties = [];
    }
    const wanted = linesWanted(one, reading);
    if (wanted === undefined && inFile?.lines === undefined) {
      continue;
    }
    const isJoined = isParted(one) && one.empties.length === 0;
    const isAsFile = !isJoined && writesFile(one, next, wanted, reading);
    if (!isAsFile && !fillGap(one, next, wanted, reading)) {
      left.push(tooMany(one, next, reading));
    }
  }
  const paragraphs = stretches.flatMap((one) => [
    withOwnSpace(one, reading),
    ...one.empties.map((paragraph) => withOwnSpace({ paragraph }, reading)),
  ]);
  return { paragraphs: [...lead.slice(0, stretches[0]?.block.linesFirst), ...paragraphs], left };
}
