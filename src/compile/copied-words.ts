/**
 * The words of a tool after Write in text that a person moved or copied. A stretch that reads as a
 * tool wrote it, beside the same words, came from there, so it takes Write's words.
 */
import type { WordHunk } from '../compare/align.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { sharePairs, wordLists } from './word-merge.ts';

/** A stretch that a tool changed, with the words beside it in its block. */
export interface ToolStretch {
  /** The words as the tool wrote them. */
  text: string;
  /** Write's words there. */
  written: string;
  /** What stands before it in its block, back to a word. */
  before: string;
  /** What stands after it in its block, up to a word. */
  after: string;
  /** The words of its block. */
  near: string[][];
  /** Its words that the person took out of their place. */
  gone: string[];
}

/** The last and the first word of a text, and the last two and the first two. */
const LAST_WORD = /[\p{L}\p{N}]+[^\p{L}\p{N}]*$/u;
const FIRST_WORD = /^[^\p{L}\p{N}]*[\p{L}\p{N}]+/u;
const LAST_TWO = /(?:[\p{L}\p{N}]+[^\p{L}\p{N}]+)?[\p{L}\p{N}]+[^\p{L}\p{N}]*$/u;
const FIRST_TWO = /^[^\p{L}\p{N}]*[\p{L}\p{N}]+(?:[^\p{L}\p{N}]+[\p{L}\p{N}]+)?/u;
const WORD = /[\p{L}\p{N}]/u;
const NOT_WORDS = /[^\p{L}\p{N}]+/gu;
const SPACE_ONLY = /^\s*$/;

/** The base and Write's text, with the changes from the base to the file and to Write's text. */
interface Changed {
  piped: string;
  written: string;
  own: readonly WordHunk[];
  tool: readonly WordHunk[];
}

/** The stretches of a file that the tools changed, by the base's blocks. */
export function toolStretches(
  { piped, written, own, tool }: Changed,
  blocks: readonly BlockPlace[],
): ToolStretch[] {
  return tool.flatMap(({ start, end, nowStart, nowEnd }) => {
    const [text, was] = [piped.slice(start, end), written.slice(nowStart, nowEnd)];
    const isWritten =
      WORD.test(text) && text.replaceAll(NOT_WORDS, '') === was.replaceAll(NOT_WORDS, '');
    if (isWritten || (SPACE_ONLY.test(text) && SPACE_ONLY.test(was))) {
      return [];
    }
    const block = blocks.find((each) => each.start <= start && end <= each.end) ?? { start, end };
    // A mark or a gap alone says little of where it is from, so it takes two words beside it.
    const [last, first] = WORD.test(text) ? [LAST_WORD, FIRST_WORD] : [LAST_TWO, FIRST_TWO];
    return [
      {
        text,
        written: was,
        before: last.exec(piped.slice(block.start, start))?.[0] ?? '',
        after: first.exec(piped.slice(end, block.end))?.[0] ?? '',
        near: wordLists([piped.slice(block.start, block.end)]),
        gone: wordLists(
          own.map((hunk) => piped.slice(Math.max(hunk.start, start), Math.min(hunk.end, end))),
        ).flat(),
      },
    ];
  });
}

/** Whether the letters on both sides of a place in a text are of one word. */
const inWord = (text: string, at: number) =>
  WORD.test(text.charAt(at - 1)) && WORD.test(text.charAt(at));

/** Where a text has the words of a stretch that a tool changed, beside the words of its block. */
function foundIn(text: string, stretch: ToolStretch): BlockPlace[] {
  const { before, after } = stretch;
  const sole = stretch.text.trim();
  const isWhole = (wordLists([sole])[0]?.length ?? 0) > 1;
  const looked = isWhole ? sole : stretch.text;
  const from = looked === '' ? `${before}${after}` : looked;
  const places: BlockPlace[] = [];
  if (from === '' || (looked === '' && (before === '' || after === ''))) {
    return places;
  }
  for (let at = text.indexOf(from); at >= 0; at = text.indexOf(from, at + 1)) {
    const start = looked === '' ? at + before.length : at;
    const end = start + looked.length;
    const isBeside =
      isWhole ||
      looked === '' ||
      (before !== '' && text.slice(0, start).endsWith(before)) ||
      (after !== '' && text.startsWith(after, end));
    const edges = looked === '' ? [at, at + from.length] : [start, end];
    if (isBeside && !edges.some((edge) => inWord(text, edge))) {
      places.push({ start, end });
    }
  }
  return places;
}

/** Text that a person put in, with Write's words in place of a tool's. */
export interface OwnWords {
  text: string;
  /** A tool's words that the text may hold, where the words beside them changed too. */
  tool?: string;
}

/** Puts Write's words into text that a person put in, where it reads as a tool wrote it. */
export function withoutToolWords(text: string, stretches: readonly ToolStretch[]): OwnWords {
  if (!WORD.test(text)) {
    return { text };
  }
  const put: (BlockPlace & { written: string })[] = [];
  for (const stretch of stretches) {
    for (const place of foundIn(text, stretch)) {
      if (!put.some(({ start, end }) => start < place.end && place.start < end)) {
        put.push({ ...place, written: stretch.written });
      }
    }
  }
  let done = text;
  let rest = text;
  for (const { start, end, written } of put.toSorted((one, other) => other.start - one.start)) {
    done = `${done.slice(0, start)}${written}${done.slice(end)}`;
    rest = `${rest.slice(0, start)}\n${rest.slice(end)}`;
  }
  const words = wordLists([text]);
  const left = new Set(wordLists([rest]).flat());
  const may = stretches.find(
    (stretch) =>
      stretch.gone.some((word) => left.has(word)) ||
      (sharePairs(stretch.near, words) &&
        wordLists([stretch.text])
          .flat()
          .some((word) => left.has(word))),
  );
  return may === undefined ? { text: done } : { text: done, tool: may.text.trim() };
}
