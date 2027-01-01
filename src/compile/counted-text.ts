/**
 * The text that the word and character counts take in. Scrivener 3.5.2 counts the rich text that it
 * makes before the Markdown: a list line has its bullet between two tabs, a cell ends in a line break,
 * a picture is one character, a footnote stands at its mark, and a comment starts a line of its own.
 */
import { ofKind } from '../rtf/bound-marks.ts';
import type { Field, ImageName, Mark, Range, Remark } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CountSettings } from './counts.ts';

/** What the rich text of a list line has before its words. */
const BULLET = '\t•\t';

/** How the Markdown of a list line with a bullet starts. */
const BULLET_LINE = /^\s*\* /;

/** The character that stands for a picture in rich text. */
const PICTURE = '\u{FFFC}';

/** A line break of the rich text. */
const LINE_BREAK = '\n';

/** Whether a synopsis or notes that a layout writes count. */
export const fieldCounts = (
  { field }: Field,
  { allText, notes, synopses }: CountSettings,
): boolean => allText || (field === 'notes' ? notes : synopses);

const isIn = (inner: Range, outer: Range): boolean =>
  outer.start <= inner.start && inner.end <= outer.end;

/** The places of a text that say whether what is in them counts. */
interface Around {
  fields: readonly Field[];
  remarks: readonly Remark[];
  metadata: readonly Range[];
}

/** Whether what a document holds at a place counts, by the part of the section that it is in. */
function takesPlace(
  at: Range,
  { fields, remarks, metadata }: Around,
  settings: CountSettings,
): boolean {
  const { allText, mainText, annotations } = settings;
  const isRemark = remarks.some((remark) => isIn(at, remark));
  if ((!annotations && isRemark) || (!allText && metadata.some((each) => isIn(at, each)))) {
    return false;
  }
  const inside = fields.find((field) => isIn(at, field));
  return inside === undefined ? allText || mainText : fieldCounts(inside, settings);
}

/** Whether a mark is on text that counts. Markdown's own marks have no mark here. */
function takesIn(mark: Mark, around: Around, settings: CountSettings): boolean {
  if (mark.kind === 'heading' || mark.kind === 'deferred' || mark.kind === 'item-metadata') {
    return settings.allText;
  }
  if (mark.kind === 'field') {
    // The notes hold marks of their own, as the main text does.
    return mark.field === 'synopsis' && fieldCounts(mark, settings);
  }
  const holdsWords =
    mark.kind === 'own' ||
    mark.kind === 'binding' ||
    (mark.kind === 'remark' && mark.words !== undefined && mark.words !== 'break');
  return holdsWords && takesPlace(mark, around, settings);
}

/** Whether an image's mark is the first of its picture, whose Markdown can name it twice. */
const isFirstOf = (image: ImageName, at: number, images: readonly ImageName[]): boolean =>
  image.as === 'label' || images[at - 1]?.image !== image.image;

/** What the rich text has at a place where the Markdown has something else. */
function insertsOf(
  { text, marks }: BoundText,
  around: Around,
  settings: CountSettings,
  noteText: ((marker: string) => string) | undefined,
): Map<number, string> {
  const inserts = new Map<number, string>();
  const insert = (at: Range, value: string) => {
    if (takesPlace(at, around, settings)) {
      inserts.set(at.start, `${inserts.get(at.start) ?? ''}${value}`);
    }
  };
  for (const line of marks.filter(ofKind('list'))) {
    if (BULLET_LINE.test(text.slice(line.start, line.end))) {
      insert(line, BULLET);
    }
  }
  for (const image of marks.filter(ofKind('image')).filter(isFirstOf)) {
    insert(image, PICTURE);
  }
  if (noteText) {
    for (const note of marks.filter(ofKind('note'))) {
      insert(note, noteText(text.slice(note.start, note.end)));
    }
  }
  for (const remark of around.remarks) {
    if (remark.words === 'comment' || remark.words === 'break') {
      insert(remark, LINE_BREAK);
    }
  }
  return inserts;
}

/** The Markdown between two paragraphs or cells that follow each other. */
interface Between extends Range {
  /** Both of them count, so the rich text has a line break there. */
  counts: boolean;
}

/** The paragraphs of a text in order, without those inside another, as the caption of a picture is. */
function sourcesOf({ marks }: BoundText): Range[] {
  const sources = marks
    .filter(ofKind('source'))
    .toSorted((a, b) => a.start - b.start || b.end - a.end);
  let end = 0;
  return sources.filter((source) => {
    const isApart = source.start >= end;
    end = Math.max(end, source.end);
    return isApart;
  });
}

/** Whether a text has a paragraph inside another, as the caption of a picture is. */
export const holdsCaption = (bound: BoundText): boolean =>
  sourcesOf(bound).length < bound.marks.filter(ofKind('source')).length;

/** What is between the paragraphs of a text, by where it starts. */
function betweenParagraphs(
  bound: BoundText,
  around: Around,
  settings: CountSettings,
): Map<number, Between> {
  const sources = sourcesOf(bound);
  return new Map(
    sources.slice(1).map((next, index) => {
      const before = sources[index]!;
      const counts = [before, next].every((each) => takesPlace(each, around, settings));
      return [before.end, { start: before.end, end: next.start, counts }] as const;
    }),
  );
}

/**
 * The text of a section or a footnote that counts, as the rich text has it.
 *
 * @param bound - The compiled text.
 * @param settings - What counts.
 * @param noteText - Gives the words of the footnote that a marker stands for, or nothing where they do
 *   not count. A footnote holds no marker.
 */
export function countedText(
  bound: BoundText,
  settings: CountSettings,
  noteText?: (marker: string) => string,
): string {
  const { text, marks } = bound;
  const around: Around = {
    fields: marks.filter(ofKind('field')),
    remarks: marks.filter(ofKind('remark')),
    metadata: marks.filter(ofKind('item-metadata')),
  };
  const kept = new Uint8Array(text.length);
  for (const { start, end } of marks.filter((mark) => takesIn(mark, around, settings))) {
    kept.fill(1, start, end);
  }
  // A picture is one character, and none of its Markdown counts.
  for (const { start, end } of marks.filter(ofKind('image-tag'))) {
    kept.fill(0, start, end);
  }
  const inserts = insertsOf(bound, around, settings, noteText);
  const between = betweenParagraphs(bound, around, settings);
  let counted = '';
  // The line breaks beside a heading, metadata or a text that does not count.
  let waiting = '';
  const add = (value: string) => {
    counted += (counted === '' ? '' : waiting) + value;
    waiting = '';
  };
  for (let at = 0; at <= text.length; at += 1) {
    const gap = between.get(at);
    if (gap?.counts) {
      add(LINE_BREAK);
    }
    at = Math.max(at, gap?.end ?? at);
    const inserted = inserts.get(at);
    if (inserted !== undefined) {
      add(inserted);
    }
    if (kept[at] === 1) {
      add(text[at]!);
    } else if (text[at] === LINE_BREAK) {
      waiting = settings.allText ? `${waiting}${LINE_BREAK}` : LINE_BREAK;
    }
  }
  return counted;
}
