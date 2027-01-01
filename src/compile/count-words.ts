/**
 * The words of a text, as Scrivener 3.5.2 counts them: a hyphen, a colon, a period, a comma or an
 * apostrophe between two letters or digits parts no word, so `4:00` and `well-known` are one word each.
 */

/** Text with no space or mark in it: letters, digits, the accents on them, and underscores. */
const RUN = String.raw`[\p{L}\p{M}\p{N}_]+`;

/** A mark that joins the text on both sides of it into one word. */
const JOINER = String.raw`[-'‘’‐‑·‧.,:;@\u00ad]`;

const WORDS = new RegExp(`${RUN}(?:${JOINER}${RUN})*`, 'gu');

/**
 * A mark that joins two texts and that no sample shows: every one but a hyphen, as in `sitting-5`, and a
 * colon between digits, as in `4:00`.
 */
const UNSEEN =
  /(?<=[\p{L}\p{M}\p{N}_])(?:['‘’‐‑·‧.,;@\u00ad]|(?<!\p{N}):|:(?!\p{N}))(?=[\p{L}\p{M}\p{N}_])/u;

/** Whether a text has words that a mark joins, where no sample shows that it does. */
export const joinsUnseen = (text: string): boolean => UNSEEN.test(text);

/** A script that writes no space between its words. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * How many words a text has.
 *
 * @param text - The text.
 * @param language - The language whose rules part the words of a script with no spaces.
 */
export function wordsIn(text: string, language: string): number {
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  let words = 0;
  for (const [word] of text.matchAll(WORDS)) {
    words += UNSPACED.test(word)
      ? [...segmenter.segment(word)].filter(({ isWordLike }) => isWordLike).length
      : 1;
  }
  return words;
}
