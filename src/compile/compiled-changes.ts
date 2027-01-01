/**
 * The changes to a compiled Markdown file, each with the part of the project it belongs to. The
 * compiled text and the changed file read as Markdown trees, whose blocks line up as paragraphs
 * do. The marks of the compile that wrote the text say whose each changed block was: an item's
 * title, an item's own text, or text that no item gives, such as the layout's. A block that more
 * than one part shares, such as a run-in title and the text after it, splits where the marks of
 * each part start.
 */
import type { RootContent } from 'mdast';
import { alignParagraphs } from '../compare/align.ts';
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
import { oldFrom, pairedByKind } from './compiled-pairing.ts';
import { fileBlocks, stretchesBetween } from './compiled-joins.ts';
import { metadataChanges, movedMetadata } from './metadata-lines.ts';
import { noteChanges, withoutNotes } from './note-changes.ts';
import type { Blocks } from './compiled-pairing.ts';
import { withLists } from './list-changes.ts';
import { standsElsewhere } from './list-stands.ts';
import type { ChangeStands } from './list-stands.ts';
import { isFilled, keysOf } from './separator-keys.ts';

/** Where a block is in a text, by character offset. */
export interface BlockPlace {
  /** Where it starts. */
  start: number;
  /** Just past where it ends. */
  end: number;
}

/** The part of the project that a change to the compiled text belongs to. */
export type CompiledPart =
  | {
      /** An item's title, which its layout wrote in its heading. */
      kind: 'title';
      /** The item's binder ID. */
      item: string;
      /**
       * Whether the title comes back as it is. A layout that writes the title in capitals, or in
       * small letters, keeps none of its own letters' case, so the title comes back only in part.
       */
      exact: boolean;
    }
  | {
      /** An item's own text, or its synopsis or notes, which its layout wrote. */
      kind: 'text' | 'synopsis' | 'notes';
      /** The item's binder ID. */
      item: string;
    }
  | {
      /** A footnote of an item's text, whose definition the compile writes after everything else. */
      kind: 'footnote';
      /** The binder ID of the item whose text holds the footnote. */
      item: string;
      /** The footnote's marker in the compiled text, such as `[^cf1]`. */
      marker: string;
    }
  | {
      /** A row of the project's metadata, on the Metadata tab of the compile panel. */
      kind: 'metadata';
      /** The row's place in the metadata, from 0. A line that came goes beside it. */
      row: number;
      /** The key that the line starts with, as the file holds it, or as the compile wrote it. */
      key: string;
    }
  | {
      /**
       * Text that no item's title, text, footnotes, synopsis or notes gives, and no row of the
       * project's metadata: the layout's own text before and after the title and the section, the
       * heading's hashes, the subtitles, and the text that the format writes.
       */
      kind: 'layout';
      /** The binder ID of the item whose section holds the text, when one does. */
      item?: string;
      /** The text is a subtitle that the format writes above a part of the section. */
      subtitle?: true;
      /**
       * What gives the text, where no layout does: a separator, the Document suffix, or the
       * format's part of the metadata block. `footnote`: a footnote of text that is no item's own,
       * such as another document's that the item includes. `after-footnotes`: text that came after
       * a footnote's definition, where the compile writes none. `before-sections`: text that came
       * above the first section. `metadata-lost`: the metadata block, which the file no longer
       * holds in a form that can be told. `metadata-moved`: the metadata block, which the file holds
       * below its sections. `metadata-gap`: the empty line below the metadata block.
       */
      from?:
        | 'separator'
        | 'document-suffix'
        | 'metadata'
        | 'metadata-lost'
        | 'metadata-moved'
        | 'metadata-gap'
        | 'footnote'
        | 'after-footnotes'
        | 'before-sections';
    };

/** A block of the compiled text that changed, went or came, and what it belongs to. */
export interface CompiledChange {
  /** What the change belongs to. */
  part: CompiledPart;
  /** Where the block was in the compiled text. None for a block that came. */
  was?: BlockPlace;
  /** Where the block is in the changed Markdown. None for a block that went. */
  now?: BlockPlace;
  /**
   * Where a block that came goes in the compiled text: just past the block before it, else where
   * the block after it starts, else at the end. None for a block that was there.
   */
  at?: number;
  /**
   * Set on the changes of the headings whose pairing can't be told, as more than one pairing
   * compiles to the same text: a heading whose title more than one heading that came holds, as its
   * title reads at their places; a heading that came that holds the titles of more than one; a
   * heading that went that more than one heading that came could be, renamed; and a heading that
   * stays where a heading with its title went beside it. It is set too on the changes after each
   * of those headings, up to the next heading or the end of the text of the item it is in, since
   * which item that text is can't be told either.
   */
  unsure?: true;
  /** How the block stands in a list, where a list holds it. */
  stands?: ChangeStands;
  /**
   * The text of the block now, for a list and what one holds, with the marks and the columns that the
   * compile writes. None where the file has the same.
   */
  own?: string;
}

/** A change to a block after the metadata block. */
export type BlockChange = CompiledChange & { part: BlockPart };

/** The item whose title, text, footnote, synopsis or notes a part is, if it is an item's. */
export const ownerOf = (part: CompiledPart): string | undefined =>
  part.kind === 'layout' || part.kind === 'metadata' ? undefined : part.item;

/** Whether a change belongs to an item's title, text, footnotes, synopsis or notes. */
export const ofItem = ({ part }: CompiledChange, id: string) => ownerOf(part) === id;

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
 * layout's. At the start, it is the text of the item whose text comes after it. Before a title, or
 * anything else, it has no place, since an item's text never comes before its title. Of a block
 * that parts share, the block before gives the part it ends with, and the block after the part it
 * starts with.
 */
function addedPart(
  compiled: BoundText,
  before: BlockPlace | undefined,
  after: BlockPlace | undefined,
): BlockPart {
  if (before !== undefined) {
    const part = partAt(compiled, piecesOf(compiled, before).at(-1)!);
    return part.kind === 'title' ? { kind: 'text', item: part.item } : part;
  }
  const next = after === undefined ? undefined : partAt(compiled, piecesOf(compiled, after)[0]!);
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
      : changedPieces(compiled, stretch.was, stretch.now, held, said, node.type === 'table');
  });
}

/** The text of each block of a changed copy of a compile, without its footnotes, and its key. */
function blockTexts(compiled: BoundText, markdown: string, styles: StylesBack) {
  const { now, filled } = withoutNotes(compiled, fileBlocks(compiled, markdown, styles));
  const blocks = now.map(blockPlace);
  const texts = blocks.map(({ start, end }) => markdown.slice(start, end));
  return { now: texts, key: keysOf(blocks, texts, filled.now) };
}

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
  const other = beside === undefined ? undefined : blockTexts(compiled, beside, styles);
  const key = {
    was: keysOf(wasBlocks, wasText, filled.was),
    now: keysOf(nowBlocks, nowText, filled.now),
  };
  const lines = pairedByKind(alignParagraphs(wasText, nowText, key, other), blocks);
  const changes = [
    ...movedMetadata(compiled, markdown, lines, nowBlocks),
    ...metadataChanges(compiled, markdown),
  ];
  const nextOld = oldFrom(lines);
  let before: BlockPlace | undefined;
  // The item whose text follows a heading whose pairing can't be told, while that text goes on.
  let doubtful: { item: string | undefined } | undefined;
  for (const [at, { was, now }] of lines.entries()) {
    const found: BlockChange[] = [];
    if (was === undefined) {
      const after = nextOld[at];
      const next = after === undefined ? undefined : wasBlocks[after];
      const place = before?.end ?? next?.start ?? compiled.text.length;
      const block = nowBlocks[now!]!;
      // The compile writes its footnotes last, so text after them has no place.
      const last = next === undefined && notes.held.some((note) => note.start < block.start);
      const part: BlockPart = last
        ? { kind: 'layout', from: 'after-footnotes' }
        : addedPart(compiled, before, next);
      found.push({ part, now: block, at: place });
    } else {
      before = wasBlocks[was]!;
      if (now === undefined) {
        found.push(...goneChanges(compiled, before));
      } else if (
        standsElsewhere(wasNodes[was]!, nowNodes[now]!, styles?.marks) ||
        (!isFilled(key.was[was]!, key.now[now]!) &&
          !isSameBlock(compiled, wasNodes[was]!, wasText[was]!, nowText[now]!))
      ) {
        const whole = [{ was: before, now: nowBlocks[now]!, at: before.start }];
        const block = { text: markdown, node: nowNodes[now]! };
        const old = { text: compiled.text, nodes: wasNodes };
        const isParted = partsOrJoins(old, { text: markdown, nodes: nowNodes }, lines, at);
        const runs =
          (isParted ? undefined : changedLines(compiled, wasNodes[was]!, block, styles)) ?? whole;
        found.push(
          ...runs.flatMap((each) => linesChanges(compiled, markdown, each, wasNodes[was]!)),
        );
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
