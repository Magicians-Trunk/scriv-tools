/**
 * The changes to a compiled Markdown file, each with the part of the project it belongs to. The
 * compiled text and the changed file read as Markdown trees, whose blocks line up as paragraphs
 * do. The marks of the compile that wrote the text say whose each changed block was: an item's
 * title, an item's own text, or text that no item gives, such as the layout's. A block that more
 * than one part shares, such as a run-in title and the text after it, splits where the marks of
 * each part start.
 */
import type { RootContent } from 'mdast';
import type { AlignedLine } from '../compare/align.ts';
import { lostBreaks } from './lost-breaks.ts';
import type { LostBreak } from './lost-breaks.ts';
import type { StylesBack } from './styles-back.ts';
import type { HeadingPart } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { firstPast, marksOf } from '../rtf/mark-index.ts';
import { changedLines, isSameBlock } from './changed-lines.ts';
import type { ChangedLines } from './changed-lines.ts';
import { partsOrJoins } from './parted-blocks.ts';
import { changedPieces } from './changed-pieces.ts';
import { piecesOf } from './compiled-pieces.ts';
import { partAt } from './compiled-parts.ts';
import type { BlockPart } from './compiled-parts.ts';
import { fileBlocks } from './compiled-joins.ts';
import { stretchesBetween } from './paired-stretches.ts';
import { metadataChanges, movedMetadata } from './metadata-lines.ts';
import { noteChanges, withoutNotes } from './note-changes.ts';
import type { Blocks } from './compiled-pairing.ts';
import { withLists } from './list-changes.ts';
import { standsElsewhere } from './list-stands.ts';
import { isFilled, keysOf } from './separator-keys.ts';
import type { BlockPlace, CompiledChange, BlockChange } from './compiled-change.ts';
import { linedUp } from './compiled-line-up.ts';

export type { BlockPlace, CompiledPart, CompiledChange, BlockChange } from './compiled-change.ts';
export { ownerOf, ofItem } from './compiled-change.ts';

/** The text the compile writes before and after an item's title, in the block that holds it. */
export interface TitleText {
  /** From the block's start to the title. */
  before: string;
  /** From the title to the block's end, or to the item's text where the block goes on with it. */
  after: string;
  /** Whether the item's text goes on in the block after `after`, as it does after a run-in title. */
  runIn: boolean;
}

/**
 * How a heading that came is read for an item's title, past the text that the last compile wrote
 * around that title. A heading holds the title where it reads as either text.
 */
export interface TitleReading {
  /**
   * The first pass: a heading pairs only with one that holds its title as the last compile wrote
   * it. One that pairs with none goes, after the blocks that came in its run, so that those
   * blocks follow the item before the run.
   */
  first?: true;
  /**
   * What a compile of the project with the new documents that are sure writes around an item's
   * title, if it writes the title.
   */
  titleAt?: (item: string) => TitleText | undefined;
  /**
   * The items whose title each heading that came holds, as the first pass read the heading's
   * title at its place, by where the heading starts in the changed Markdown.
   */
  held?: ReadonlyMap<number, ReadonlySet<string>>;
}

/** Where a Markdown tree's block is in the text the tree was read from. */
export function blockPlace({ position }: RootContent): BlockPlace {
  return { start: position!.start.offset!, end: position!.end.offset! };
}

/**
 * The text a compile wrote around the title that `mark` marks, in the block of `blocks` that holds
 * it. The blocks are in reading order.
 */
export function titleText(
  marked: BoundText,
  blocks: readonly BlockPlace[],
  mark: HeadingPart,
): TitleText {
  const block = blocks[firstPast(blocks.length, (at) => blocks[at]!.end >= mark.end)]!;
  const [text] = marksOf(marked).of('source').startingIn({ start: mark.end, end: block.end });
  return {
    before: marked.text.slice(block.start, mark.start),
    after: marked.text.slice(mark.end, text?.start ?? block.end),
    runIn: text !== undefined,
  };
}

/**
 * What a block that came belongs to, from the old blocks beside it. After an item's title or text,
 * it is the item's text, after its synopsis or notes, that field, and among the layout's text, the
 * layout's. Between the layout's text and the item's, it is the item's. At the start, it is the text of the item whose text comes after it. Before a title, or
 * anything else, it has no place, since an item's text never comes before its title. Of a block
 * that parts share, the block before gives the part it ends with, and the block after the part it
 * starts with.
 */
function addedPart(
  compiled: BoundText,
  before: BlockPlace | undefined,
  after: BlockPlace | undefined,
): BlockPart {
  const next = after === undefined ? undefined : partAt(compiled, piecesOf(compiled, after)[0]!);
  if (before !== undefined) {
    const part = partAt(compiled, piecesOf(compiled, before).at(-1)!);
    if (part.kind === 'title') {
      return { kind: 'text', item: part.item };
    }
    const isAbove = part.kind === 'layout' && next?.kind === 'text' && next.item === part.item;
    return isAbove ? next : part;
  }
  return next?.kind === 'text' ? next : { kind: 'layout', from: 'before-sections' };
}

/** The blocks of both texts, by their nodes and places, as `blocksOf` reads them. */
interface Trees {
  wasNodes: RootContent[];
  nowNodes: RootContent[];
  wasBlocks: BlockPlace[];
  nowBlocks: BlockPlace[];
}

/**
 * The blocks of both texts, with the titles that the compile wrote in the blocks that were, and
 * whether a block that came holds one: as the last compile wrote it, as `reading` reads it at the
 * block's place, or as a heading that the first pass left out holds it.
 */
function blocksOf(
  compiled: BoundText,
  markdown: string,
  reading: TitleReading,
  { wasNodes, nowNodes, wasBlocks, nowBlocks }: Trees,
): Blocks {
  const { titles: titleMarks } = marksOf(compiled);
  const titles = wasBlocks.map((block) =>
    titleMarks
      .startingIn({ start: block.start, end: block.end + 1 })
      .find((each) => each.end <= block.end),
  );
  const titleOf = (old: number) => {
    const mark = titles[old]!;
    return compiled.text.slice(mark.start, mark.end);
  };
  const holdsTitle = (old: number, index: number) => {
    const mark = titles[old]!;
    const title = titleOf(old);
    const block = markdown.slice(nowBlocks[index]!.start, nowBlocks[index]!.end);
    const writes = (text: TitleText) => {
      const written = `${text.before}${title}${text.after}`;
      return text.runIn ? block.startsWith(written) : block === written;
    };
    const again = reading.titleAt?.(mark.heading);
    return (
      writes(titleText(compiled, wasBlocks, mark)) ||
      (again !== undefined && writes(again)) ||
      reading.held?.get(nowBlocks[index]!.start)?.has(mark.heading) === true
    );
  };
  return {
    was: wasNodes,
    now: nowNodes,
    titled: new Set(titles.flatMap((mark, at) => (mark === undefined ? [] : [at]))),
    titleOf,
    holdsTitle,
    unsure: { was: new Set<number>(), now: new Set<number>() },
    first: reading.first === true,
  };
}

/** The changes of a part of the compiled text that went, for each part of the project in it. */
const goneChanges = (compiled: BoundText, place: BlockPlace): BlockChange[] =>
  piecesOf(compiled, place).map(({ start, end }) => ({
    part: partAt(compiled, { start, end }),
    was: { start, end },
  }));

/** The changes of a block that is there in both texts, or of some lines of it. */
function linesChanges(
  compiled: BoundText,
  markdown: string,
  { was, now, at }: ChangedLines,
  node: RootContent,
): BlockChange[] {
  if (now === undefined) {
    return goneChanges(compiled, was!);
  }
  if (was === undefined) {
    const isFirst = at === blockPlace(node).start;
    const [before, after] = [
      { start: at - 1, end: at },
      { start: at, end: at + 1 },
    ];
    // What stands above the first line of a block can be the layout's, or part of a list or table.
    const part = isFirst
      ? addedPart(compiled, undefined, after)
      : addedPart(compiled, before, undefined);
    return [{ part, now, at }];
  }
  return stretchesBetween(compiled, was, markdown, now).flatMap((stretch) => {
    const said = markdown.slice(stretch.now.start, stretch.now.end);
    const held = compiled.text.slice(stretch.was.start, stretch.was.end);
    return held === said
      ? []
      : changedPieces(compiled, stretch.was, stretch.now, held, said, node.type);
  });
}

/** The text of each block of a changed copy of a compile, without its footnotes, and its key. */
function blockTexts(compiled: BoundText, markdown: string, styles: StylesBack) {
  const { now, filled } = withoutNotes(compiled, fileBlocks(compiled, markdown, styles));
  const blocks = now.map(blockPlace);
  const texts = blocks.map(({ start, end }) => markdown.slice(start, end));
  return { now: texts, key: keysOf(blocks, texts, filled.now), blocks };
}

/** A block that came, in the place that the blocks of the compile beside it give it. */
function cameChange(
  compiled: BoundText,
  block: BlockPlace,
  {
    before,
    next,
    notes,
  }: {
    before: BlockPlace | undefined;
    next: BlockPlace | undefined;
    notes: ReturnType<typeof withoutNotes>['notes'];
  },
): BlockChange {
  // The compile writes its footnotes last, so text after them has no place.
  const last = next === undefined && notes.held.some((note) => note.start < block.start);
  const part: BlockPart = last
    ? { kind: 'layout', from: 'after-footnotes' }
    : addedPart(compiled, before, next);
  return { part, now: block, at: before?.end ?? next?.start ?? compiled.text.length };
}

/** The changes of a block that says something else now, line by line where its lines are its own. */
function otherBlock(
  compiled: BoundText,
  markdown: string,
  { wasNodes, nowNodes, wasBlocks, nowBlocks }: Trees,
  lines: readonly AlignedLine[],
  at: number,
  styles: StylesBack,
): BlockChange[] {
  const [was, now] = [lines[at]!.was!, lines[at]!.now!];
  const node = wasNodes[was]!;
  const { start, end } = wasBlocks[was]!;
  const whole = [{ was: { start, end }, now: nowBlocks[now]!, at: start }];
  const block = { text: markdown, node: nowNodes[now]! };
  const old = { text: compiled.text, nodes: wasNodes };
  const isParted = partsOrJoins(old, { text: markdown, nodes: nowNodes }, lines, at);
  const runs = (isParted ? undefined : changedLines(compiled, node, block, styles)) ?? whole;
  return runs.flatMap((each) => linesChanges(compiled, markdown, each, node));
}

/** The change to a line break between two sections that the file has no more. */
const breakChange = ({ was, now }: LostBreak): CompiledChange => ({
  part: { kind: 'layout', from: 'separator' },
  was: { start: was.start, end: was.end },
  now: { start: now.start, end: now.end },
});

/** Whether the file joins a block with one of another section, which is a change to the break between them. */
const isJoined = (lost: readonly LostBreak[], { start, end }: BlockPlace): boolean =>
  lost.some(({ isJoin, was }) => isJoin && was.start < end && start < was.end);

/**
 * The changes from the last compile's output to a changed copy of it, block by block, each with
 * the part of the project it belongs to. Both texts read as Markdown, as item import reads it. A
 * block that a title and an item's text share, or the texts of two items, as a list at the end of
 * one item and the list that starts the next do, gives a change for each part that changed.
 *
 * @param compiled - The last compile's output, with the marks that the compile wrote.
 * @param markdown - The compiled Markdown file, as it is now.
 * @param reading - How a heading that came is read for an item's title, besides as the last
 *   compile wrote the title: the first pass, or the second, which reads it as a compile with the
 *   new documents writes it, so that a heading whose number a new section changed keeps its title.
 * @param styles - The format's styles that run back, as `stylesBackOf` gives them. Both texts read
 *   by their blocks as `compiledBlocks` gives them, so code in a form that Markdown does not read
 *   stays one block.
 * @param beside - Another changed copy. Where a change fits at more than one place, such as the move
 *   of one of two blocks past the other, it goes where the comparison with that copy has it.
 * @returns A change for each block that changed, went or came, in reading order. None when the
 *   file reads as the compile wrote it.
 */
export function compiledChanges(
  compiled: BoundText,
  markdown: string,
  reading: TitleReading,
  styles: StylesBack,
  beside?: string,
): CompiledChange[] {
  const all = fileBlocks(compiled, markdown, styles);
  const { was: wasNodes, now: nowNodes, notes, filled } = withoutNotes(compiled, all);
  const wasBlocks = wasNodes.map(blockPlace);
  const nowBlocks = nowNodes.map(blockPlace);
  const wasText = wasBlocks.map(({ start, end }) => compiled.text.slice(start, end));
  const nowText = nowBlocks.map(({ start, end }) => markdown.slice(start, end));
  const blocks = blocksOf(compiled, markdown, reading, {
    wasNodes,
    nowNodes,
    wasBlocks,
    nowBlocks,
  });
  const { unsure } = blocks;
  const key = {
    was: keysOf(wasBlocks, wasText, filled.was),
    now: keysOf(nowBlocks, nowText, filled.now),
  };
  const other =
    beside === undefined ? undefined : { text: beside, ...blockTexts(compiled, beside, styles) };
  const texts = { was: wasText, now: nowText, key, other };
  const { lines, starts, nextOld } = linedUp(compiled, markdown, blocks, texts, {
    was: wasBlocks,
    now: nowBlocks,
  });
  const lost = lostBreaks(compiled, markdown);
  const changes = [
    ...movedMetadata(compiled, markdown, lines, nowBlocks),
    ...metadataChanges(compiled, markdown),
    ...lost.map(breakChange),
  ];
  let before: BlockPlace | undefined;
  // The item whose text follows a heading whose pairing can't be told, while that text goes on.
  let doubtful: { item: string | undefined } | undefined;
  for (const [at, { was, now }] of lines.entries()) {
    const found: BlockChange[] = [];
    if (starts.has(at)) {
      before = undefined;
    }
    if (was !== undefined && isJoined(lost, wasBlocks[was]!)) {
      before = wasBlocks[was]!;
      continue;
    }
    if (was === undefined) {
      const after = nextOld[at];
      const next = after === undefined ? undefined : wasBlocks[after];
      found.push(cameChange(compiled, nowBlocks[now!]!, { before, next, notes }));
    } else {
      before = wasBlocks[was]!;
      if (now === undefined) {
        found.push(...goneChanges(compiled, before));
      } else if (
        standsElsewhere(wasNodes[was]!, nowNodes[now]!, styles?.marks) ||
        (!isFilled(key.was[was]!, key.now[now]!) &&
          !isSameBlock(compiled, wasNodes[was]!, wasText[was]!, nowText[now]!))
      ) {
        const trees = { wasNodes, nowNodes, wasBlocks, nowBlocks };
        found.push(...otherBlock(compiled, markdown, trees, lines, at, styles));
      }
    }
    const heading =
      (was !== undefined && wasNodes[was]!.type === 'heading') ||
      (now !== undefined && nowNodes[now]!.type === 'heading');
    const owned = was === undefined ? undefined : partAt(compiled, wasBlocks[was]!);
    if (
      heading ||
      (owned !== undefined && (owned.kind !== 'text' || owned.item !== doubtful?.item))
    ) {
      doubtful = undefined;
    }
    if ((was !== undefined && unsure.was.has(was)) || (now !== undefined && unsure.now.has(now))) {
      doubtful = { item: (owned ?? found[0]!.part).item };
    }
    changes.push(
      ...withLists(markdown, found, { wasNodes, nowNodes }, { was, now }, styles).map((change) =>
        doubtful ? { ...change, unsure: true as const } : change,
      ),
    );
  }
  return [...changes, ...noteChanges(compiled, markdown, notes, changes)];
}
