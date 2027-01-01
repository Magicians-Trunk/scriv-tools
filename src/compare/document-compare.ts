/**
 * A comparison of two versions of a document, as data. It compares all a reader of the document
 * can see, and nothing of how the file writes it: where a style's markers fall, which number a list has
 * or the order of a font table never shows.
 */
import { alignParagraphs, alignWords } from './align.ts';
import { matches } from './diff.ts';
import { commentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import type { Inline, NoteKind, ReadParagraph, Styles } from '../edit/edit-pieces.ts';
import { blockEdges } from '../edit/style-blocks.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import { same } from '../rtf/rich-text.ts';
import { canonical } from '../rtf/canonical.ts';
import { plainText } from './text-compare.ts';
import { documentFaces, notesOf } from './paragraph-faces.ts';
import type { ParagraphFace } from './paragraph-faces.ts';

/** One value that changed. */
export interface Changed<T> {
  /** The value in the old version. */
  was: T;
  /** The value in the new version. */
  now: T;
}

/** Words that changed, by where they were in the old paragraph's text. */
export interface WordChange extends Changed<string> {
  /** Where the words start in the old paragraph's plain text, as a character offset. */
  start: number;
  /** Where they end there, as a character offset past the last. */
  end: number;
}

/** How a piece of text looks, apart from its words. */
export interface TextLook {
  /** The character style it is in, by name. None outside one. */
  style?: string;
  /** Set when it is bold. */
  bold?: true;
  /** Set when it is italic. */
  italic?: true;
  /** Where it links to. None when it is not a link. */
  link?: LinkTarget;
}

/** Text that stayed and looks otherwise: a stretch of the old paragraph's text. */
export interface TextLookChange extends Changed<TextLook> {
  /** Where the stretch starts in the old paragraph's plain text, as a character offset. */
  start: number;
  /** Where it ends there, as a character offset past the last. */
  end: number;
  /** The stretch's text. */
  text: string;
}

/** A note of a paragraph added, removed or changed: its kind, and its text each way. */
export interface NoteChange {
  /** What kind of note it is, such as a footnote or an annotation. */
  note: NoteKind;
  /** Its text in the old version. None for a new note. */
  was?: string;
  /** Its text in the new version. None for a note that has gone. */
  now?: string;
}

/** A paragraph that is still there and changed, each kind of change apart from the others. */
export interface ChangedLine extends Changed<ReadParagraph> {
  /** Always `changed`, which tells it from the other kinds of line. */
  kind: 'changed';
  /** The words that changed, in order. */
  words: WordChange[];
  /** Paragraph style, when it changed. */
  style?: Changed<string | undefined>;
  /** Where it sits in a list, when that changed. */
  list?: Changed<ReadParagraph['list']>;
  /** The text that stayed and looks otherwise, each look a stretch, in order. */
  looks: TextLookChange[];
  /** The notes added, removed or changed, in order. */
  notes: NoteChange[];
  /** What changed of the paragraph's own formatting, by name, when its style did not. */
  formatting: string[];
}

/** A paragraph of the comparison, in reading order. */
export type DocumentLine =
  | ({
      /** A paragraph that reads the same in both versions. */
      kind: 'same';
    } & Changed<ReadParagraph>)
  | {
      /** A paragraph only the new version has. */
      kind: 'added';
      /** The paragraph, as the new version reads. */
      now: ReadParagraph;
    }
  | {
      /** A paragraph only the old version had. */
      kind: 'removed';
      /** The paragraph, as the old version read. */
      was: ReadParagraph;
    }
  | ChangedLine;

/** A linked comment that came, went or changed, with its text each way. */
export interface CommentChange {
  /** The comment's ID. */
  id: string;
  /** It is a footnote, in the new version, or in the old one where it went. */
  footnote?: true;
  /** Its text in the old version, a line for each paragraph. None for a comment that came. */
  was?: string;
  /** Its text in the new version, a line for each paragraph. None for a comment that went. */
  now?: string;
}

/** Two versions of a document compared: each paragraph, and each linked comment that changed. */
export interface DocumentComparison {
  /** A line for each paragraph of either version, in reading order, each saying what became of it. */
  lines: DocumentLine[];
  /** Each linked comment that came, went or changed, in the order the old version lists them, then the new. */
  comments: CommentChange[];
  /** Whether anything differs at all. */
  changed: boolean;
}

/** The look of a piece of text, once for each of its characters. */
function lookRuns({ text: words, style, bold, italic, link }: Inline) {
  const look: TextLook = {
    ...(style === undefined ? {} : { style }),
    ...(bold ? { bold } : {}),
    ...(italic ? { italic } : {}),
    ...(link ? { link } : {}),
  };
  return Array.from({ length: words.length }, () => look);
}

/** The look of each character of text the pieces read as. */
function characterLooks(text: Inline[]): TextLook[] {
  return text.filter(({ note }) => note === undefined).flatMap(lookRuns);
}

/** Where text that stayed sits in each version, in order. */
function keptRanges(was: string, now: string) {
  const kept: { a: number; b: number; length: number }[] = [];
  let a = 0;
  let b = 0;
  for (const hunk of alignWords(was, now)) {
    if (hunk.start > a) {
      kept.push({ a, b, length: hunk.start - a });
    }
    a = hunk.end;
    b = hunk.nowEnd;
  }
  if (was.length > a) {
    kept.push({ a, b, length: was.length - a });
  }
  return kept;
}

/** The text that stayed in two versions of a paragraph and looks otherwise, each look a stretch. */
function lookChanges(was: Inline[], now: Inline[]): TextLookChange[] {
  const before = plainText(was);
  const from = characterLooks(was);
  const to = characterLooks(now);
  const changes: TextLookChange[] = [];
  for (const { a, b, length } of keptRanges(before, plainText(now))) {
    for (let at = 0; at < length; at += 1) {
      const look = { was: from[a + at]!, now: to[b + at]! };
      if (same(look.was, look.now)) {
        continue;
      }
      const last = changes.at(-1);
      if (last?.end === a + at && same(last.was, look.was) && same(last.now, look.now)) {
        last.end += 1;
        last.text += before[a + at]!;
      } else {
        changes.push({ start: a + at, end: a + at + 1, text: before[a + at]!, ...look });
      }
    }
  }
  return changes;
}

const noteKey = ({ note, text }: Inline) => JSON.stringify([note, text]);

/** The notes that differ: those in the same place of what changed are one note changed. */
function noteChanges(was: Inline[], now: Inline[]): NoteChange[] {
  const before = notesOf(was);
  const after = notesOf(now);
  const changes: NoteChange[] = [];
  let a = 0;
  let b = 0;
  const gap = (wasEnd: number, nowEnd: number) => {
    for (; a < wasEnd || b < nowEnd; a += 1, b += 1) {
      const old = a < wasEnd ? before[a] : undefined;
      const next = b < nowEnd ? after[b] : undefined;
      changes.push({
        note: (old ?? next)!.note!,
        ...(old ? { was: old.text } : {}),
        ...(next ? { now: next.text } : {}),
      });
    }
    a = wasEnd;
    b = nowEnd;
  };
  for (const match of matches(before.map(noteKey), after.map(noteKey))) {
    gap(match.a, match.b);
    a += match.length;
    b += match.length;
  }
  gap(before.length, after.length);
  return changes;
}

/** The names of what differs between two records. */
function differingKeys(was: object, now: object): string[] {
  const held = new Map(Object.entries(was));
  const next = new Map(Object.entries(now));
  const keys = new Set([...held.keys(), ...next.keys()]);
  return [...keys].filter((key) => !same(held.get(key), next.get(key)));
}

/** A paragraph's character formatting, past its face, by name. */
const characterFormatOf = (face: ParagraphFace) =>
  Object.fromEntries(
    face.looks
      .flatMap(({ format: { bold: _b, italic: _i, ...format } }) => Object.entries(format))
      .map(([key, value]) => [key, canonical(value)]),
  );

/** What a paragraph's opening markers say of it, by name: its header level and its Keep with Next. */
const headingOf = ({ read: { level }, keeps }: ParagraphFace) => ({ level, keepWithNext: keeps });

/** What differs of the direct formatting of two versions of a paragraph, by name. */
function formattingChanges(was: ParagraphFace, now: ParagraphFace): string[] {
  return [
    ...new Set([
      ...differingKeys(was.format, now.format),
      ...differingKeys(headingOf(was), headingOf(now)),
      ...differingKeys(characterFormatOf(was), characterFormatOf(now)),
    ]),
  ];
}

function changedLine(was: ParagraphFace, now: ParagraphFace): ChangedLine {
  const { text, style, list } = was.read;
  const before = plainText(text);
  const after = plainText(now.read.text);
  const words = alignWords(before, after).map(({ start, end, nowStart, nowEnd }) => ({
    start,
    end,
    was: before.slice(start, end),
    now: after.slice(nowStart, nowEnd),
  }));
  const restyled = style !== now.read.style;
  const line: ChangedLine = {
    kind: 'changed',
    was: was.read,
    now: now.read,
    words,
    looks: lookChanges(text, now.read.text),
    notes: noteChanges(text, now.read.text),
    formatting: restyled ? [] : formattingChanges(was, now),
  };
  if (restyled) {
    line.style = { was: style, now: now.read.style };
  }
  if (!same(list, now.read.list)) {
    line.list = { was: list, now: now.read.list };
  }
  return line;
}

/** A comment as a reader sees it. */
function commentFace(project: Styles, { color, footnote, text }: DocumentText['comments'][number]) {
  const whole = documentFaces(project, text).map((face) => face.whole);
  return JSON.stringify([color, footnote, whole]);
}

/** The linked comments that came, went or changed between two versions of a document. */
export function commentChanges(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
): CommentChange[] {
  const before = new Map(was.comments.map((comment) => [comment.id, comment]));
  const after = new Map(now.comments.map((comment) => [comment.id, comment]));
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((id) => {
    const old = before.get(id);
    const next = after.get(id);
    if (old && next && commentFace(project, old) === commentFace(project, next)) {
      return [];
    }
    return [
      {
        id,
        ...((next ?? old)!.footnote && { footnote: true as const }),
        ...(old ? { was: commentText(old) } : {}),
        ...(next ? { now: commentText(next) } : {}),
      },
    ];
  });
}

/**
 * Compares two versions of a document, styles named by `project`.
 *
 * @param project - The project's styles, which name the paragraphs' and the text's styles.
 * @param was - The old version.
 * @param now - The new version.
 * @returns Each paragraph lined up with its other version, each changed comment, and whether
 *   anything changed at all.
 *
 * @example
 * ```ts
 * const { changed, lines } = compareDocument(project, before, documents.text(item.id));
 * ```
 */
export function compareDocument(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
): DocumentComparison {
  const lines = lineUp(documentFaces(project, was), documentFaces(project, now), changedLine);
  const comments = commentChanges(project, was, now);
  const changed = comments.length > 0 || lines.some(({ kind }) => kind !== 'same');
  return { lines, comments, changed };
}

/**
 * Whether two versions of a document read the same and compile the same: nothing that `compareDocument`
 * finds differs, and each block of a style starts and ends where it did.
 */
export const readsSame = (project: Styles, was: DocumentText, now: DocumentText): boolean =>
  !compareDocument(project, was, now).changed && same(blockEdges(was), blockEdges(now));

/** A line of two versions lined up, a changed paragraph's as the alignment makes it. */
type LinedUp<Paired> = Exclude<DocumentLine, ChangedLine> | Paired;

/** Paragraphs' plain text, which lines them up. */
const plain = (faces: ParagraphFace[]) => faces.map(({ read }) => plainText(read.text));
/** Paragraphs' words and notes, which say two of them read the same. */
const words = (faces: ParagraphFace[]) => faces.map((face) => face.words);

/**
 * The paragraphs of two versions, read already, lined up: those that read otherwise each as
 * `changed` makes it, so that what only lines them up need not work out what changed in them. Where a
 * change fits at more than one place, it goes where `beside`, another version of the old one, has it.
 */
export function lineUp<Line>(
  before: ParagraphFace[],
  after: ParagraphFace[],
  changed: (was: ParagraphFace, now: ParagraphFace) => Line,
  beside?: ParagraphFace[],
): LinedUp<Line>[] {
  const key = { was: words(before), now: words(after) };
  const other = beside && { now: plain(beside), key: words(beside) };
  return alignParagraphs(plain(before), plain(after), key, other).map(({ was: a, now: b }) => {
    if (a === undefined) {
      return { kind: 'added', now: after[b!]!.read };
    }
    if (b === undefined) {
      return { kind: 'removed', was: before[a]!.read };
    }
    const left = before[a]!;
    const right = after[b]!;
    if (left.whole === right.whole) {
      return { kind: 'same', was: left.read, now: right.read };
    }
    return changed(left, right);
  });
}
