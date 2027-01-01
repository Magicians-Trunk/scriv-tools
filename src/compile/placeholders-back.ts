/**
 * The placeholders of an item's text, kept through a change. The compile writes each placeholder as
 * the words that it prints, so the changed text holds those words. Where a change leaves them as
 * they were, the placeholder stays there. A paragraph that moves, in its item or to another one,
 * is the same paragraph, so it keeps its placeholders too. Where a change touches the words, the
 * placeholder can't stay, and the change can't map back.
 */
import { alignParagraphs, alignWords } from '../compare/align.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { NOTE, readingOf } from './linked-notes.ts';
import { parsePlaceholders } from './placeholder-syntax.ts';
import { holdsRun, tracesOf, wordsOf } from './placeholder-traces.ts';
import { edited } from './text-steps-back.ts';
import { holds, keptIn } from './kept-placeholders.ts';
import type { TextEdit } from './text-steps-back.ts';

/** Stops on a change that touches the words that a placeholder prints. */
export class PlaceholderWordsError extends Error {
  override name = 'PlaceholderWordsError';
}

/** A paragraph as the item holds it, and as the compile printed it. */
export interface Printed {
  held: WrittenParagraph;
  printed: WrittenParagraph;
}

/** A paragraph of another place of the compile, which a change took out or changed. */
export interface Elsewhere extends Printed {
  /** The binder ID of the item that holds it. */
  item: string;
  /** Whether the paragraph went from the file, and not only changed. */
  went: boolean;
}

/** A printed paragraph, and where its words and its notes' words have placeholders. */
interface Source {
  printed: WrittenParagraph;
  /** The item that it comes from, where it is another item's. */
  item?: string;
  /** The places of the placeholders' words in its text, each with the placeholder as written. */
  kept: TextEdit[];
  /** Those of each of its notes, in order. */
  notes: TextEdit[][];
}

/** Whether a paragraph or one of its notes has a placeholder. */
export const holdsPlaceholders = ({ text }: WrittenParagraph): boolean =>
  text.some((piece) => spansIn(piece.text).length > 0);

/** The text of each note of a paragraph, in order. */
const notesOf = ({ text }: WrittenParagraph) =>
  text.flatMap((piece) => (piece.note === undefined ? [] : [piece.text]));

/** Where some text has placeholders, each as written. */
export const spansIn = (text: string): TextEdit[] =>
  parsePlaceholders(text).flatMap((piece) => {
    if (piece.kind !== 'placeholder') {
      return [];
    }
    // The backslashes that escape it are a part of it.
    const start = piece.start - piece.slashes;
    return [{ start, end: piece.end, text: text.slice(start, piece.end) }];
  });

/**
 * Where the placeholders of held text print in the printed text, each with the placeholder as
 * written, or none where that can't be told.
 */
function printedAt(held: string, spans: readonly TextEdit[], printed: string) {
  const hunks = alignWords(held, printed);
  const found: TextEdit[] = [];
  for (const span of spans) {
    const over = hunks.filter((hunk) => holds(hunk, span));
    if (over.length === 0) {
      continue;
    }
    // A placeholder whose words are a part of it, such as <$title> that prints "title", changes in pieces.
    const first = over[0]!;
    const last = over.at(-1)!;
    // Text outside the changed pieces reads the same on both sides.
    const hunk = {
      start: Math.min(first.start, span.start),
      end: Math.max(last.end, span.end),
      nowStart: first.nowStart - Math.max(first.start - span.start, 0),
      nowEnd: last.nowEnd + Math.max(span.end - last.end, 0),
    };
    const before = held.slice(hunk.start, span.start);
    const after = held.slice(span.end, hunk.end);
    const start = hunk.nowStart + before.length;
    const end = hunk.nowEnd - after.length;
    const alone = spans.every((each) => each === span || !holds(hunk, each));
    if (
      !alone ||
      start >= end ||
      printed.slice(hunk.nowStart, start) !== before ||
      printed.slice(end, hunk.nowEnd) !== after ||
      printed.slice(start, end).includes(NOTE)
    ) {
      return undefined;
    }
    found.push({ start, end, text: span.text });
  }
  return found;
}

/** Whether a piece of a paragraph ends inside a place of its text, as `readingOf` reads it. */
function splitsAt({ text }: WrittenParagraph, place: TextEdit): boolean {
  let at = 0;
  return text.some((piece) => {
    at += piece.note === undefined ? piece.text.length : NOTE.length;
    return place.start < at && at < place.end;
  });
}

/** Where the placeholders of a held paragraph print in its compile, or none where that can't be told. */
function sourceOf({ held, printed }: Printed): Source | undefined {
  const kept = printedAt(readingOf(held), spansIn(readingOf(held)), readingOf(printed));
  const heldNotes = notesOf(held);
  const printedNotes = notesOf(printed);
  const notes: TextEdit[][] = [];
  for (const [at, text] of printedNotes.entries()) {
    // Where the compile left the markers as text, the notes did not change.
    const found =
      heldNotes.length === printedNotes.length
        ? printedAt(heldNotes[at]!, spansIn(heldNotes[at]!), text)
        : [];
    if (found === undefined) {
      return undefined;
    }
    notes.push(found);
  }
  return kept === undefined || kept.some((place) => splitsAt(printed, place))
    ? undefined
    : { printed, kept, notes };
}

/** A paragraph with the placeholders written in the place of their words, and in its notes. */
function withCodes(
  paragraph: WrittenParagraph,
  kept: readonly TextEdit[],
  notes: readonly TextEdit[][],
): WrittenParagraph {
  let at = 0;
  let noted = 0;
  const text = paragraph.text.map((piece) => {
    const start = at;
    if (piece.note !== undefined) {
      at += NOTE.length;
      noted += 1;
      return { ...piece, text: edited(piece.text, notes[noted - 1]!) };
    }
    at += piece.text.length;
    const edits = kept
      .filter((place) => start <= place.start && place.end <= at)
      .map((place) => ({ start: place.start - start, end: place.end - start, text: place.text }));
    return { ...piece, text: edited(piece.text, edits) };
  });
  return { ...paragraph, text };
}

/** How many characters of an old text a new one keeps. */
function sharedOf(was: string, now: string): number {
  const changed = alignWords(was, now).reduce((sum, { start, end }) => sum + end - start, 0);
  return was.length - changed;
}

/** The one of some old texts that a new one reads most like, where it keeps half of it or more. */
function mostAlike<T>(olds: readonly T[], read: (old: T) => string, now: string): T | undefined {
  let best: { old: T; shared: number } | undefined;
  for (const old of olds) {
    const was = read(old);
    const shared = sharedOf(was, now);
    if (2 * shared >= Math.max(was.length, now.length) && shared > (best?.shared ?? 0)) {
      best = { old, shared };
    }
  }
  return best?.old;
}

/** Whether a new text keeps half of an old one or more. */
export const readsLike = (was: string, now: string): boolean =>
  mostAlike([was], (old) => old, now) !== undefined;

/** A note's text as the compile printed it, and where its placeholders' words are. */
interface PrintedNote {
  text: string;
  kept: TextEdit[];
  /** The item that it comes from, where it is another item's. */
  item?: string;
}

/** The other items that a stretch takes placeholders from, and the sources whose placeholders it took. */
interface Taken {
  from: Set<string>;
  landed: Set<Source>;
}

/**
 * What a stretch left unplaced: its paragraphs whose placeholders no paragraph of it took, each
 * with the runs of words that trace them, the readings of those whose placeholders it took, and
 * the readings of its changed paragraphs and of those that came from another place.
 */
export interface Unplaced {
  lost: { reading: string; traces: string[][] }[];
  landed: string[];
  changed: string[];
  arrived: string[];
}

/**
 * Stops where a changed paragraph of an item holds the words of a placeholder that no paragraph
 * took, with a word beside them as it printed them, as where two paragraphs became one. Its
 * placeholders' words stay, but where they go can't be told.
 *
 * @param stretches - What each stretch of the item's text left unplaced.
 * @param gone - The paragraphs with placeholders of other items that went from their places.
 * @throws {@link PlaceholderWordsError} When such a paragraph is there, or a paragraph that came to
 *   the item holds the words of a placeholder of `gone` with a word beside them, which no paragraph
 *   took with its placeholder.
 */
export function checkUnplaced(stretches: readonly Unplaced[], gone: readonly Elsewhere[]): void {
  const landed = new Set(stretches.flatMap((stretch) => stretch.landed));
  const changed = stretches.flatMap((stretch) => stretch.changed).map(wordsOf);
  const arrived = stretches.flatMap((stretch) => stretch.arrived).map(wordsOf);
  const traced = (
    { reading, traces }: { reading: string; traces: string[][] },
    paragraphs: string[][],
  ) =>
    !landed.has(reading) &&
    traces.some((trace) => paragraphs.some((words) => holdsRun(words, trace)));
  // A paragraph of another item that went, whose placeholder's words came here with a word beside
  // them, came here with other words.
  const away = gone.flatMap(awaySource).map(unplacedOf);
  if (
    stretches.some(({ lost }) => lost.some((each) => traced(each, changed))) ||
    away.some((each) => traced(each, arrived))
  ) {
    throw new PlaceholderWordsError();
  }
}

/** A source's reading, and the runs of words that trace its placeholders. */
const unplacedOf = (source: Source) => ({
  reading: readingOf(source.printed),
  traces: tracesOf(readingOf(source.printed), source.kept),
});

/**
 * A changed paragraph with each placeholder whose words it kept. Each of its notes keeps those of
 * the note that read the same, wherever it was, or else of the one with placeholders that it
 * reads most like.
 *
 * @throws {@link PlaceholderWordsError} When the change touched the words of a placeholder, or a
 *   style or a link starts or ends inside them.
 */
function keptPlaceholders(
  paragraph: WrittenParagraph,
  source: Source | undefined,
  pool: readonly PrintedNote[],
  { from, landed }: Taken,
): WrittenParagraph {
  const text =
    source === undefined
      ? []
      : keptIn(readingOf(source.printed), readingOf(paragraph), source.kept);
  if (text === undefined || text.some((place) => splitsAt(paragraph, place))) {
    throw new PlaceholderWordsError();
  }
  if (source !== undefined && text.length > 0) {
    landed.add(source);
  }
  const own = source === undefined ? [] : notesIn(source);
  const held = pool.filter(({ kept }) => kept.length > 0);
  const notes = notesOf(paragraph).map((now) => {
    const was =
      [...own, ...pool].find((note) => note.text === now) ??
      mostAlike(held, (note) => note.text, now);
    const kept = was === undefined ? [] : keptIn(was.text, now, was.kept);
    if (kept === undefined) {
      throw new PlaceholderWordsError();
    }
    if (was?.item !== undefined && kept.length > 0) {
      from.add(was.item);
    }
    return kept;
  });
  if (source?.item !== undefined && text.length > 0) {
    from.add(source.item);
  }
  return withCodes(paragraph, text, notes);
}

/** The notes of a source, with where their placeholders' words are. */
const notesIn = (source: Source): PrintedNote[] =>
  notesOf(source.printed).map((text, at) => ({
    text,
    kept: source.notes[at]!,
    ...(source.item === undefined ? {} : { item: source.item }),
  }));

/** The source of a paragraph of another place, where its placeholders can be told. */
function awaySource(paragraph: Elsewhere): (Source & { went: boolean })[] {
  const source = sourceOf(paragraph);
  return source === undefined ? [] : [{ ...source, item: paragraph.item, went: paragraph.went }];
}

/**
 * Both sides of a stretch, with each placeholder of the item written in the place of its words,
 * where the change kept them. A paragraph that came with no old one in its place takes those of
 * the paragraph that went that it reads most like, here or in `elsewhere`: it is that paragraph,
 * moved. A paragraph that still stands lends its placeholders to none. Each note takes those of
 * the note that read the same, in its own paragraph or one that left another. Where the words of a
 * placeholder can't be told, the sides keep them, and the merge refuses a change over them.
 *
 * @param sides - The paragraphs of the stretch as the compile wrote them, and now.
 * @param held - The paragraphs that the item holds there.
 * @param elsewhere - The paragraphs with placeholders of the compile's other places that changes
 *   took out or changed.
 * @param written - The readings of each paragraph that the file's changes wrote.
 * @returns Both sides, the other items whose placeholders the stretch took, and what it left
 *   unplaced.
 * @throws {@link PlaceholderWordsError} When a change touched the words of a placeholder.
 */
export function withPlaceholders(
  { was, now }: { was: WrittenParagraph[]; now: WrittenParagraph[] },
  held: readonly WrittenParagraph[],
  elsewhere: readonly Elsewhere[],
  written: readonly string[],
): { was: WrittenParagraph[]; now: WrittenParagraph[]; from: string[]; unplaced: Unplaced } {
  const sources = new Map<number, Source>();
  for (const line of alignParagraphs(held.map(readingOf), was.map(readingOf))) {
    const source =
      line.was !== undefined && line.now !== undefined
        ? sourceOf({ held: held[line.was]!, printed: was[line.now]! })
        : undefined;
    if (source !== undefined) {
      sources.set(line.now!, source);
    }
  }
  if (sources.size === 0 && elsewhere.length === 0) {
    return { was, now, from: [], unplaced: { lost: [], landed: [], changed: [], arrived: [] } };
  }
  const lines = alignParagraphs(was.map(readingOf), now.map(readingOf));
  const paired = new Map(
    lines.flatMap(({ was: from, now: to }) =>
      from !== undefined && to !== undefined ? [[to, from] as const] : [],
    ),
  );
  const gone = lines.flatMap(({ was: from, now: to }) =>
    to === undefined && sources.has(from!) ? [sources.get(from!)!] : [],
  );
  const away = elsewhere.flatMap(awaySource);
  const others = [...gone, ...away.filter(({ went }) => went)];
  // The notes that left their paragraphs, which a note elsewhere can be.
  const pool = [...gone, ...away].flatMap(notesIn);
  const taken: Taken = { from: new Set(), landed: new Set() };
  const arrived: string[] = [];
  const sides = {
    was: was.map((paragraph, at) => {
      const source = sources.get(at);
      return source === undefined ? paragraph : withCodes(paragraph, source.kept, source.notes);
    }),
    now: now.map((paragraph, at) => {
      const old = paired.get(at);
      const reading = readingOf(paragraph);
      const carried = mostAlike(others, (each) => readingOf(each.printed), reading);
      // A paragraph in the place of another that it reads nothing like, which shows up again
      // elsewhere in the file, came there in a swap.
      const before = old === undefined ? '' : readingOf(was[old]!);
      const replaced =
        old !== undefined &&
        !readsLike(before, reading) &&
        written.some((other) => readsLike(before, other));
      if (old === undefined || replaced) {
        arrived.push(reading);
      }
      const source =
        old === undefined || (replaced && carried !== undefined) ? carried : sources.get(old);
      return keptPlaceholders(paragraph, source, pool, taken);
    }),
  };
  // A placeholder whose words stay, in no paragraph that takes it, can't be told.
  const lost = [...sources.values()].filter(
    (source) => source.kept.length > 0 && !taken.landed.has(source),
  );
  const changed = now.flatMap((paragraph, at) => {
    const reading = readingOf(paragraph);
    const old = paired.get(at);
    return old !== undefined && readingOf(was[old]!) === reading ? [] : [reading];
  });
  const landed = [...taken.landed].map((each) => readingOf(each.printed));
  const unplaced = { lost: lost.map(unplacedOf), landed, changed, arrived };
  return { ...sides, from: [...taken.from], unplaced };
}
