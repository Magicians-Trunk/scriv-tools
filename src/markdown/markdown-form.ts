/**
 * The Markdown form: a document's paragraphs as Markdown, and Markdown back as paragraphs. It
 * reads the document itself, so it shows what the document holds, not what a compile makes of it.
 * Markdown cannot say everything: what it does not show comes over from the paragraphs it came
 * from, so a change here leaves the rest as it was.
 */
import { alertLineOf, meantStyle } from './block-style.ts';
import { paragraphOf, unchanged } from './block-paragraph.ts';
import { cellAlignment, headingAlignments } from './cell-alignments.ts';
import type { StyleFits } from './style-fits.ts';
import { alignParagraphs } from '../compare/align.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { fillEmptySections, holdsSomething } from './empty-sections.ts';
import { cellsOf, standingRuns, standings, tablesNumbered } from './markdown-held.ts';
import type { Placed, Standing } from './markdown-held.ts';
import { HIDDEN_NOTE, hiddenIn, notePlaces, wordsOf } from './markdown-pieces.ts';
import type { IsHidden } from './markdown-pieces.ts';
import type { TakenParagraph } from './item-spaces.ts';
import type { Block, TextBlock } from './markdown-tree.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { withHiddenDepths } from './hidden-depths.ts';
import { withHiddenLevels } from './list-levels.ts';
import type { FileLevels } from './list-levels.ts';
import { joinedItem, listEndsMoved, unstyledMixes, withStart } from './list-blocks.ts';
import { pairByNotes } from '../edit/paragraph-notes.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import { same } from '../rtf/rich-text.ts';
import { endedByStyles } from './style-ends.ts';
import type { StyleEnds } from './style-ends.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';
import { fenceRefusal, joinedFences } from './fence-languages.ts';
import { keptBlock } from './paragraph-blocks.ts';
import { linesJoined } from './code-lines.ts';
import { edgedBlocks, isBlankCode, wordsAligned } from './edge-spaces.ts';
import { inPlace } from './paragraph-places.ts';
import { codeSides, shownPlaces } from './shown-places.ts';
import { seenOf } from './unshown-notes.ts';

/** A part of some Markdown: what it reads as, and whether the document takes it. */
export interface FormPart {
  /** Its blocks. A part that the document does not take has one for each line of its source. */
  blocks: TextBlock[];
  /** The document takes nothing of it, and keeps the paragraphs that it stands for. */
  held: boolean;
}

/** What stops a part of some Markdown, or the paragraph that the Markdown leaves out. */
type Stop = { error: EditError } & (
  | { part: number }
  | { paragraph: number; after: number | undefined }
);

/** How the form reads the spaces and the empty lines of a file that comes in over an item. */
export interface FileForm {
  /** Gives the paragraphs the empty lines of the file. */
  spaced?: GivesSpace | undefined;
  /** The size of each paragraph's text, which its space goes by. */
  sizes?: TextSizes | undefined;
  /** An editor can have changed the spaces at a line's end, so the paragraphs keep their own. */
  keepsLineEnds?: boolean;
  /** Which styles of the format end their text, where no compile reads the Markdown. */
  ends?: StyleEnds | undefined;
  /** The compile numbers each list from 1, so the Markdown shows no other number that a list starts at. */
  hidesStarts?: boolean;
  /** What the file shows of the levels of its lists, where a compile wrote it. */
  levels?: FileLevels | undefined;
}

/** What the form reads Markdown by. */
export interface Form {
  /** The paragraphs that the Markdown came from. */
  before: WrittenParagraph[];
  roles: StyleRoles;
  fits?: StyleFits | undefined;
  /** Whether the Markdown shows how the columns of a table line up. */
  showsAlignments?: true;
  /** Which notes of those paragraphs the Markdown showed only as a place. */
  isHidden: IsHidden;
  /** Which notes of those paragraphs the Markdown does not show at all. */
  isUnshown: IsHidden;
  /** The places of paragraphs that stay, whatever the Markdown leaves out. */
  keeps: ReadonlySet<number>;
  /** The file that the Markdown is, if it is one. */
  file?: FileForm | undefined;
  /** The size of each paragraph's text. That of text that names none by default. */
  sizes?: TextSizes | undefined;
  /**
   * The line feeds of the Markdown stay in the text, for a reader that takes its lines apart or that
   * writes nothing.
   */
  keepsWraps?: boolean;
}

/** Gives an item's paragraphs the empty lines of the file that came in over them. */
export type GivesSpace = (taken: readonly TakenParagraph[]) => WrittenParagraph[];

/** Markdown as paragraphs, with what stops parts of it. */
interface Formed {
  paragraphs: WrittenParagraph[];
  stops: Stop[];
  /** Where each part that the document does not take stands in the paragraphs. */
  stands: Map<number, Standing>;
}

/**
 * What stops each code fence that the paragraphs cannot keep: one that opens straight after a code
 * block of its language, which would join the two, or one whose opening line `fenceRefusal`
 * refuses.
 */
function fenceStops(texts: Placed[], roles: StyleRoles): Stop[] {
  return texts.flatMap(({ block, part }, at) => {
    const { shape, fence } = block;
    if (shape.kind !== 'code') {
      return [];
    }
    const { shape: prior, empties = [] } = texts[at - 1]?.block ?? {};
    // An empty paragraph between two blocks of code keeps them apart.
    const isParted = empties.some(({ parts }) => parts);
    const joins = fence && !isParted && prior !== undefined && same(prior, shape);
    const reason = joins
      ? joinedFences(shape)
      : fence && fenceRefusal(meantStyle(shape, roles)!, shape.language ?? wordsOf(block), roles);
    return reason ? [{ part, error: new EditError(reason) }] : [];
  });
}

/**
 * The place in `before` that each block came from. They line up by their words, as
 * `alignParagraphs` lines them up, and those left over by their notes, else by their place. Beside a
 * part that the document does not take, none pairs by its place: the paragraph there can be one
 * that the part stands for.
 */
function pairsOf(
  kept: readonly Placed[],
  shownAt: number[],
  { before, roles, isHidden, file }: Form,
) {
  const ofFile = file?.keepsLineEnds === true;
  const blocks = kept.map(({ block }) => block);
  const shown = shownAt.map((at) => before[at]!);
  const words = (paragraph: WrittenParagraph) => wordsAligned(keptBlock(paragraph, roles), ofFile);
  const pairs = new Map<number, number>();
  let a = 0;
  let b = 0;
  /** Pairs those left over before two that line up, unless a part between stays out. */
  const pairUp = (oldEnd: number, newEnd: number) => {
    const placesKept = (i: number, j: number) =>
      notePlaces(shown[a + i]!, blocks[b + j]!, isHidden);
    if (!kept.slice(b, newEnd).some(({ held }) => held)) {
      for (const [i, j] of pairByNotes(oldEnd - a, newEnd - b, placesKept)) {
        pairs.set(b + j, shownAt[a + i]!);
      }
    }
    a = oldEnd + 1;
    b = newEnd + 1;
  };
  const aligned = blocks.map((block) => wordsAligned(block, ofFile));
  for (const { was, now } of alignParagraphs(shown.map(words), aligned)) {
    if (was === undefined || now === undefined) {
      continue;
    }
    pairs.set(now, shownAt[was]!);
    if (!kept[now]!.held) {
      pairUp(was, now);
    }
  }
  pairUp(shown.length, blocks.length);
  fillEmptySections(pairs, blocks, before.length, shownAt);
  return pairs;
}

/**
 * A quote whose first line names an alert that a style of the project writes, as that alert, with the
 * line out of its text. A kind that no style writes stays text of the quote.
 */
function alertBlock(block: TextBlock, roles: StyleRoles): TextBlock {
  const [first, ...rest] = block.atoms;
  const alert = block.shape.kind === 'quote' && first && alertLineOf(first.value, roles);
  if (!alert) {
    return block;
  }
  const value = first.value.slice(alert.line.length);
  return {
    ...block,
    shape: { kind: 'quote', alert: roles.alerts![alert.style]! },
    atoms: value === '' ? rest : [{ ...first, value }, ...rest],
  };
}

/** Whether a block of this shape is a paragraph with nothing in it too: a table cell's, or a list item. */
const standsEmpty = ({ kind }: BlockShape) => kind === 'cell' || kind === 'list';

/** Whether a block is a paragraph of the project: one that holds something, or may stand empty. */
const stands = ({ shape, atoms, isEmptyLine }: TextBlock) =>
  isEmptyLine === true || standsEmpty(shape) || atoms.some(holdsSomething);

/** The blocks that are paragraphs, with whether each is an empty line at a fence's end. */
function keptBlocksOf(texts: Placed[], keepsBlank: boolean) {
  const sides = codeSides(
    texts.map(({ block: { shape, atoms } }) => ({
      code: shape.kind === 'code',
      empty: !standsEmpty(shape) && !atoms.some(holdsSomething),
    })),
  );
  return texts.flatMap((placed, at) => {
    const isIn = stands(placed.block) || sides[at]! > 0;
    const isBlank = !isIn && keepsBlank && placed.block.shape.kind === 'code';
    return isIn || isBlank ? [{ ...placed, end: sides[at] === 1, isBlank }] : [];
  });
}

/**
 * The blocks that the document takes, and the paragraph that each was. An editor can take the
 * spaces out of a code block that holds nothing else, so such a block of a file stays where it was
 * that paragraph.
 */
function pairedBlocks(texts: Placed[], shownAt: number[], form: Form) {
  const all = keptBlocksOf(texts, form.file?.keepsLineEnds === true);
  const pairs = pairsOf(all, shownAt, form);
  const kept = all.filter(({ isBlank }, at) => {
    const from = pairs.get(at);
    return !isBlank || (from !== undefined && isBlankCode(form.before[from]!, form.roles));
  });
  return { kept, pairs: kept.length === all.length ? pairs : pairsOf(kept, shownAt, form) };
}

/**
 * The notes that Markdown shows only as a place, and that the paragraphs no longer hold: each
 * stops the part that its paragraph became, or else its paragraph, which the Markdown leaves out.
 */
function hiddenStops(
  all: WrittenParagraph[],
  { before, isHidden, isUnshown }: Form,
  kept: readonly Placed[],
  pairs: Map<number, number>,
): Stop[] {
  const held = new Set(all.flatMap(({ text }) => text));
  const blockOf = new Map([...pairs].map(([block, at]) => [at, block]));
  return before.flatMap(({ text }, paragraph): Stop[] => {
    if (!text.some((piece) => (isHidden(piece) || isUnshown(piece)) && !held.has(piece))) {
      return [];
    }
    const error = new EditError(HIDDEN_NOTE);
    const block = blockOf.get(paragraph);
    if (block !== undefined) {
      return [{ part: kept[block]!.part, error }];
    }
    const earlier = [...pairs].filter(([, at]) => at < paragraph).map(([each]) => each);
    const last = Math.max(-1, ...earlier);
    return [{ paragraph, after: kept[last]?.part, error }];
  });
}

/** The blocks as their lists hold them: each at its depth, and with no list style where one can't hold the list. */
function placedInLists(
  blocks: TextBlock[],
  { before, fits, roles, file }: Form,
  pairs: ReadonlyMap<number, number>,
): TextBlock[] {
  const levels = file?.levels;
  const atLevels = (placed: TextBlock[]) =>
    levels ? withHiddenLevels(placed, before, roles, levels) : placed;
  if (fits === undefined) {
    // The compile shows how deep each block stands, and the Markdown of an item alone can't.
    const wasAt = (at: number) => {
      const was = before[pairs.get(at) ?? -1];
      const level = was?.list?.level;
      // The rule for a file places a point that the compile writes with no indent.
      const isFlat = level !== undefined && levels?.written(was?.style, level) !== level;
      return levels && isFlat ? undefined : was;
    };
    const placed = atLevels(withHiddenDepths(blocks, before, wasAt, roles));
    return file?.ends ? endedByStyles(placed, before, pairs, file.ends, roles) : placed;
  }
  return atLevels(fits.endsLists ? unstyledMixes(blocks, before, pairs) : blocks);
}

/**
 * A point of a compiled file at the level that the file shows, where it takes a style whose compile would
 * write its own level. So the compile gives the file.
 */
function asFileShows(
  paragraph: WrittenParagraph,
  { shape }: TextBlock,
  { fits, file }: Form,
): WrittenParagraph {
  const { style, list } = paragraph;
  const isOther =
    fits !== undefined &&
    list !== undefined &&
    shape.kind === 'list' &&
    file?.levels !== undefined &&
    file.levels.written(style, list.level) !== shape.level;
  return isOther ? { ...paragraph, list: { ...list, level: shape.level } } : paragraph;
}

/** Whether a block is a paragraph as it was, in the same place of its table. */
const staysAs = (
  block: TextBlock,
  was: WrittenParagraph,
  {
    cell,
    alignment,
  }: { cell: WrittenParagraph['cell'] | undefined } & Pick<WrittenParagraph, 'alignment'>,
  form: Form,
): boolean => unchanged(block, was, form) && same(was.cell, cell) && alignment === was.alignment;

/**
 * Markdown's parts as paragraphs, lined up with those that the Markdown came from, and what stops
 * any of them. A paragraph whose words changed is still the one it was, so it keeps the style
 * Markdown cannot show, whatever came or went beside it. A paragraph whose block says what it said
 * stays the same paragraph. Markdown shows no empty paragraph but an empty line inside code, so
 * each other stays where it was, and a block with nothing in it is none but such a line. A
 * paragraph that went, with no new one in its place, takes the empty paragraph before it, else the
 * one after it. New words under a heading fill the empty paragraphs of its section first. A note
 * Markdown shows only as a place must still have its place: the form never showed what it holds,
 * so no one saw it go. One that the Markdown does not show at all stays where it is. A part that the document does not take leaves the paragraphs that it stands
 * for as they were.
 */
export function formed(parts: readonly FormPart[], form: Form): Formed {
  const { before, roles, keeps, isUnshown } = form;
  const seen = before.map((paragraph) => seenOf(paragraph, isUnshown));
  const read = parts.flatMap(({ blocks, held }, part) =>
    blocks.map((block): Placed => ({ block: alertBlock(block, roles), part, held })),
  );
  const shownAt = shownPlaces(seen, roles).filter((at) => !keeps.has(at));
  const texts = linesJoined(read, seen, shownAt, roles);
  const stops = fenceStops(texts, roles);
  const { kept, pairs } = pairedBlocks(texts, shownAt, { ...form, before: seen });
  const headings = headingAlignments(before);
  const wasAt = (at: number) => before[pairs.get(at) ?? -1];
  const edged = edgedBlocks(kept, pairs, form);
  const blocks = placedInLists(edged, form, pairs);
  const cells = cellsOf(blocks);
  const runs = standingRuns(kept, pairs, shownAt);
  const standing = (part: number) => {
    const run = runs.get(part);
    return run ? before.slice(run.first, run.last + 1) : [];
  };
  /** A part's paragraph, or what stops the part. */
  const made = (at: number, was: WrittenParagraph | undefined): WrittenParagraph[] => {
    // An uncompile gives an item that was there its style by the settings, and not by its list.
    const joins = was && form.fits ? undefined : joinedItem(blocks, wasAt, at);
    try {
      const paragraph = asFileShows(paragraphOf(blocks[at]!, was, form, joins), edged[at]!, form);
      return [form.file?.hidesStarts ? withStart(paragraph, at, blocks, before, pairs) : paragraph];
    } catch (error) {
      if (!(error instanceof EditError)) {
        throw error;
      }
      stops.push({ part: kept[at]!.part, error });
      return [];
    }
  };
  // An empty line at a fence's end stays where a paragraph was one, and adds none.
  const taken = blocks.map((block, at): WrittenParagraph[] => {
    const was = wasAt(at);
    const cell = cells[at];
    const { part, held } = kept[at]!;
    if (held) {
      return kept[at - 1]?.part === part ? [] : standing(part);
    }
    if (!was && kept[at]!.end) {
      return [];
    }
    const side = cell ? cellAlignment(block, was, form, headings) : {};
    const spaced = block.linesAfter !== edged[at]!.linesAfter;
    if (was && !spaced && staysAs(block, was, { cell, ...side }, form)) {
      return [was];
    }
    return made(at, was).map((paragraph) => ({ ...paragraph, ...(cell ? { cell } : {}), ...side }));
  });
  const written = form.fits === undefined ? taken : listEndsMoved(blocks, taken, wasAt);
  const stood = [...runs.values()].flatMap(({ first, last }) =>
    Array.from({ length: last - first + 1 }, (_, step) => first + step),
  );
  const placing = new Map([...pairs].filter(([at]) => !kept[at]!.held));
  for (const [part, { first }] of runs) {
    placing.set(
      kept.findIndex((each) => each.part === part),
      first,
    );
  }
  const tables = cells.map((cell) => cell?.table);
  const all = inPlace(before, { written, tables }, placing, new Set(shownAt), {
    keeps,
    moved: new Set(stood),
  });
  stops.push(...hiddenStops(all, form, kept, pairs));
  const blockOf = new Map(written.flatMap((each, at) => each.map((one) => [one, at] as const)));
  const takenOf = (paragraph: WrittenParagraph): TakenParagraph => {
    const at = blockOf.get(paragraph);
    return at === undefined ? { paragraph } : { paragraph, block: blocks[at]!, was: wasAt(at) };
  };
  return {
    stops,
    stands: standings(all, kept, written),
    paragraphs: tablesNumbered(
      form.file?.spaced ? form.file.spaced(all.map(takenOf)) : all,
      new Set([...stood, ...keeps].map((at) => before[at]!)),
    ),
  };
}

/** Markdown's blocks as paragraphs, and what stops any of them, as `formed` gives them. */
function formedOf(
  read: Block[],
  before: WrittenParagraph[],
  roles: StyleRoles,
  fits?: StyleFits,
  isUnshown: IsHidden = () => false,
  file?: FileForm,
  keepsWraps = fits !== undefined,
): Formed {
  const blocks = read.flatMap((block) => (block.kind === 'text' ? [block] : []));
  const isNamed = hiddenIn(before, []);
  const isHidden: IsHidden = (piece) => isNamed(piece) && !isUnshown(piece);
  const form = {
    before,
    roles,
    fits,
    isHidden,
    isUnshown,
    keeps: new Set<number>(),
    file,
    sizes: file?.sizes,
    keepsWraps,
  };
  return formed([{ blocks, held: false }], form);
}

/**
 * Markdown's blocks as paragraphs to read and never to write, each as Markdown has it. So a block
 * that a project can't keep, such as a code fence with a title, stops none of them.
 */
export const readParagraphs = (read: Block[], roles: StyleRoles): WrittenParagraph[] =>
  formedOf(read, [], roles, undefined, undefined, undefined, true).paragraphs;

/**
 * Markdown's blocks as paragraphs, lined up with those that the Markdown came from, as `formed`
 * lines them up. A note that the Markdown does not show at all, by `isUnshown`, stays. `file`
 * says how to read the lines of a file, where the Markdown is one. A soft wrap joins its lines,
 * but in a compiled text that `fits` reads back, whose lines can be paragraphs.
 *
 * @throws {@link EditError} When the paragraphs cannot take one of the blocks, or the Markdown
 *   leaves out a note that it shows only as a place.
 */
export function markdownParagraphs(
  read: Block[],
  before: WrittenParagraph[],
  roles: StyleRoles,
  fits?: StyleFits,
  isUnshown?: IsHidden,
  file?: FileForm,
): WrittenParagraph[] {
  const { paragraphs, stops } = formedOf(read, before, roles, fits, isUnshown, file);
  if (stops[0]) {
    throw stops[0].error;
  }
  return paragraphs;
}
