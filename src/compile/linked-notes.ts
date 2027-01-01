/**
 * A linked footnote run back. It is a comment that words of the text link to, and the compile
 * writes its marker where those words end. So a marker that moves takes the link to the nearest
 * word before it, with its punctuation. Scrivener does the same for a note that moves. A marker
 * that goes takes the link and the comment with it. One that moves to another item takes the
 * comment there.
 */
import { alignParagraphs, alignWords, textTokens } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import { plainText } from '../compare/text-compare.ts';
import type { Comment, DocumentText } from '../document/document.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import type { Inline, ReadParagraph } from '../edit/edit-pieces.ts';
import type { DocumentEdit, Editing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { MarkOf } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import { noteSource } from './compiled-parts.ts';
import { NOTE_LABELS } from './output.ts';
import { edited, keptWords, nowAt, startNow } from './text-steps-back.ts';

/** Each footnote's marker in a piece of compiled text, in order. */
export const MARKER = /\[\^[^\]\s]+\]/g;

/** A linked footnote whose marker a change touches. */
interface LinkedNote {
  /** The comment, as the changed file has its words. */
  comment: Comment;
  /** Whether the marker came from another place: another paragraph, or another item. */
  came: boolean;
  /** The item whose text holds the comment's link. */
  item: string;
}

/** The linked footnotes that changes touch, by their markers. */
export type LinkedNotes = ReadonlyMap<string, LinkedNote>;

/** Whether a marker is one that a compile wrote for a linked footnote. */
export const isLinked = (compiled: BoundText, marker: string): boolean =>
  marker.startsWith(`[^${NOTE_LABELS.linked}`) && marksOf(compiled).definitions.has(marker);

/**
 * The comments that a paragraph links to, one for each link, in order. A link whose text has more
 * than one format is pieces side by side.
 */
function linkedIn({ text }: ReadParagraph): string[] {
  const ids = text.map(({ link }) => (link?.kind === 'comment' ? link.id : undefined));
  return ids.flatMap((id, at) => (id === undefined || id === ids[at - 1] ? [] : [id]));
}

/**
 * The linked footnotes of the paragraph that a mark is for, by their markers: the compile writes
 * one marker for each link, in order.
 */
export function linkedAt(
  project: Editing,
  marked: BoundText,
  { paragraph, start, end }: MarkOf<'source'>,
  document: DocumentText,
): Map<string, Comment> {
  const markers = marked.marks
    .filter(ofKind('note'))
    .filter((mark) => start <= mark.start && mark.end <= end)
    .map((mark) => marked.text.slice(mark.start, mark.end))
    .filter((marker) => isLinked(marked, marker));
  const notes = linkedIn(readParagraphs(project, document)[paragraph]!).flatMap(
    (id) => document.comments.find((each) => each.id === id && each.footnote) ?? [],
  );
  return new Map(notes.map((comment, at) => [markers[at]!, comment]));
}

/** The edits that give a document's paragraph other words, where the words differ. */
const wordEdits = (paragraph: number, was: string, now: string): DocumentEdit[] =>
  alignWords(was, now)
    .toReversed()
    .map(({ start, end, nowStart, nowEnd }) => ({
      kind: 'replace',
      paragraph,
      start,
      end,
      text: now.slice(nowStart, nowEnd),
    }));

/**
 * A copy of a comment that says `now`, where its definition said `was`. With no `was`, it says
 * `now` word for word, so a placeholder in it becomes the words that it printed.
 *
 * @throws {@link EditError} When a paragraph of a note of more than one came or went.
 */
export async function reworded(
  project: Editing,
  comment: Comment,
  was: string | undefined,
  now: string,
): Promise<Comment> {
  const changed = structuredClone(comment);
  const paragraphs = readParagraphs(project, changed.text).map(({ text }) => plainText(text));
  const held = paragraphs.join('\n');
  const words = keptWords(was ?? held, held, now);
  const lines = paragraphs.length === 1 ? [words] : words.split('\n');
  if (lines.length !== paragraphs.length) {
    throw new EditError(
      'A paragraph of a linked footnote came or went, so the footnote in the document cannot take the change.',
    );
  }
  await makeEdits(
    project,
    changed.text,
    paragraphs.flatMap((paragraph, at) => wordEdits(at, paragraph, lines[at]!)),
  );
  return changed;
}

/**
 * The linked footnotes whose markers some text holds.
 *
 * @param model - The project as git committed it.
 * @param marked - The compile at the last commit, with its marks.
 * @param item - The item that the text is for.
 * @param texts - The text, as it was and as it is now.
 * @param moved - The marker that each footnote that moved to another paragraph had, by its new one.
 * @param words - What the definition of a marker said, and what it says now.
 * @param frozen - Whether the notes from other items keep no placeholder of theirs.
 */
export async function linkedNotes(
  { project, documents }: ScrivenerModel,
  marked: BoundText,
  item: string,
  texts: readonly string[],
  moved: ReadonlyMap<string, string>,
  words: (marker: string, old: string) => { was: string; now: string },
  frozen: boolean,
): Promise<LinkedNotes> {
  const found = new Map<string, LinkedNote>();
  for (const marker of new Set(texts.flatMap((text) => text.match(MARKER) ?? []))) {
    const old = moved.get(marker) ?? marker;
    const source = isLinked(marked, old) ? noteSource(marked, old) : undefined;
    const comment =
      source &&
      linkedAt(project, marked, source, await documents.promises.text(source.item)).get(old);
    if (source === undefined || comment === undefined) {
      continue;
    }
    const { was, now } = words(marker, old);
    found.set(marker, {
      // A frozen note from another item says the words that it printed.
      comment: await reworded(
        project,
        comment,
        frozen && source.item !== item ? undefined : was,
        now,
      ),
      came: old !== marker || source.item !== item,
      item: source.item,
    });
  }
  return found;
}

/** Whether the place `at` of an old text is the place `to` of the new one, whose words changed. */
export function stays(hunks: readonly WordHunk[], at: number, to: number): boolean {
  const beside = hunks.filter(({ start, end }) => start <= at && at <= end);
  return beside.length === 0
    ? nowAt(hunks, at) === to
    : beside.some(
        ({ start, end, nowStart, nowEnd }) =>
          (at === start && to === nowStart) || (at === end && to === nowEnd),
      );
}

/** What stands for a note in a paragraph's text, so that no word goes over one. */
export const NOTE = '\uFFFC';

/** A paragraph's text as it reads, with `NOTE` for each note. */
export const readingOf = ({ text }: WrittenParagraph): string =>
  text.map((piece) => (piece.note === undefined ? piece.text : NOTE)).join('');

/** Where a linked footnote is: the paragraph's text without markers, and the words that link. */
interface Anchor {
  text: string;
  start: number;
  end: number;
}

/** A letter or a digit, which a word has. */
const IN_WORD = /[\p{L}\p{N}]/u;

/** Where the nearest word before the end of a text starts, with the punctuation after it. */
export function nearestWord(text: string): number {
  const tokens = textTokens([text])[0]!;
  const last = tokens.findLastIndex((token) => IN_WORD.test(token));
  return tokens.slice(0, Math.max(last, 0)).join('').length;
}

/**
 * The lines of a text that hold its words up to `end`, with `breaks` line ends among those words.
 * A block can hold more than one paragraph, each on its own line.
 */
function linesAt(text: string, end: number, breaks: number) {
  const lines = text.split('\n');
  const last = text.slice(0, end).split('\n').length;
  const first = Math.max(last - breaks - 1, 0);
  const before = lines.slice(0, first).reduce((length, line) => length + line.length + 1, 0);
  return { before, text: lines.slice(first, last).join('\n') };
}

/**
 * Where the words start that a footnote links to, in a text that has its marker at `end`. They are
 * the words that it linked to, where those still end at the marker, and else the nearest word.
 */
function anchorStart(was: Anchor | undefined, text: string, end: number, from: number): number {
  if (was !== undefined) {
    const breaks = was.text.slice(was.start, was.end).split('\n').length - 1;
    const old = linesAt(was.text, was.end, breaks);
    const next = linesAt(text, end, breaks);
    const hunks = alignWords(old.text, next.text);
    let start = Math.max(next.before + startNow(hunks, was.start - old.before), from);
    // A word that went before them leaves its space.
    while (start < end && /\s/.test(text[start]!)) {
      start += 1;
    }
    const edge = was.end - old.before;
    const came = hunks.find((hunk) => hunk.start === edge && hunk.end === edge);
    // A word that came between them and the marker is the nearest one.
    if (
      start < end &&
      stays(hunks, edge, end - next.before) &&
      (came === undefined || next.before + came.nowStart === end)
    ) {
      return start;
    }
  }
  return from + nearestWord(text.slice(from, end));
}

/** The words that link to each comment in some paragraphs, by the comment's ID. */
function anchorsIn(paragraphs: readonly WrittenParagraph[]): Map<string, Anchor> {
  const found = new Map<string, Anchor>();
  for (const paragraph of paragraphs) {
    const text = readingOf(paragraph);
    let start = 0;
    for (const piece of paragraph.text) {
      const end = start + (piece.note === undefined ? piece.text.length : NOTE.length);
      if (piece.link?.kind === 'comment') {
        found.set(piece.link.id, { text, start: found.get(piece.link.id)?.start ?? start, end });
      }
      start = end;
    }
  }
  return found;
}

/** Places in a paragraph's text. */
type Ranges = readonly { start: number; end: number }[];

/** Whether two places share some text. */
const overlap = (a: Ranges[number], b: Ranges[number]) => a.start < b.end && b.start < a.end;

/**
 * Where each paragraph now has words that link to something else in the project, such as a web
 * page, by the paragraph's place. The compile can write such a link as its words alone.
 */
function otherLinks(
  held: readonly WrittenParagraph[],
  now: readonly string[],
  notes: LinkedNotes,
): Map<number, Ranges> {
  const ids = new Set([...notes.values()].map(({ comment }) => comment.id));
  const read = held.map(readingOf);
  const lines = alignParagraphs(read, now);
  return new Map(
    lines.flatMap(({ was, now: at }) => {
      if (was === undefined || at === undefined) {
        return [];
      }
      const hunks = alignWords(read[was]!, now[at]!);
      let start = 0;
      const ranges = held[was]!.text.flatMap((piece) => {
        const from = start;
        start += piece.note === undefined ? piece.text.length : NOTE.length;
        return piece.link !== undefined && unlinked(piece, ids).link !== undefined
          ? [{ start: startNow(hunks, from), end: nowAt(hunks, start) }]
          : [];
      });
      return [[at, ranges] as const];
    }),
  );
}

/** A piece with no link to one of the comments. */
function unlinked(piece: Inline, ids: ReadonlySet<string>): Inline {
  const { link, ...rest } = piece;
  return link?.kind === 'comment' && ids.has(link.id) ? rest : piece;
}

/** A paragraph with no link to the footnotes, and where their markers are in its text. */
function marksIn(paragraph: WrittenParagraph, notes: LinkedNotes) {
  const ids = new Set([...notes.values()].map(({ comment }) => comment.id));
  const pieces = paragraph.text.map((piece) => unlinked(piece, ids));
  const full = readingOf({ text: pieces });
  const markers = [...full.matchAll(MARKER)].flatMap(({ index, 0: marker }) => {
    const note = notes.get(marker);
    return note === undefined ? [] : [{ id: note.comment.id, index, length: marker.length }];
  });
  const cuts = markers.map(({ index, length }) => ({
    start: index,
    end: index + length,
    text: '',
  }));
  return { pieces, markers, reading: edited(full, cuts) };
}

/**
 * A paragraph with each marker of a linked footnote made the link that it stands for.
 *
 * @throws {@link EditError} When a marker has no words before it that can link.
 */
function withLinks(
  paragraph: WrittenParagraph,
  notes: LinkedNotes,
  was: ReadonlyMap<string, Anchor>,
  taken: Ranges = [],
): WrittenParagraph {
  const { pieces, markers, reading } = marksIn(paragraph, notes);
  const links: { id: string; start: number; end: number }[] = [];
  let cut = 0;
  let before = 0;
  for (const { id, index, length } of markers) {
    const end = index - cut;
    const from = Math.max(before, reading.lastIndexOf(NOTE, end - 1) + 1);
    const start = end > from ? anchorStart(was.get(id), reading, end, from) : end;
    if (
      reading.slice(start, end).trim() === '' ||
      taken.some((each) => overlap(each, { start, end }))
    ) {
      throw new EditError(NO_ANCHOR);
    }
    links.push({ id, start: start + cut, end: index });
    before = end;
    cut += length;
  }
  const edges = markers.flatMap(({ index, length }) => [index, index + length]);
  const cuts = [...new Set([...edges, ...links.map(({ start }) => start)])];
  let at = 0;
  const text = pieces.flatMap((piece): Inline[] => {
    const start = at;
    if (piece.note !== undefined) {
      at += NOTE.length;
      return [piece];
    }
    at += piece.text.length;
    const inside = cuts.filter((each) => start < each && each < at).toSorted((a, b) => a - b);
    return [start, ...inside].flatMap((begin, part): Inline[] => {
      if (markers.some(({ index, length }) => index <= begin && begin < index + length)) {
        return [];
      }
      const own = { ...piece, text: piece.text.slice(begin - start, (inside[part] ?? at) - start) };
      const link = links.find((each) => each.start <= begin && begin < each.end);
      if (link !== undefined && own.link !== undefined) {
        throw new EditError(NO_ANCHOR);
      }
      return [link === undefined ? own : { ...own, link: { kind: 'comment', id: link.id } }];
    });
  });
  return { ...paragraph, text };
}

/** Why a linked footnote has no place at its marker. */
const NO_ANCHOR =
  'A linked footnote needs words right before its marker that link to nothing else (the manual, 18.3.1 Creating Linked Notes). Put the marker after such words.';

/**
 * Both sides of a stretch with the links that the markers of its linked footnotes stand for. The
 * words that link stay the same ones where their footnote's marker stays after them.
 *
 * @param held - The paragraphs that the item holds there.
 * @param notes - The linked footnotes of both sides, by their markers.
 * @throws {@link EditError} When a marker has no words before it that can link.
 */
export function linkedSides(
  { was, now }: { was: WrittenParagraph[]; now: WrittenParagraph[] },
  held: readonly WrittenParagraph[],
  notes: LinkedNotes,
): { was: WrittenParagraph[]; now: WrittenParagraph[] } {
  if (notes.size === 0) {
    return { was, now };
  }
  const anchors = anchorsIn(held);
  const old = was.map((each) => withLinks(each, notes, anchors));
  const next = anchorsIn(old);
  const taken = otherLinks(
    held,
    now.map((each) => marksIn(each, notes).reading),
    notes,
  );
  return { was: old, now: now.map((each, at) => withLinks(each, notes, next, taken.get(at))) };
}

/**
 * An item's comments with the linked footnotes that its changed text holds: without each one whose
 * marker went, and with each one whose marker came.
 *
 * @param comments - The comments of the item's text.
 * @param notes - The linked footnotes that the changes touch, by their markers.
 * @param was - The changed stretches as the compile wrote them.
 * @param now - The changed stretches now.
 */
export function commentsNow(
  comments: readonly Comment[],
  notes: LinkedNotes,
  was: readonly string[],
  now: readonly string[],
): Comment[] {
  const inside = (texts: readonly string[]) =>
    [...notes].filter(([marker]) => texts.some((text) => text.includes(marker)));
  const came = inside(now).flatMap(([, note]) => (note.came ? [note.comment] : []));
  const kept = new Set(inside(now).map(([, { comment }]) => comment.id));
  const gone = new Set(inside(was).map(([, { comment }]) => comment.id));
  const others = comments.filter(
    ({ id }) => !came.some((each) => each.id === id) && (kept.has(id) || !gone.has(id)),
  );
  return [...others, ...came];
}
