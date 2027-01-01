/**
 * The edits that turn a document's paragraphs into paragraphs as they now stand. Any form of a
 * document can hand back its paragraphs with no idea which is which. The library lines them up by
 * their text, and within one only the characters that differ change, so all else it holds stays.
 */
import { alignParagraphs } from '../compare/align.ts';
import { EditError } from './edit-pieces.ts';
import type { Inline, NewParagraph, ReadParagraph } from './edit-pieces.ts';
import type { DocumentEdit, ItemEdit } from './editable.ts';
import { listRestarts } from './list-restarts.ts';
import type { NewCellParagraph, TableShape } from './table-shape.ts';
import type { LookedParagraph, ParagraphLook } from './paragraph-look.ts';
import { SPACE_SIDES } from './paragraph-spacing.ts';
import type { ParagraphSpace, SpaceChange } from './paragraph-spacing.ts';
import { cellsOf, shownPiece, writtenPiece } from './paragraph-cells.ts';
import type { MarkStyles } from './paragraph-cells.ts';
import { keeps, movesFormattedNote, pairByNotes, pairNotes } from './paragraph-notes.ts';
import type { FormattedNote } from './paragraph-notes.ts';
import { alignmentsOf, gridOf, layoutsOf, tableChange, unitsOf } from './paragraph-tables.ts';
import type { CellParagraph, Unit } from './paragraph-tables.ts';
import { textEdits } from './paragraph-text-edits.ts';
import { same } from '../rtf/rich-text.ts';
import { plainText } from '../compare/text-compare.ts';

/**
 * A paragraph as a form of the document holds it: where it is in the document is its place. Its
 * `look` left out or as read changes nothing, and `null` resets it. It takes no other.
 */
export type WrittenParagraph = Omit<ReadParagraph, 'paragraph' | 'keepWithNext'> &
  SpaceChange & {
    /** Its direct look, as read. `null` gives its text its style's font and size, or the body's. */
    look?: ParagraphLook | null;
    /**
     * Keep with Next turned on, or with `false` off. Left out, as a form that cannot say it leaves
     * it, the paragraph keeps what it has.
     */
    keepWithNext?: boolean;
  };

/**
 * The space edit that gives a paragraph the space asked for, on each side that changes: a number
 * of points, or `null` for its style's. A side left out stays, as a form that cannot say it
 * leaves it. A new style brings its own space, so only what is asked on top of it changes. A
 * paragraph that goes to no style keeps the space it had, so `null` takes that off. One whose first
 * words come or last words go can get another space with them, so each side asked for changes.
 */
function spaceEdits(
  paragraph: number,
  before: ParagraphSpace,
  after: Pick<WrittenParagraph, 'style'> & SpaceChange,
  { restyles, refills }: { restyles: boolean; refills: boolean },
): DocumentEdit[] {
  const changes = (side: keyof ParagraphSpace, asked: number | null) => {
    if (refills) {
      return true;
    }
    if (restyles) {
      return asked !== null || after.style === undefined;
    }
    return asked === null ? before[side] !== undefined : asked !== before[side];
  };
  const change: SpaceChange = {};
  for (const side of SPACE_SIDES) {
    const asked = after[side];
    if (asked !== undefined && changes(side, asked)) {
      change[side] = asked;
    }
  }
  return Object.keys(change).length > 0 ? [{ kind: 'space', paragraph, ...change }] : [];
}

/** Stops on a look other than the paragraph's own or `null`, which no edit sets. */
function refuseLook(look: ParagraphLook | null | undefined, was?: ParagraphLook): void {
  if (look === undefined || look === null || same(look, was)) {
    return;
  }
  throw new EditError(
    "It sets a paragraph's \"look\", and an edit takes only null there. null puts its text in its style's font and size, or the body's.",
  );
}

/** Stops on an alignment of a paragraph outside a table, which no edit sets. */
function refuseAlignment(paragraphs: readonly WrittenParagraph[]): void {
  if (paragraphs.some(({ cell, alignment }) => alignment !== undefined && cell === undefined)) {
    throw new EditError(
      'It sets the "alignment" of a paragraph outside a table, and an edit takes one only in a table cell.',
    );
  }
}

/** The space a form asks of a paragraph, on each side it gives. */
function spaceOf(paragraph: SpaceChange): SpaceChange {
  const space: SpaceChange = {};
  for (const side of SPACE_SIDES) {
    if (paragraph[side] !== undefined) {
      space[side] = paragraph[side];
    }
  }
  return space;
}

function newParagraph(paragraph: WrittenParagraph, marks: MarkStyles): NewParagraph {
  const { style, level, text, list, look } = paragraph;
  refuseLook(look);
  const space = spaceOf(paragraph);
  return {
    ...(style === undefined ? {} : { style }),
    ...(level === undefined ? {} : { level }),
    text: text.map((piece) => writtenPiece(piece, marks)),
    ...(list ? { list } : {}),
    ...(Object.keys(space).length > 0 ? { space } : {}),
  };
}

/** A paragraph's words and notes, by which the library lines paragraphs up. */
const wordsOf = ({ text }: WrittenParagraph) =>
  JSON.stringify(text.map(({ text: words, note }) => [words, note]).flat());

/** Whether a paragraph's text is what a form shows of it, so that none of it changed. */
const shownAs = (before: Inline[], after: Inline[], marks: MarkStyles) =>
  before.length === after.length &&
  before.every((piece, at) => same(shownPiece(piece, marks), after[at]));

/** How a paragraph's text reads in the style, list and level another has. */
export type Restyled = (before: ReadParagraph, after: WrittenParagraph) => Inline[];

/** The HTML header level a style gives a paragraph that names none, if it gives one. */
export type StyleLevel = (style: string | undefined) => number | undefined;

/** What the library knows of a document beyond its paragraphs, when it lines them up. */
export interface ParagraphEditOptions {
  /** Which notes hold more than plain words, which no edit moves to another paragraph. */
  formatted?: FormattedNote;
  /** How a paragraph's text reads in a new style. */
  restyled?: Restyled;
  /** The HTML header level each style gives. */
  styleLevel?: StyleLevel;
}

/**
 * The level a form asks of a paragraph. One it leaves out is the level its style gives, so a
 * paragraph already at that level keeps it.
 */
function levelAsked(
  before: LookedParagraph,
  after: WrittenParagraph,
  styleLevel?: StyleLevel,
): number | undefined {
  if (after.level !== undefined) {
    return after.level;
  }
  return before.level === styleLevel?.(after.style) ? before.level : undefined;
}

/**
 * The edits that make one paragraph into another: a new style first, as Scrivener applies one,
 * then its look reset, then the text's, from what `restyled` says the text reads in it.
 */
function changed(
  before: LookedParagraph,
  after: WrittenParagraph,
  marks: MarkStyles,
  restyled?: Restyled,
  styleLevel?: StyleLevel,
): DocumentEdit[] {
  const { paragraph } = before;
  refuseLook(after.look, before.look);
  const restyles = !same(
    [before.style, before.list, before.level],
    [after.style, after.list, levelAsked(before, after, styleLevel)],
  );
  const text = restyles && restyled ? restyled(before, after) : before.text;
  const edits = shownAs(text, after.text, marks)
    ? []
    : textEdits(paragraph, text, after.text, marks);
  const reset: DocumentEdit[] =
    after.look === null && before.look ? [{ kind: 'font', paragraph }] : [];
  // A new style brings its own Keep with Next, as its sample has it, and a form that says one
  // turns it after. Otherwise it turns alone.
  const keep = after.keepWithNext;
  const turned = keep !== undefined && (restyles || keep !== (before.keepWithNext === true));
  const kept: DocumentEdit[] = turned ? [{ kind: 'keep', paragraph, keep }] : [];
  const refills = (before.text.length === 0) !== (after.text.length === 0);
  // The space goes last, so the one that the form asks for wins over one that the words get.
  const spaced = spaceEdits(paragraph, before, after, { restyles, refills });
  if (!restyles) {
    return [...reset, ...kept, ...edits, ...spaced];
  }
  const style = after.style === undefined ? {} : { style: after.style };
  const heading = after.level === undefined ? {} : { level: after.level };
  const restyle: DocumentEdit = { kind: 'style', paragraph, ...style, ...heading };
  return [{ ...restyle, list: after.list ?? null }, ...reset, ...kept, ...edits, ...spaced];
}

/** A new paragraph of a table's cell: its text, and the style, header level and list it asks. */
function newCellParagraph(
  { style, level, list, text }: WrittenParagraph,
  marks: MarkStyles,
): NewCellParagraph {
  return {
    ...(style === undefined ? {} : { style }),
    ...(level === undefined ? {} : { level }),
    ...(list ? { list } : {}),
    text: text.map((piece) => writtenPiece(piece, marks)),
  };
}

/** A table's shape as an edit takes it. */
const tableShape = (rows: CellParagraph[][][], marks: MarkStyles): TableShape =>
  rows.map((row) =>
    row.map((cell) =>
      cell.map((paragraph) =>
        typeof paragraph === 'number' ? paragraph : newCellParagraph(paragraph, marks),
      ),
    ),
  );

/** The edits that make one table into another: each cell that stayed, then the table's shape. */
function tableEdits(
  before: LookedParagraph[],
  after: WrittenParagraph[],
  marks: MarkStyles,
  restyled?: Restyled,
  styleLevel?: StyleLevel,
): DocumentEdit[] {
  const { kept, rows, reshaped, layouts, alignments } = tableChange(before, after);
  const edits = kept.flatMap(([was, now]) => changed(was, now, marks, restyled, styleLevel));
  if (!reshaped) {
    return edits;
  }
  const first = before[0]!.paragraph;
  const count = before.length;
  const shape = tableShape(rows, marks);
  const table: DocumentEdit = {
    kind: 'table',
    first,
    count,
    rows: shape,
    ...(layouts && { layouts }),
    ...(alignments && { alignments }),
  };
  return [...edits, table];
}

/**
 * What a unit reads, by which the library lines units up, and what must match for two to read the
 * same.
 */
const unitText = ({ paragraphs }: Unit<WrittenParagraph>) =>
  paragraphs.map(({ text }) => plainText(text)).join('\n');
const unitKey = ({ table, paragraphs }: Unit<WrittenParagraph>) =>
  `${table ? 'table' : ''}${paragraphs.map(wordsOf).join('')}`;

/**
 * Adds a unit to come at a place in the source: a table as a whole, and a paragraph after the
 * paragraphs that come there already.
 */
function addUnit(
  added: DocumentEdit[],
  at: number,
  { table, paragraphs }: Unit<WrittenParagraph>,
  marks: MarkStyles,
): void {
  const last = added.at(-1);
  if (table) {
    const grid = gridOf(paragraphs);
    const layouts = layoutsOf(grid);
    const rows = tableShape(grid, marks);
    const alignments = alignmentsOf(grid);
    const looks = { ...(layouts && { layouts }), ...(alignments && { alignments }) };
    added.push({ kind: 'table', first: at, count: 0, rows, ...looks });
  } else if (last?.kind === 'insert' && last.at === at) {
    last.paragraphs.push(newParagraph(paragraphs[0]!, marks));
  } else {
    added.push({ kind: 'insert', at, paragraphs: [newParagraph(paragraphs[0]!, marks)] });
  }
}

/**
 * The units that line up between the source and `now`. One unit beside one pairs by its place
 * whether or not the two line up, so it needs no alignment.
 */
function alignedUnits(was: Unit<WrittenParagraph>[], now: Unit<WrittenParagraph>[]) {
  if (was.length === 1 && now.length === 1) {
    return [];
  }
  return alignParagraphs(was.map(unitText), now.map(unitText), {
    was: was.map(unitKey),
    now: now.map(unitKey),
  });
}

/**
 * The edits that turn a document's paragraphs into `after`: none if they hold the same. `marks`
 * says which styles the library writes bold and italic in, for `after` to give them as looks. The
 * library lines up a table whole, as it does one paragraph, and the table changes shape as a
 * whole. It pairs by their place those that `alignParagraphs` leaves unpaired, as the text that a person types
 * over a paragraph keeps all else it holds. Only what remains of those comes and goes. A
 * paragraph paired with a table goes, and the table comes where it was, and so the other way. A
 * note moved across another in its paragraph stops. So does one `formatted` moved to another
 * paragraph, or any such note when none says which are: neither goes out as less than it was.
 * A paragraph of `after` with no level asks the level that `styleLevel` gives its style.
 */
export function paragraphEdits(
  item: string,
  before: LookedParagraph[],
  after: WrittenParagraph[],
  marks: MarkStyles = {},
  { formatted, restyled, styleLevel }: ParagraphEditOptions = {},
): ItemEdit[] {
  refuseAlignment(after);
  const edits: DocumentEdit[] = [];
  const added: DocumentEdit[] = [];
  const was = unitsOf(before);
  const now = unitsOf(after);
  const restarts = listRestarts(before, after);
  const placeOf = (at: number) => was[at]?.paragraphs[0]!.paragraph ?? before.length;
  const add = (at: number, unit: Unit<WrittenParagraph>) => addUnit(added, at, unit, marks);
  const remove = (from: number, to: number) => {
    const count = was.slice(from, to).reduce((sum, { paragraphs }) => sum + paragraphs.length, 0);
    edits.push({ kind: 'remove', first: placeOf(from), count });
  };
  let a = 0;
  let b = 0;
  const notesKept = (i: number, j: number) => {
    const [old, next] = [was[a + i]!, now[b + j]!];
    if (old.table || next.table) {
      return 0;
    }
    const cells = [old, next].map(({ paragraphs }) => cellsOf(paragraphs[0]!.text, marks));
    return pairNotes(cells[0]!, cells[1]!, keeps).length;
  };
  const pair = (oldEnd: number, newEnd: number) => {
    let gone = a;
    let came = b;
    for (const [i, j] of pairByNotes(oldEnd - a, newEnd - b, notesKept)) {
      const [at, to] = [a + i, b + j];
      if (gone < at) {
        remove(gone, at);
      }
      for (; came < to; came += 1) {
        add(placeOf(at), now[came]!);
      }
      const old = was[at]!;
      const next = now[to]!;
      if (old.table && next.table) {
        edits.push(...tableEdits(old.paragraphs, next.paragraphs, marks, restyled, styleLevel));
      } else if (!old.table && !next.table) {
        const [from, asked] = [old.paragraphs[0]!, next.paragraphs[0]!];
        const made = restarts(from, asked)
          ? { ...asked, list: { ...asked.list!, start: 1 } }
          : asked;
        edits.push(...changed(from, made, marks, restyled, styleLevel));
      } else {
        remove(at, at + 1);
        add(placeOf(at), next);
      }
      gone = at + 1;
      came = to + 1;
    }
    if (gone < oldEnd) {
      remove(gone, oldEnd);
    }
    for (; came < newEnd; came += 1) {
      add(placeOf(oldEnd), now[came]!);
    }
    a = oldEnd;
    b = newEnd;
  };
  for (const aligned of alignedUnits(was, now)) {
    if (aligned.was === undefined || aligned.now === undefined) {
      continue;
    }
    pair(aligned.was, aligned.now);
    pair(aligned.was + 1, aligned.now + 1);
  }
  pair(was.length, now.length);
  // The library makes what comes at one place last first, so that each goes in before the one
  // after it.
  const all = [...edits, ...added.toReversed()];
  if (movesFormattedNote(all, before, formatted)) {
    throw new EditError('The change moves a footnote or annotation to another paragraph.');
  }
  return all.map((edit) => ({ item, edit }));
}
