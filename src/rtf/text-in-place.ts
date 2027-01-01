/**
 * A paragraph whose runs changed, but nothing else of it, written over its source RTF: only the
 * changed text's bytes change, with the words that format it, and the rest stay as written.
 */
import { bestPairs, changedStretches, likeness, textTokens, wordSets } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import type { Tables } from './rich-text-header.ts';
import { same } from './rich-text.ts';
import { canonical } from './canonical.ts';
import type { CharacterFormat, Formatting, RichParagraph, Run } from './rich-text.ts';
import { changeFormatting } from './rich-text-writer.ts';
import { readRtfSyntax, writeRtfSyntax } from './rtf-syntax.ts';
import type { RtfToken } from './rtf-syntax.ts';
import { escapeText, needsUnicode } from './rtf-text.ts';
import { inFace } from './font-faces.ts';

/**
 * Text one of the document group's own tokens gave a paragraph: which token, which paragraph and
 * run, what of the run's text it holds, and how many characters it skipped first as the fallback
 * after a `\u`. The reader does not note a list marker's text.
 */
export interface TextPlace {
  token: number;
  paragraph: number;
  run: number;
  from: number;
  to: number;
  skipped: number;
  /** The `\uc` in effect at its place in the source. */
  unicodeSkip: number;
}

/** A paragraph but for its runs and the form of its RTF: two that differ only in runs share it. */
function shapeOf(paragraph: RichParagraph): string {
  const { content: _, form: __, ...rest } = paragraph;
  return canonical(rest);
}

/** What any pairing scores, so that paragraphs that share no words still pair. */
const PAIRED = 1e-6;

/**
 * The source paragraph each of the document's paragraphs that kept no source paragraph stands
 * in for: one between the same kept paragraphs, in order, that differs only in its runs, the
 * pairing that shares the most words. Where more than 250,000 pairs lie between two kept
 * paragraphs, each pairs with the one at its place, if the two differ only in their runs.
 */
export function pairChanged(
  source: RichParagraph[],
  document: RichParagraph[],
  matched: (number | undefined)[],
): Map<number, number> {
  const pairs = new Map<number, number>();
  const isKept = new Set(matched);
  const changed = [
    ...source.filter((_, index) => !isKept.has(index)),
    ...document.filter((_, index) => matched[index] === undefined),
  ];
  const texts = changed.map(({ content }) => content.map(({ text }) => text).join(''));
  const words = wordSets(texts);
  const wordsIn = new Map(changed.map((paragraph, index) => [paragraph, words[index]!]));
  /** What the library pairs a paragraph by: its shape, and its words. */
  const looks = (paragraph: RichParagraph) => ({
    shape: shapeOf(paragraph),
    words: wordsIn.get(paragraph)!,
  });
  let low = 0;
  let first = 0;
  for (let at = 0; at <= document.length; at += 1) {
    const kept = at < document.length ? matched[at] : source.length;
    if (kept === undefined) {
      continue;
    }
    const was = source.slice(low, kept).map(looks);
    const now = document.slice(first, at).map(looks);
    const score = (i: number, j: number) =>
      was[i]!.shape === now[j]!.shape ? PAIRED + likeness(was[i]!.words, now[j]!.words) : undefined;
    for (const [i, j] of bestPairs(was.length, now.length, score)) {
      pairs.set(first + j, low + i);
    }
    [low, first] = [kept + 1, at + 1];
  }
  return pairs;
}

/** A place in the source's RTF: a token, and how far into its RTF. */
interface At {
  token: number;
  offset: number;
}

/** One character's RTF, with the fallback after it, and the `\uc` in effect there. */
interface Slot {
  start: At;
  end: At;
  unicodeSkip: number;
}

/** What RTF replaces the source's from `start` to `end`. */
interface Replacement {
  start: At;
  end: At;
  rtf: string;
}

/** The characters RTF reads in text: every one but a new line, and a stray brace. */
const readIndexes = (text: string) =>
  text.split('').flatMap((char, index) => (/[\r\n}]/.test(char) ? [] : [index]));

/**
 * Each run's characters' RTF, in the paragraph's tokens. A character read from anything but
 * text, such as `\u` or a group, has that whole token for its RTF.
 */
function slotsOf(tokens: RtfToken[], places: TextPlace[], runs: number): Slot[][] {
  const slots: Slot[][] = Array.from({ length: runs }, () => []);
  let last: Slot | undefined;
  for (const { token, run, from, to, skipped, unicodeSkip } of places) {
    const held = tokens[token]!;
    const length = writeRtfSyntax([held]).length;
    const reads = held.kind === 'text' ? readIndexes(held.text) : [];
    if (skipped > 0 && last) {
      last.end = { token, offset: held.kind === 'text' ? reads[skipped - 1]! + 1 : length };
    }
    for (let at = 0; at < to - from; at += 1) {
      const index = reads[skipped + at];
      const start = { token, offset: index ?? 0 };
      last = {
        start,
        end: { token, offset: index === undefined ? length : index + 1 },
        unicodeSkip,
      };
      slots[run]!.push(last);
    }
  }
  return slots;
}

/** Where a paragraph's text changed: `start` to `end` of the source's, and what stands there now. */
type Stretch = WordHunk;

/** One character of a paragraph's text, and the run it is in. */
interface Character {
  char: string;
  run: number;
}

const charactersOf = (runs: Run[]): Character[] =>
  runs.flatMap(({ text }, run) => text.split('').map((char) => ({ char, run })));

/** The words of each run, with the spaces and punctuation between them. */
export type RunWords = ReadonlyMap<Run, string[]>;

/** The words of runs, cut at once for every paragraph of a document that `retext` writes. */
export function wordsOfRuns(runs: readonly Run[]): RunWords {
  const words = textTokens(runs.map(({ text }) => text));
  return new Map(runs.map((run, index) => [run, words[index]!]));
}

/** A paragraph's text as its words, each with the run it is in. */
const wordsOf = (runs: Run[], words: RunWords) =>
  runs.flatMap((each, run) => words.get(each)!.map((word) => ({ word, run })));

type Word = ReturnType<typeof wordsOf>[number];

/**
 * Each run's formatting as a number, the same for two runs of either version exactly when their
 * formatting is the same. So a comparison of two runs' formatting compares two numbers.
 */
function lookClasses(was: Run[], now: Run[]): [number[], number[]] {
  const formats: CharacterFormat[] = [];
  const classOf = ({ format }: Run) => {
    const known = formats.findIndex((each) => same(each, format));
    return known >= 0 ? known : formats.push(format) - 1;
  };
  return [was.map(classOf), now.map(classOf)];
}

/**
 * Where a paragraph's runs changed, word by word, each stretch with the characters either side
 * that read the same left out, as offsets into its text.
 */
function stretches(was: Run[], now: Run[], words: RunWords): Stretch[] {
  const [wasLooks, nowLooks] = lookClasses(was, now);
  const sameFormat = (a: number, b: number) => wasLooks[a] === nowLooks[b];
  const sameWord = (a: Word, b: Word) => a.word === b.word && sameFormat(a.run, b.run);
  const [wasCharacters, nowCharacters] = [charactersOf(was), charactersOf(now)];
  const sameAt = (at: number, nowAt: number) => {
    const [a, b] = [wasCharacters[at]!, nowCharacters[nowAt]!];
    return a.char === b.char && sameFormat(a.run, b.run);
  };
  const found = changedStretches(
    wordsOf(was, words),
    wordsOf(now, words),
    ({ word }) => word.length,
    sameWord,
  );
  return found.map(({ start, end, nowStart, nowEnd }) => {
    for (; start < end && nowStart < nowEnd && sameAt(start, nowStart); start += 1) {
      nowStart += 1;
    }
    for (; end > start && nowEnd > nowStart && sameAt(end - 1, nowEnd - 1); end -= 1) {
      nowEnd -= 1;
    }
    return { start, end, nowStart, nowEnd };
  });
}

/** The runs of a paragraph's text from `start` to `end`. */
function runsBetween(runs: Run[], start: number, end: number): Run[] {
  let at = 0;
  return runs.flatMap(({ text, format }) => {
    const from = Math.max(start - at, 0);
    const to = Math.min(end - at, text.length);
    at += text.length;
    return from < to ? [{ text: text.slice(from, to), format }] : [];
  });
}

/**
 * Runs as RTF, where `before` is in effect, and the words that put `after` in effect after them:
 * nothing when a run is a picture or in a field, which are groups of their own.
 */
function writtenRuns(
  runs: Run[],
  [before, after]: [Formatting, Formatting],
  tables: Tables,
): string | undefined {
  const { unicodeSkip } = before;
  let rtf = '';
  let character = before.character;
  const change = (to: Formatting) => changeFormatting({ character, unicodeSkip }, to, tables);
  for (const { text, format } of runs) {
    if (format.picture || format.field !== undefined) {
      return undefined;
    }
    const { charset } = inFace(format, tables.faces).font ?? {};
    rtf += change({ character: format, unicodeSkip }) + escapedFor(text, unicodeSkip, charset);
    character = format;
  }
  return rtf + change(after);
}

/**
 * A source paragraph: its tokens, those that give its text, each character's RTF and run, and
 * where its RTF writes its end mark, with that mark's formatting, when it has one.
 */
interface Held {
  tokens: RtfToken[];
  reading: Set<number>;
  runs: Run[];
  slots: Slot[];
  runOf: number[];
  mark?: { start: At; format: CharacterFormat };
}

/** Whether the source's RTF from `start` to `end` is all in tokens that give its text. */
function textOnly({ tokens, reading }: Held, start: At, end: At): boolean {
  for (let token = start.token; token <= end.token; token += 1) {
    if (tokens[token]!.kind === 'group' || !reading.has(token)) {
      return false;
    }
  }
  return true;
}

/**
 * Whether the source's tokens between those of `start` and `end` only set formatting, and the
 * formatting either side is that of the text there, as it is not after or in a group.
 */
function wordsOnly({ tokens }: Held, start: At, end: At): boolean {
  if (tokens[start.token]!.kind === 'group' || tokens[end.token]!.kind === 'group') {
    return false;
  }
  // Nothing between two characters' RTF reads text: what is there is words, or spaces and lines.
  return tokens
    .slice(start.token + 1, end.token)
    .every(({ kind }) => kind === 'control' || kind === 'text');
}

/**
 * The RTF that stands where a stretch of the source's text changed: nothing where the source
 * has no text there, or a changed character's RTF is not all text, as a picture's is not. A
 * stretch whose formatting changed where it starts or ends one of the source's runs takes the
 * words that format that run with it, and sets them anew.
 */
function replaced(held: Held, stretch: Stretch, now: Run[], tables: Tables) {
  const { start, end, nowStart, nowEnd } = stretch;
  const { runs, slots, runOf } = held;
  const formattingAt = (index: number, { unicodeSkip }: Slot): Formatting => ({
    character: runs[runOf[index]!]!.format,
    unicodeSkip,
  });
  const put = start < end;
  // Text put in, and none taken out, goes after the character before it, or before the first.
  const first = put ? start : Math.max(start - 1, 0);
  const last = put ? end - 1 : first;
  const [from, to] = [slots[first], slots[last]];
  if (!from || !to) {
    return undefined;
  }
  let at = put || start === 0 ? from.start : from.end;
  let after = put ? to.end : at;
  if (!textOnly(held, at, after)) {
    return undefined;
  }
  const formats = [formattingAt(first, from), formattingAt(last, to)] as [Formatting, Formatting];
  const written = runsBetween(now, nowStart, nowEnd);
  // Where the formatting either end changed, as the source's own words would set it.
  const changes = (run: Run | undefined, index: number) =>
    put && run !== undefined && !same(run.format, runs[runOf[index]!]!.format);
  const before = changes(written[0], start) && runOf[start - 1] !== runOf[start];
  const previous = before ? slots[start - 1] : undefined;
  if (previous && wordsOnly(held, previous.end, at)) {
    at = previous.end;
    formats[0] = formattingAt(start - 1, previous);
  }
  const afterward = changes(written.at(-1), end - 1) && runOf[end] !== runOf[end - 1];
  // After the paragraph's last text, the next thing that takes formatting is its end mark.
  const following = slots[end];
  const next = following
    ? { start: following.start, format: formattingAt(end, following) }
    : held.mark && {
        start: held.mark.start,
        format: { character: held.mark.format, unicodeSkip: to.unicodeSkip },
      };
  if (afterward && next && wordsOnly(held, after, next.start)) {
    after = next.start;
    formats[1] = next.format;
  }
  const rtf = writtenRuns(written, formats, tables);
  return rtf === undefined ? undefined : { start: at, end: after, rtf };
}

/** A source paragraph, what it is now, and the words of the runs of both. */
interface ChangedRuns {
  was: RichParagraph;
  now: RichParagraph;
  words: RunWords;
}

/**
 * Where a paragraph's runs changed, and the RTF that stands there now: nothing where the library
 * cannot know any stretch's.
 */
function replacements(
  tokens: RtfToken[],
  last: number,
  places: TextPlace[],
  { was, now, words }: ChangedRuns,
  tables: Tables,
): Replacement[] | undefined {
  const held: Held = {
    tokens,
    reading: new Set(places.map(({ token }) => token)),
    runs: was.content,
    // Every character has its RTF: a picture's, or a field's, is its group.
    slots: slotsOf(tokens, places, was.content.length).flat(),
    runOf: charactersOf(was.content).map(({ run }) => run),
  };
  // A paragraph's RTF ends with its mark, the token before the cut after it.
  if (was.end.kind !== 'document') {
    held.mark = { start: { token: last - 1, offset: 0 }, format: was.end.format };
  }
  const found: Replacement[] = [];
  for (const stretch of stretches(was.content, now.content, words)) {
    const replacement = replaced(held, stretch, now.content, tables);
    if (!replacement) {
      return undefined;
    }
    found.push(replacement);
  }
  return found;
}

/**
 * Text as RTF, in a font of `charset`, where `\uc` is `skip`: each `\u` with as many fallback
 * characters after it.
 */
const escapedFor = (text: string, skip: number, charset?: number) =>
  text
    .split('')
    .map(
      (unit) =>
        escapeText(unit, 'none', charset) + (needsUnicode(unit, charset) ? '?'.repeat(skip) : ''),
    )
    .join('');

/**
 * The source's RTF for a paragraph, from token `from` to `to`, with only its changed runs' text
 * and formatting changed to the document's: nothing when what changed is not in the paragraph's
 * own text, but in a group, or between words that set formatting.
 */
export function retext(
  tokens: RtfToken[],
  { from, to }: { from: number; to: number },
  places: TextPlace[],
  changed: ChangedRuns,
  tables: Tables,
): RtfToken[] | undefined {
  const found = replacements(tokens, to, places, changed, tables);
  if (!found) {
    return undefined;
  }
  const serial = (token: number) => (token < to ? writeRtfSyntax([tokens[token]!]) : '');
  const between = (start: At, end: At) => {
    if (start.token === end.token) {
      return serial(start.token).slice(start.offset, end.offset);
    }
    let rtf = serial(start.token).slice(start.offset);
    for (let token = start.token + 1; token < end.token; token += 1) {
      rtf += serial(token);
    }
    return rtf + serial(end.token).slice(0, end.offset);
  };
  let rtf = '';
  let cursor: At = { token: from, offset: 0 };
  for (const { start, end, rtf: written } of found) {
    rtf += between(cursor, start);
    const following = written || between(end, { token: end.token + 2, offset: 0 });
    // A word with no space after it would run on into a letter, digit, hyphen or space.
    const word = writtenWordEnd(tokens, start);
    rtf += word && /^[\w -]/.test(following) ? ` ${written}` : written;
    cursor = end;
  }
  return readRtfSyntax(rtf + between(cursor, { token: to, offset: 0 }));
}

/** Whether the RTF before `at` ends with a control word written with no space after it. */
function writtenWordEnd(tokens: RtfToken[], at: At): boolean {
  const token = at.offset > 0 ? tokens[at.token]! : tokens[at.token - 1]!;
  const whole = at.offset === 0 || at.offset === writeRtfSyntax([token]).length;
  return whole && token.kind === 'control' && !token.space;
}
