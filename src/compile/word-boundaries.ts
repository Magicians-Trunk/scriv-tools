/**
 * The word boundaries that ICU's `\b` and `\B` test with the flag `w`. ICU finds them with its
 * word break iterator for English (ICU, `RegexMatcher::isUWordBoundary` in `rematch.cpp`). It
 * follows UAX #29's word rules, and dictionaries for Thai, Lao, Khmer, Burmese, Chinese and
 * Japanese. JavaScript's `Intl.Segmenter` with the granularity `word` is that iterator. The ICU of
 * macOS differs from it in one way: it ends a word at a colon, where UAX #29 keeps letters on both
 * sides in one word. So the segmenter reads each colon as a character that no rule joins.
 *
 * A pattern cannot hold the dictionaries, so each text gets a test of its own. The test is the
 * text around each boundary, as little of it as tells the boundary apart from every place in the
 * text that is not one.
 */
import { UnreadablePattern } from './icu-cursor.ts';
import { TEXT_END, TEXT_START, literal } from './icu-escapes.ts';

const WORDS = new Intl.Segmenter('en', { granularity: 'word' });

/** The colons UAX #29 joins letters across, and the ICU of macOS does not. */
const COLONS = /[:﹕：]/g;

/** A character that no word rule joins, as long as each colon. */
const UNJOINED = '#';

/** A surrogate pair, its two halves in order. */
const SURROGATE_PAIR = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/;

/**
 * The most text the test reads on each side of a place. A text that repeats one stretch longer
 * than that would make a test that grows with the square of its length.
 */
const LONGEST_REACH = 256;

/**
 * A test for ICU's word boundaries in one text, for JavaScript's `v` flag. It holds at the start
 * and the end of the text, and at each place in it where a word starts or ends.
 *
 * @param text - The text the pattern searches.
 * @returns The test, a group that matches no text, for a pattern with no flag `i`.
 * @throws UnreadablePattern, where the same text stands further than the longest reach on each
 *   side of a boundary and of a place that is not one.
 */
export function wordBoundaryTest(text: string): string {
  const boundaries = new Set([0, text.length]);
  for (const { index } of WORDS.segment(text.replace(COLONS, UNJOINED))) {
    boundaries.add(index);
  }
  const tests = new Set<string>();
  let open = Array.from({ length: text.length + 1 }, (_, at) => at).filter(
    (at) => !insidePair(text, at),
  );
  // Each round doubles how much text it reads around the places that the text read so far shares
  // with a place of the other kind.
  for (let reach = 1; open.length > 0; reach *= 2) {
    if (reach > LONGEST_REACH) {
      throw new UnreadablePattern(
        `word boundaries with the flag w in a text that holds the same ${LONGEST_REACH} characters on each side of a boundary and of a place that is not one`,
      );
    }
    const around = new Map<number, string>();
    const kinds = new Map<string, Set<boolean>>();
    for (const at of open) {
      const test = surrounding(text, at, reach);
      around.set(at, test);
      kinds.set(test, (kinds.get(test) ?? new Set()).add(boundaries.has(at)));
    }
    for (const [test, kind] of kinds) {
      if (kind.size === 1 && kind.has(true)) {
        tests.add(test);
      }
    }
    open = open.filter((at) => kinds.get(around.get(at)!)!.size > 1);
  }
  return `(?:${[...tests].join('|')})`;
}

/**
 * The text up to `reach` characters before and after a place, as a test that holds only where
 * that text surrounds a place. Where the text starts or ends inside that reach, the test holds
 * only there.
 */
function surrounding(text: string, at: number, reach: number): string {
  let start = Math.max(0, at - reach);
  let end = Math.min(text.length, at + reach);
  if (insidePair(text, start)) {
    start -= 1;
  }
  if (insidePair(text, end)) {
    end += 1;
  }
  const before = `${start === 0 ? TEXT_START : ''}${written(text.slice(start, at))}`;
  const after = `${written(text.slice(at, end))}${end === text.length ? TEXT_END : ''}`;
  return `(?<=${before})(?=${after})`;
}

/** Whether a place falls between the two halves of a surrogate pair. */
function insidePair(text: string, at: number): boolean {
  return at > 0 && SURROGATE_PAIR.test(text.slice(at - 1, at + 1));
}

/** Text, as a pattern that matches only it. */
function written(text: string): string {
  return Array.from(text, (char) => literal(char.codePointAt(0)!)).join('');
}
