/**
 * A file without its soft wraps, as the ingest of a new file joins them. The compile's own line ends
 * stay, so a paragraph that is only wrapped again reads as Write wrote it.
 */
import { alignParagraphs, alignWords } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import type { SoftWrap } from './soft-wraps.ts';
import { paragraphWraps, withWrapsJoined } from './soft-wraps.ts';
import { wrapReading } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { classifyFile } from './classify-folder.ts';
import { lostWordsIn } from './held-losses.ts';
import { fileTree } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { formWords } from './written-forms.ts';

/** A file's text without its soft wraps. */
export interface TakenWraps {
  /** The text with each wrap joined. */
  text: string;
  /** The file with its wraps, but for those of a paragraph as Write wrote it, or at spaces of Write's. */
  spaced: string;
  /** Each line of the file that joins the line before it, from 1. */
  lines: readonly number[];
  /** Its paragraphs and headings, in order, where some of its lines are wrapped. */
  paragraphs: readonly JoinedParagraph[];
}

/** A paragraph as the file has it, and without its soft wraps, with each line that joins. */
export interface JoinedParagraph {
  /** The paragraph as the file has it, with its wraps. */
  raw: string;
  /** The paragraph with its wraps joined. */
  text: string;
  /** Each line of the file that joins the line before it, from 1. */
  lines: readonly number[];
}

/** A paragraph of a file, with its soft wraps, and how it reads with them joined. */
interface WrappedText {
  start: number;
  raw: string;
  wraps: SoftWrap[];
  joined: string;
}

/** Two lines with no empty line between them, which a file with a wrap has. */
const LINES_BESIDE = /[^\n]\n[^\n]/;

/** The paragraphs and headings of a file, in order. */
function wrappedTexts({ reading, writing }: HeldReading, file: string, text: string) {
  const from = frontMatter(text).end;
  const { constructs } = classifyFile(reading, file, text, { notesAnywhere: true });
  const read = wrapReading(text, from, constructs, writing);
  return paragraphWraps(read, fileTree(file, read.body, [], lostWordsIn(constructs, from))).map(
    ({ start, end, wraps }): WrappedText => {
      const raw = text.slice(start, end);
      return { start, raw, wraps, joined: withWrapsJoined(raw, start, wraps) };
    },
  );
}

/** A paragraph with a line feed for each soft wrap, and the wraps by the places of those. */
function withFeeds({ start, raw, wraps }: WrappedText) {
  const feeds = new Map<number, SoftWrap>();
  let shift = start;
  for (const wrap of wraps) {
    feeds.set(wrap.start - shift, wrap);
    shift += wrap.end - wrap.start - 1;
  }
  const text = withWrapsJoined(
    raw,
    start,
    wraps.map((wrap) => ({ ...wrap, joint: '\n' })),
  );
  return { text, feeds };
}

/** Where a place in the new text was in the old one, outside of each hunk. */
function placeBefore(hunks: readonly WordHunk[], at: number): number {
  const last = hunks.findLast(({ nowEnd }) => nowEnd <= at);
  return last === undefined ? at : last.end + at - last.nowEnd;
}

/** What stands in a paragraph for each of its soft wraps, by what Write wrote there. */
function jointsBy(now: WrappedText, was: WrappedText): string[] {
  const [one, other] = [withFeeds(was), withFeeds(now)];
  const hunks = alignWords(one.text, other.text);
  return [...other.feeds].map(([at, { joint }]) => {
    const hunk = hunks.find(({ nowStart, nowEnd }) => nowStart <= at && at < nowEnd);
    if (hunk === undefined) {
      const kept = one.feeds.get(placeBefore(hunks, at));
      return kept === undefined
        ? joint
        : was.raw.slice(kept.start - was.start, kept.end - was.start);
    }
    const wrote = one.text.slice(hunk.start, hunk.end);
    const isAlone = hunk.nowEnd - hunk.nowStart === 1;
    // A wrap can take the place of any spaces, so Write's own stand there again.
    return isAlone && /^[^\S\n]+$/.test(wrote) ? wrote : joint;
  });
}

/**
 * A file with each of its soft wraps joined. Where Write wrote a line end or spaces of its own at the
 * place of a wrap, those stand there.
 *
 * @param held - What the read of the two goes by.
 * @param file - The file's path, which names it in an error.
 * @param text - The file.
 * @param written - The file as Write wrote it, where it did.
 * @returns The text, and the lines that join. The text as it is, where no line joins.
 */
export function wrapsTaken(
  held: HeldReading,
  file: string,
  text: string,
  written?: string,
): TakenWraps {
  if (text === written || !LINES_BESIDE.test(text)) {
    return { text, spaced: text, lines: [], paragraphs: [] };
  }
  const now = wrappedTexts(held, file, text);
  const was = written === undefined ? [] : wrappedTexts(held, file, written);
  const pairs = new Map(
    alignParagraphs(
      was.map(({ joined }) => joined),
      now.map(({ joined }) => joined),
    ).map((pair) => [pair.now, pair.was]),
  );
  const paragraphs: JoinedParagraph[] = [];
  let [taken, spaced, from] = ['', '', 0];
  for (const [at, paragraph] of now.entries()) {
    const { start, raw, wraps, joined } = paragraph;
    const pair = pairs.get(at);
    const old = pair === undefined ? was.find((each) => each.joined === joined) : was[pair];
    const joints = old && wraps.length > 0 ? jointsBy(paragraph, old) : [];
    const own = wraps.map((wrap, nth) => ({ ...wrap, joint: joints[nth] ?? wrap.joint }));
    const lines = own
      .filter(({ joint }) => !joint.includes('\n'))
      .map(({ end }) => text.slice(0, end).split('\n').length);
    const whole = withWrapsJoined(raw, start, own);
    paragraphs.push({ raw, text: whole, lines });
    const atSpaces = own.filter(
      ({ joint }, nth) => joint !== wraps[nth]!.joint && !joint.includes('\n'),
    );
    const isAsWritten = old?.raw.trimEnd() === whole.trimEnd();
    const between = text.slice(from, start);
    taken += between + whole;
    spaced += between + (isAsWritten ? whole : withWrapsJoined(raw, start, atSpaces));
    from = start + raw.length;
  }
  return {
    text: taken + text.slice(from),
    spaced: spaced + text.slice(from),
    lines: paragraphs.flatMap(({ lines }) => lines),
    paragraphs,
  };
}

/**
 * The lines of a file that join, but for those of a paragraph that a compile of the same text wraps in
 * the same way.
 *
 * @param now - The file.
 * @param compiled - The compile of its text without the wraps.
 */
export function linesWrapped(now: TakenWraps, compiled: TakenWraps): number[] {
  const wrapped = new Map(compiled.paragraphs.map(({ text, raw }) => [text, raw]));
  return now.paragraphs.flatMap(({ raw, text, lines }) => (wrapped.get(text) === raw ? [] : lines));
}

/** What to say of the lines of a file that join, or nothing with none. */
export const wrapWords = (lines: readonly number[]): string[] =>
  formWords({ wraps: lines }, { linesBefore: 0 });
