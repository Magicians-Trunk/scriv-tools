/**
 * The parts an ICU pattern reads into, and the JavaScript pattern they write. ICU reads literal
 * characters next to each other as one string, which matches by full case folding where it
 * ignores case (ICU User Guide, Regular Expressions, Case Insensitive Matching). A pattern whose
 * every part ignores case takes JavaScript's flag `i`. Any other pattern takes no flag, and each
 * part that ignores case names each case of its characters. A group with flags of its own,
 * `(?i:…)`, is no way to write one: V8 can lose the case of a set after such a group.
 */
import { UnreadablePattern } from './icu-cursor.ts';
import { literal } from './icu-escapes.ts';
import { caseClosed } from './case-closure.ts';
import { fullyFolded } from './full-case-folding.ts';

/** A group of the JavaScript pattern, where it opens, or a back reference to one. */
type Mark =
  | { opens: 'capture'; name?: string }
  | { opens: 'atomic'; atomic: number }
  | BackReference
  | { refers: 'atomic'; atomic: number };

/** A back reference, by its digits or by its name. */
export interface BackReference {
  refers: 'capture';
  to: string;
  named: boolean;
  ignoresCase: boolean;
  /** How many groups start before it. */
  groups: number;
  /** The groups, by ICU's numbers, that surely hold text there. */
  sure: ReadonlySet<number>;
}

/** A literal character, whether it ignores case there, and whether a quantifier repeats it. */
interface Char {
  char: number;
  ignoresCase: boolean;
  quantified?: boolean;
  /** Whether it starts a string of its own, as the one character of a set does. */
  startsString?: boolean;
}

/** A set of characters. */
export interface SetToken {
  /** The set, as the pattern writes it. */
  set: string;
  ignoresCase: boolean;
  /** Whether it has an operator, which JavaScript's flag `i` works out another way than ICU. */
  hasOperator: boolean;
  /** The set with each case of its characters, for a pattern with no flag `i`. */
  closed: () => string;
}

/**
 * ICU's `\b` or `\B` with the flag `w`, which tests for a boundary between words. Where the
 * boundaries fall depends on the whole text, so the test is made for each text the pattern searches.
 */
export interface WordBoundary {
  /** True for `\b`, which holds at a boundary, and false for `\B`, which holds elsewhere. */
  wordBoundary: boolean;
}

/**
 * JavaScript's own text that tests for combining marks. With the flag `i`, U+0345 is one letter with
 * `ι`, so such a test takes that letter for a mark.
 */
export interface MarkTest {
  marks: string;
}

export type Token = string | Mark | Char | SetToken | WordBoundary | MarkTest;

/** A pattern's source: JavaScript's own text, and the word boundary tests between. */
export type Source = (string | WordBoundary)[];

/** What the tokens of a pattern write. */
export interface Written {
  /** The pattern, for the `v` flag. */
  source: Source;
  /** For each of ICU's group numbers, 0 the whole match, JavaScript's number for that group. */
  groups: number[];
  /** The name of each of ICU's groups, by its number, where it has one. */
  names: (string | undefined)[];
  /** Whether the pattern needs the flag `i`. */
  ignoresCase: boolean;
  /** Whether a test for combining marks takes the letter `ι` for one, by the flag `i`. */
  mixesMarks: boolean;
}

const isMarkTest = (token: Token): token is MarkTest =>
  typeof token === 'object' && 'marks' in token;

/** Whether a token matches only the case that it is in, or a case that it says itself. */
function matchesCase(token: Token): boolean {
  if (typeof token === 'string') {
    return false;
  }
  if ('opens' in token || 'marks' in token) {
    return false;
  }
  if ('wordBoundary' in token) {
    return true;
  }
  if ('set' in token) {
    return token.hasOperator || (!token.ignoresCase && token.closed() !== token.set);
  }
  if ('char' in token) {
    const char = literal(token.char);
    return !token.ignoresCase && caseClosed(char) !== char;
  }
  return token.refers === 'capture' && !token.ignoresCase;
}

const refersToCapture = (token: Token): token is BackReference =>
  typeof token === 'object' && 'refers' in token && token.refers === 'capture';

/**
 * The pattern that the tokens write, with each group numbered as JavaScript numbers it.
 *
 * @param tokens - The tokens.
 * @returns The pattern.
 * @throws UnreadablePattern, for a back reference that JavaScript cannot match as ICU does.
 */
export function written(tokens: readonly Token[]): Written {
  const refers = tokens.some((token) => refersToCapture(token) && token.ignoresCase);
  const testsMarks = tokens.some(isMarkTest);
  // Only the flag `i` lets a back reference ignore case, whatever a test for marks then takes.
  const ignoresCase = !tokens.some(matchesCase) && (refers || !testsMarks);
  if (!ignoresCase && refers) {
    throw new UnreadablePattern('a back reference that ignores case, beside a part that does not');
  }
  const groups = [0];
  const names: (string | undefined)[] = [undefined];
  const atomics = new Map<number, number>();
  let count = 0;
  for (const token of tokens) {
    if (typeof token === 'string' || !('opens' in token)) {
      continue;
    }
    count += 1;
    if (token.opens === 'capture') {
      groups.push(count);
      names.push(token.name);
    } else {
      atomics.set(token.atomic, count);
    }
  }
  const source = literalStrings(tokens, ignoresCase).map((token) => {
    if (typeof token === 'string' || 'wordBoundary' in token) {
      return token;
    }
    if ('opens' in token) {
      return token.opens === 'capture' && token.name ? `(?<${token.name}>` : '(';
    }
    if (token.refers === 'atomic') {
      return `(?:\\${atomics.get(token.atomic)})`;
    }
    const { group, after } = groupOf(token, names);
    return `(?:\\${groups[group]})${after}`;
  });
  return {
    source: joined(source),
    groups,
    names,
    ignoresCase,
    mixesMarks: ignoresCase && testsMarks,
  };
}

/**
 * The group that a back reference names, and the digits after it that match as text. ICU takes one
 * more digit for as long as the number is less than the count of the groups that start before.
 */
function groupOf(token: BackReference, names: (string | undefined)[]) {
  const { to, named, groups, sure } = token;
  let length = named ? to.length : 1;
  while (length < to.length && Number(to.slice(0, length)) < groups) {
    length += 1;
  }
  const group = named ? names.indexOf(to) : Number(to.slice(0, length));
  const part = `the back reference ${named ? `\\k<${to}>` : `\\${to.slice(0, length)}`}`;
  if (group < 1 || group > groups) {
    throw new UnreadablePattern(part);
  }
  if (!sure.has(group)) {
    throw new UnreadablePattern(`${part} to a group that can be without text`);
  }
  return { group, after: to.slice(length) };
}

/** The source, with the text between each two word boundary tests as one string. */
function joined(parts: Source): Source {
  const source: Source = [];
  for (const part of parts) {
    const last = source.at(-1);
    if (typeof part === 'string' && typeof last === 'string') {
      source[source.length - 1] = last + part;
    } else {
      source.push(part);
    }
  }
  return source;
}

/** A set, with each case of its characters where it ignores case and the pattern has no flag `i`. */
const setSource = ({ set, ignoresCase, closed }: SetToken, flagged: boolean): string =>
  ignoresCase && !flagged ? closed() : set;

/** A token that is no character, with a set and a test for marks as JavaScript's own text. */
function plainSource(
  token: Exclude<Token, Char>,
  flagged: boolean,
): Exclude<Token, Char | SetToken | MarkTest> {
  if (typeof token === 'string') {
    return token;
  }
  if ('set' in token) {
    return setSource(token, flagged);
  }
  return 'marks' in token ? token.marks : token;
}

/** One character in each of its cases. */
const everyCase = (char: number): string => caseClosed(literal(char));

/**
 * The tokens, with each set and literal string written as JavaScript. ICU reads literal characters
 * next to each other as one string, but a quantifier repeats only the last of them. A string that
 * ignores case matches by full case folding.
 *
 * @param tokens - The tokens.
 * @param flagged - Whether the pattern has the flag `i`.
 */
function literalStrings(
  tokens: readonly Token[],
  flagged: boolean,
): Exclude<Token, Char | SetToken | MarkTest>[] {
  const strings: Exclude<Token, Char | SetToken | MarkTest>[] = [];
  let run: number[] = [];
  const end = () => {
    if (run.length > 0) {
      strings.push(fullyFolded(run, flagged ? literal : everyCase));
    }
    run = [];
  };
  for (const token of tokens) {
    if (typeof token === 'string' || !('char' in token)) {
      end();
      strings.push(plainSource(token, flagged));
    } else if (!token.ignoresCase) {
      end();
      strings.push(literal(token.char));
    } else {
      if (token.quantified || token.startsString) {
        end();
      }
      run.push(token.char);
      if (token.quantified) {
        end();
      }
    }
  }
  end();
  return strings;
}
