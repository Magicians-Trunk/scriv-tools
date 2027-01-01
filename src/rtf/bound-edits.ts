/** The edits of compiled text that its marks ask for, and what an edit does to a mark. */
import type { Cased, Mark, Trimmed, Typed } from './bound-marks.ts';
import type { Shaper } from './shaper.ts';
import { casedMarks } from './cased-text.ts';
import type { BoundText } from './bound-text.ts';
import { escapeMarks } from './markdown-escapes.ts';
import { marksOf } from './mark-index.ts';

/** A part of an edit's text that is a part of the old text. */
export interface Carried {
  /** Where the part starts in the edit's text. */
  at: number;
  /** Where it starts in the old text. */
  from: number;
  /** Its length. */
  length: number;
}

/** A part of what a replacer gives: text of its own, or text of the old text at `from`. */
export interface Part {
  /** The text. */
  text: string;
  /** Where the part is in the old text, when it is a part of it. */
  from?: number | undefined;
  /** Its text before the case of the text that it takes the place of, where it follows that case. */
  uncased?: string;
}

/** The text of the parts, and which parts of it are the old text's. */
export function partsPut(parts: readonly Part[]): Pick<Edit, 'text' | 'carried' | 'uncased'> {
  let text = '';
  const carried: Carried[] = [];
  for (const part of parts) {
    if (part.from !== undefined) {
      carried.push({ at: text.length, from: part.from, length: part.text.length });
    }
    text += part.text;
  }
  const uncased = parts.map((part) => part.uncased ?? part.text).join('');
  return { text, carried, ...(uncased === text ? {} : { uncased }) };
}

/** Text that takes the place of the old text from `start` to `end`. */
export interface Edit {
  /** The offset in the old text where the replaced text starts. */
  start: number;
  /** The offset in the old text just past the replaced text. `start` to insert. */
  end: number;
  /** The text that takes its place. */
  text: string;
  /** The text marks the place of a table of contents. */
  contents?: true;
  /** The marks of the text, by their places in it. */
  marks?: readonly Mark[];
  /** The text before the case that the layout of a title's prefix or suffix gives it. */
  uncased?: string;
  /** A replacement row writes the text, which can run back to what the row found. */
  replaces?: true;
  /** The settings that make the edit, which a compile with `keepsShapers` marks. */
  by?: Shaper;
  /** The text that it puts in typed text is typed text too. */
  staysTyped?: true;
  /** The parts of the text that are parts of the old text, which keep that text's typed marks. */
  carried?: readonly Carried[];
  /**
   * The text belongs to the section whose end it is put in at, as the list that fills a table of
   * contents belongs to the section that holds its place.
   */
  inSection?: true;
}

/** Whether an edit changes text of a range. */
const touches = (edit: Edit | undefined, { start, end }: { start: number; end: number }) =>
  edit !== undefined && edit.start < end && start < edit.end;

/** A text after its edits, and where each part of it lands. */
interface EditedText {
  text: string;
  /** Where the text of each edit lands. */
  placed: number[];
  /** The first edit that ends after an offset of the old text. */
  firstEndingAfter: (offset: number) => number;
  /** Where a character that no edit touches lands. */
  moved: (offset: number) => number;
}

/**
 * Makes the edits of a text.
 *
 * @param was - The text.
 * @param edits - The edits, in order.
 */
export function editedText(was: string, edits: readonly Edit[]): EditedText {
  let text = '';
  let last = 0;
  const placed: number[] = [];
  // How far the edits up to each one move the text after it.
  const shifts: number[] = [];
  for (const edit of edits) {
    text += was.slice(last, edit.start);
    placed.push(text.length);
    text += edit.text;
    shifts.push(text.length - edit.end);
    last = edit.end;
  }
  // The edits are in order, so their ends are too.
  const firstEndingAfter = (offset: number) => {
    let low = 0;
    let high = edits.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (edits[middle]!.end <= offset) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  };
  return {
    text: text + was.slice(last),
    placed,
    firstEndingAfter,
    moved: (offset) => offset + (shifts[firstEndingAfter(offset) - 1] ?? 0),
  };
}

/**
 * Whether edits take a mark away: any change to what a replacement row wrote, and text in the place of
 * more than the name of an image, which names no image.
 *
 * @param mark - The mark.
 * @param edits - The edits, in order.
 * @param firstEndingAfter - The first edit that ends after an offset.
 */
export function isLost(
  mark: Mark,
  edits: readonly Edit[],
  firstEndingAfter: (offset: number) => number,
): boolean {
  if (mark.kind === 'replaced') {
    return touches(edits[firstEndingAfter(mark.start)], mark);
  }
  const reachesOut = (edit: Edit) =>
    touches(edit, mark) && (edit.start < mark.start || edit.end > mark.end);
  return mark.kind === 'image' && edits.slice(firstEndingAfter(mark.start)).some(reachesOut);
}

/**
 * The marks that keep their place with no text: a paragraph or a section, the end of a plain link, of
 * an included text or of struck-through text, the place of a table of contents, the start of a line,
 * the places between paragraphs, and an empty line or a removed text that settings shaped.
 */
export const KEEPS_PLACE: ReadonlySet<Mark['kind']> = new Set([
  'source',
  'section',
  'link',
  'contents',
  'line-start',
  'paragraph-place',
  'include',
  'struck',
  'shaped',
]);

/**
 * A mark that keeps its place, where the edits land it. One inside the text that an edit replaces lands
 * after the edit's text, which takes the look of the first character that it replaces.
 *
 * @param mark - The mark, which holds a place alone.
 * @param edits - The edits, in order.
 * @param placed - Where the text of each edit lands.
 * @param first - The first edit that ends after the place.
 * @param moved - Where a character that no edit touches lands.
 */
export function landedAt(
  mark: Mark,
  edits: readonly Edit[],
  placed: readonly number[],
  first: number,
  moved: (offset: number) => number,
): Mark {
  const edit = edits[first];
  if (edit === undefined || edit.start >= mark.start) {
    return { ...mark, start: moved(mark.start), end: moved(mark.start) };
  }
  const at = placed[first]! + edit.text.length;
  const isInside = mark.kind === 'struck' && edit.text !== '';
  return { ...mark, start: at, end: at, ...(isInside ? { isInside } : {}) };
}

/** The edits that take the spaces off the sides of the range that a trimmed mark names. */
export function trimEdits(text: string, { start, end, trim }: Trimmed): Edit[] {
  const content = text.slice(start, end);
  const from = trim === 'end' ? start : end - content.trimStart().length;
  const to = trim === 'start' ? end : Math.max(from, start + content.trimEnd().length);
  return [
    { start, end: from, text: '' },
    { start: to, end, text: '' },
  ].filter((edit) => edit.start < edit.end);
}

/**
 * What the edits leave of a range of typed text. Text that an edit writes is not typed, unless the
 * edit carries it from the old text, or is a replacement that starts in the typed text.
 *
 * @param mark - The range, or a character in a case, which a replacement keeps only where it carries it.
 * @param edits - The edits, in order.
 * @param placed - Where the text of each edit lands.
 * @param first - The first edit that ends after the range's start.
 * @param moved - Where a character that no edit touches lands.
 * @returns The ranges of typed text after the edits.
 */
export function typedKept(
  mark: Typed | Cased,
  edits: readonly Edit[],
  placed: readonly number[],
  first: number,
  moved: (offset: number) => number,
): Typed[] {
  const kept: Typed[] = [];
  const escaped = mark.kind === 'typed' ? mark.escaped : 'all';
  const keep = (start: number, length: number) => {
    if (length > 0) {
      kept.push({ kind: 'typed', start, end: start + length, escaped });
    }
  };
  let cursor = mark.start;
  for (let index = first; index < edits.length && edits[index]!.start < mark.end; index += 1) {
    const edit = edits[index]!;
    keep(moved(cursor), edit.start - cursor);
    if (edit.staysTyped && mark.kind === 'typed') {
      keep(placed[index]!, edit.start < mark.start ? 0 : edit.text.length);
    } else {
      for (const { at, from, length } of edit.carried ?? []) {
        const start = Math.max(from, mark.start);
        keep(placed[index]! + at + start - from, Math.min(from + length, mark.end) - start);
      }
    }
    cursor = edit.end;
  }
  keep(moved(cursor), mark.end - cursor);
  return kept;
}

/** What the edits leave of a character in a case, as `kept` gives what they leave of typed text. */
export const casedKept = (mark: Cased, kept: (mark: Cased) => Typed[]): Cased[] =>
  kept(mark)
    // A part of a character has no text of its own before the case.
    .filter((left) => mark.was === '' || left.end - left.start === mark.end - mark.start)
    .map((left) => ({ kind: 'cased', start: left.start, end: left.end, was: mark.was }));

/** The text that an edit replaces, as the compile would write it: its typed text escaped. */
function writtenAt(bound: BoundText, { start, end }: Edit): string {
  const { text } = bound;
  const typed = marksOf(bound)
    .of('typed')
    .touching({ start, end })
    .toSorted((a, b) => a.start - b.start);
  let written = '';
  let last = start;
  for (const mark of typed) {
    const from = Math.max(mark.start, last);
    const to = Math.min(mark.end, end);
    written += text.slice(last, from) + escapeMarks(text.slice(from, to), mark.escaped);
    last = to;
  }
  return written + text.slice(last, end);
}

/**
 * The marks that edits add to a text: what each replacement found, each table of contents, and the
 * settings that make an edit.
 *
 * @param text - The text before the edits.
 * @param edits - The edits, in order.
 * @param placed - Where the text of each edit lands.
 * @returns The marks, by their places after the edits.
 */
export const marksAdded = (
  text: BoundText,
  edits: readonly Edit[],
  placed: readonly number[],
): Mark[] =>
  edits.flatMap((edit, index): Mark[] => {
    const start = placed[index]!;
    const range = { start, end: start + edit.text.length };
    const cased = edit.uncased === undefined ? [] : casedMarks(edit.text, edit.uncased, start);
    const own = (edit.marks ?? []).map((mark) => ({
      ...mark,
      start: start + mark.start,
      end: start + mark.end,
    }));
    const shaped: Mark[] = edit.by ? [{ kind: 'shaped', ...range, by: edit.by }] : [];
    if (edit.replaces && edit.text !== '') {
      return [{ kind: 'replaced', ...range, was: writtenAt(text, edit) }, ...cased, ...shaped];
    }
    return edit.contents ? [{ kind: 'contents', ...range }] : [...own, ...cased, ...shaped];
  });
