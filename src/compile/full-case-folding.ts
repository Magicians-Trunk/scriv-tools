/**
 * Unicode's full case foldings: each character whose folded form is more than one character, as
 * ICU matches a literal string that ignores case (ICU User Guide, Regular Expressions, Case
 * Insensitive Matching). The table holds the F lines of CaseFolding.txt in Unicode 17, which are
 * the same from Unicode 15.1 on. It matches the ICU of macOS, which Scrivener uses, so it leaves
 * out U+1DF95, which Unicode 18 adds.
 */
import { literal } from './icu-escapes.ts';

/** Each character, and its folded form, as code points. */
const FULL_FOLDINGS: [char: number, folded: number[]][] = [
  [0x00df, [0x0073, 0x0073]],
  [0x0130, [0x0069, 0x0307]],
  [0x0149, [0x02bc, 0x006e]],
  [0x01f0, [0x006a, 0x030c]],
  [0x0390, [0x03b9, 0x0308, 0x0301]],
  [0x03b0, [0x03c5, 0x0308, 0x0301]],
  [0x0587, [0x0565, 0x0582]],
  [0x1e96, [0x0068, 0x0331]],
  [0x1e97, [0x0074, 0x0308]],
  [0x1e98, [0x0077, 0x030a]],
  [0x1e99, [0x0079, 0x030a]],
  [0x1e9a, [0x0061, 0x02be]],
  [0x1e9e, [0x0073, 0x0073]],
  [0x1f50, [0x03c5, 0x0313]],
  [0x1f52, [0x03c5, 0x0313, 0x0300]],
  [0x1f54, [0x03c5, 0x0313, 0x0301]],
  [0x1f56, [0x03c5, 0x0313, 0x0342]],
  [0x1f80, [0x1f00, 0x03b9]],
  [0x1f81, [0x1f01, 0x03b9]],
  [0x1f82, [0x1f02, 0x03b9]],
  [0x1f83, [0x1f03, 0x03b9]],
  [0x1f84, [0x1f04, 0x03b9]],
  [0x1f85, [0x1f05, 0x03b9]],
  [0x1f86, [0x1f06, 0x03b9]],
  [0x1f87, [0x1f07, 0x03b9]],
  [0x1f88, [0x1f00, 0x03b9]],
  [0x1f89, [0x1f01, 0x03b9]],
  [0x1f8a, [0x1f02, 0x03b9]],
  [0x1f8b, [0x1f03, 0x03b9]],
  [0x1f8c, [0x1f04, 0x03b9]],
  [0x1f8d, [0x1f05, 0x03b9]],
  [0x1f8e, [0x1f06, 0x03b9]],
  [0x1f8f, [0x1f07, 0x03b9]],
  [0x1f90, [0x1f20, 0x03b9]],
  [0x1f91, [0x1f21, 0x03b9]],
  [0x1f92, [0x1f22, 0x03b9]],
  [0x1f93, [0x1f23, 0x03b9]],
  [0x1f94, [0x1f24, 0x03b9]],
  [0x1f95, [0x1f25, 0x03b9]],
  [0x1f96, [0x1f26, 0x03b9]],
  [0x1f97, [0x1f27, 0x03b9]],
  [0x1f98, [0x1f20, 0x03b9]],
  [0x1f99, [0x1f21, 0x03b9]],
  [0x1f9a, [0x1f22, 0x03b9]],
  [0x1f9b, [0x1f23, 0x03b9]],
  [0x1f9c, [0x1f24, 0x03b9]],
  [0x1f9d, [0x1f25, 0x03b9]],
  [0x1f9e, [0x1f26, 0x03b9]],
  [0x1f9f, [0x1f27, 0x03b9]],
  [0x1fa0, [0x1f60, 0x03b9]],
  [0x1fa1, [0x1f61, 0x03b9]],
  [0x1fa2, [0x1f62, 0x03b9]],
  [0x1fa3, [0x1f63, 0x03b9]],
  [0x1fa4, [0x1f64, 0x03b9]],
  [0x1fa5, [0x1f65, 0x03b9]],
  [0x1fa6, [0x1f66, 0x03b9]],
  [0x1fa7, [0x1f67, 0x03b9]],
  [0x1fa8, [0x1f60, 0x03b9]],
  [0x1fa9, [0x1f61, 0x03b9]],
  [0x1faa, [0x1f62, 0x03b9]],
  [0x1fab, [0x1f63, 0x03b9]],
  [0x1fac, [0x1f64, 0x03b9]],
  [0x1fad, [0x1f65, 0x03b9]],
  [0x1fae, [0x1f66, 0x03b9]],
  [0x1faf, [0x1f67, 0x03b9]],
  [0x1fb2, [0x1f70, 0x03b9]],
  [0x1fb3, [0x03b1, 0x03b9]],
  [0x1fb4, [0x03ac, 0x03b9]],
  [0x1fb6, [0x03b1, 0x0342]],
  [0x1fb7, [0x03b1, 0x0342, 0x03b9]],
  [0x1fbc, [0x03b1, 0x03b9]],
  [0x1fc2, [0x1f74, 0x03b9]],
  [0x1fc3, [0x03b7, 0x03b9]],
  [0x1fc4, [0x03ae, 0x03b9]],
  [0x1fc6, [0x03b7, 0x0342]],
  [0x1fc7, [0x03b7, 0x0342, 0x03b9]],
  [0x1fcc, [0x03b7, 0x03b9]],
  [0x1fd2, [0x03b9, 0x0308, 0x0300]],
  [0x1fd3, [0x03b9, 0x0308, 0x0301]],
  [0x1fd6, [0x03b9, 0x0342]],
  [0x1fd7, [0x03b9, 0x0308, 0x0342]],
  [0x1fe2, [0x03c5, 0x0308, 0x0300]],
  [0x1fe3, [0x03c5, 0x0308, 0x0301]],
  [0x1fe4, [0x03c1, 0x0313]],
  [0x1fe6, [0x03c5, 0x0342]],
  [0x1fe7, [0x03c5, 0x0308, 0x0342]],
  [0x1ff2, [0x1f7c, 0x03b9]],
  [0x1ff3, [0x03c9, 0x03b9]],
  [0x1ff4, [0x03ce, 0x03b9]],
  [0x1ff6, [0x03c9, 0x0342]],
  [0x1ff7, [0x03c9, 0x0342, 0x03b9]],
  [0x1ffc, [0x03c9, 0x03b9]],
  [0xfb00, [0x0066, 0x0066]],
  [0xfb01, [0x0066, 0x0069]],
  [0xfb02, [0x0066, 0x006c]],
  [0xfb03, [0x0066, 0x0066, 0x0069]],
  [0xfb04, [0x0066, 0x0066, 0x006c]],
  [0xfb05, [0x0073, 0x0074]],
  [0xfb06, [0x0073, 0x0074]],
  [0xfb13, [0x0574, 0x0576]],
  [0xfb14, [0x0574, 0x0565]],
  [0xfb15, [0x0574, 0x056b]],
  [0xfb16, [0x057e, 0x0576]],
  [0xfb17, [0x0574, 0x056d]],
];

/** Each character's folded form. */
const FOLDED = new Map(FULL_FOLDINGS);

/** A character whose folded form is more than one character, such as `ß`. */
export const LONG_FOLDING = new RegExp(
  `[${FULL_FOLDINGS.map(([char]) => literal(char)).join('')}]`,
  'v',
);

const TABLE = [...new Set(FULL_FOLDINGS.flatMap(([char, folded]) => [char, ...folded]))];

/**
 * Each character of the table, folded or not, that is the same character in no other case. An
 * example is `ŉ`, whose folded form is two characters and which no single character matches.
 */
export const ONE_CASE_FOLDINGS = TABLE.filter((char) => !hasOtherCase(char))
  .map((char) => String.fromCodePoint(char))
  .join('');

/** Whether another character folds, one character at a time, to the same character. */
function hasOtherCase(char: number): boolean {
  const text = String.fromCodePoint(char);
  const others = [
    text.toLowerCase(),
    text.toUpperCase(),
    ...TABLE.map((at) => String.fromCodePoint(at)),
  ];
  const same = new RegExp(`^${literal(char)}$`, 'iv');
  return others.some((other) => other !== text && same.test(other));
}

/** The characters of each folded form, by that form, so one class matches them all. */
const BY_FOLDED_FORM = [
  ...Map.groupBy(FULL_FOLDINGS, ([, folded]) => folded.join(' ')).values(),
].map((entries) => ({ form: entries[0]![1], chars: entries.map(([char]) => char) }));

/** Where one character of the text, whose folded form is longer, can stand in the folded string. */
interface Span {
  start: number;
  end: number;
  /** The characters that fold to that stretch, as one class. */
  chars: string;
}

const singleFolds = new Map<number, RegExp>();

/** Whether one character folds, one character at a time, to the folded character `folded`. */
function foldsTo(char: number, folded: number): boolean {
  let pattern = singleFolds.get(char);
  if (!pattern) {
    pattern = new RegExp(`^${literal(char)}$`, 'iv');
    singleFolds.set(char, pattern);
  }
  return pattern.test(String.fromCodePoint(folded));
}

/** Each place in a folded string where a character with a longer folded form can stand. */
function spansOf(folded: number[]): Span[] {
  return BY_FOLDED_FORM.flatMap(({ form, chars }) =>
    folded.flatMap((_, start) => {
      const fits = form.every((char, index) => {
        const at = folded[start + index];
        return at !== undefined && foldsTo(at, char);
      });
      const end = start + form.length;
      return fits ? [{ start, end, chars: `[${chars.map(literal).join('')}]` }] : [];
    }),
  );
}

/** Writes one character of a pattern. */
type WriteChar = (char: number) => string;

/**
 * The pattern for the folded string from `from` to `to`. Each match either passes the middle of
 * the stretch, or holds one character that spans it, so the pattern grows with the square of the
 * stretch's length at most, never doubling for each place a form can start.
 */
function between(
  folded: number[],
  spans: Span[],
  from: number,
  to: number,
  one: WriteChar,
): string {
  if (to - from <= 1) {
    return to === from ? '' : one(folded[from]!);
  }
  const middle = Math.floor((from + to) / 2);
  const through =
    between(folded, spans, from, middle, one) + between(folded, spans, middle, to, one);
  const over = spans
    .filter(({ start, end }) => from <= start && start < middle && middle < end && end <= to)
    .map(({ start, end, chars }) => {
      return (
        between(folded, spans, from, start, one) + chars + between(folded, spans, end, to, one)
      );
    });
  return over.length === 0 ? through : `(?:${[through, ...over].join('|')})`;
}

/**
 * The JavaScript that matches what ICU matches with a literal string that
 * ignores case: any text with the same full case folding. A character of the text whose folded
 * form is more than one character matches only all of that form, never part of it. The string is
 * cut at each place that no such character can span, and each part is matched on its own.
 *
 * @param chars - The literal string's characters, as code points.
 * @param one - Writes a character of the folded string, in each of its cases. By default it writes
 *   the character alone, for the `iv` flags.
 * @returns The pattern, one group for each part with more than one way to match.
 */
export function fullyFolded(chars: number[], one: WriteChar = literal): string {
  const folded = chars.flatMap((char) => FOLDED.get(char) ?? [char]);
  const spans = spansOf(folded);
  let source = '';
  let part = 0;
  for (let at = 1; at <= folded.length; at += 1) {
    if (spans.some(({ start, end }) => start < at && at < end)) {
      continue;
    }
    source += between(folded, spans, part, at, one);
    part = at;
  }
  return source;
}
