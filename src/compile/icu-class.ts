/**
 * A set expression of an ICU pattern, `[…]`, as a class for JavaScript's `v` flag (ICU User
 * Guide, Regular Expressions, Set Expressions). `&&` and `--` take the union of everything up to
 * the next of them, and run from left to right. After a set, a lone `&` or `-` before a `[` is an
 * intersection or a difference too, as in ICU's UnicodeSet: it takes only the set after it, and
 * applies it to what its operand holds so far. A `^` after the `[` takes what the whole
 * expression leaves out. `[:name:]` names a property, as `\p{name}` does, inside a set or alone.
 */
import { readCharacterName } from './character-names.ts';
import { PatternCursor, UnreadablePattern } from './icu-cursor.ts';
import { literal, propertySet, quotesItself, readEscape } from './icu-escapes.ts';
import type { Escape } from './icu-escapes.ts';
import { caseClosed } from './case-closure.ts';
import type { SetToken } from './icu-tokens.ts';

const OPERATOR = /^(?:&&|--)/;
/** The lone operators, as the `v` flag writes them. */
const LONE_OPERATORS: Record<string, string> = { '&': '&&', '-': '--' };
const POSIX_OPEN = '[:';
const POSIX_CLOSE = ':]';
/** What starts quoted text, and what ends it. */
const QUOTE_OPEN = '\\Q';
const QUOTE_CLOSE = '\\E';

/** How many sets can be inside each other. Each one more takes the reader and JavaScript deeper. */
const MOST_DEEP = 100;

/** The members of an operand, as one class. */
const union = (members: string[]) => `[${members.join('')}]`;

/** One read of a set expression and the sets inside it. */
interface Reading {
  /** Whether each set takes the other cases of its characters at its `]`. */
  closesCase: boolean;
  /** Whether one of the sets has an operator. */
  hasOperator: boolean;
  /** How many sets the reader is in. */
  depth: number;
}

/**
 * Reads a set expression, from just after its `[` to its own `]`. ICU adds the other cases of its
 * characters at the `]` of each set, so a second read gives the set with them.
 *
 * @param cursor - The cursor, just after the `[`. It ends just after the `]`.
 * @param ignoresCase - Whether the pattern ignores case there.
 * @returns The class, for the `v` flag.
 */
export function readSet(cursor: PatternCursor, ignoresCase: boolean): SetToken {
  const { pattern, at: start, freeSpacing } = cursor;
  const reading = { closesCase: false, hasOperator: false, depth: 0 };
  const set = setSource(cursor, reading);
  const closed = () => {
    const again = new PatternCursor(pattern);
    again.at = start;
    again.freeSpacing = freeSpacing;
    return setSource(again, { ...reading, closesCase: true });
  };
  return { set, ignoresCase, hasOperator: reading.hasOperator, closed };
}

/** The class of a set expression, from just after its `[` to its own `]`. */
function setSource(cursor: PatternCursor, reading: Reading): string {
  if (cursor.pattern[cursor.at] === ':') {
    cursor.at -= 1;
    return posixProperty(cursor);
  }
  reading.depth += 1;
  if (reading.depth > MOST_DEEP) {
    throw new UnreadablePattern(`a set more than ${MOST_DEEP} sets deep`);
  }
  const negated = cursor.peek() === '^';
  if (negated) {
    cursor.at += 1;
  }
  const operands: string[][] = [[]];
  const operators: string[] = [];
  // Whether the member before is a set, after which a lone `&` or `-` can be an operator.
  let afterSet = false;
  // Whether the member before is the set after a lone operator.
  let afterLone = false;
  // A `]` as the first member is itself.
  let first = true;
  for (let next = cursor.peek(); first || next !== ']'; next = cursor.peek()) {
    first = false;
    if (next === undefined) {
      throw new UnreadablePattern('a [ that does not close');
    }
    const lone = afterSet ? loneOperator(cursor) : undefined;
    if (lone !== undefined) {
      const terms = operands.at(-1)!;
      if (reading.closesCase && terms.length > 1) {
        // ICU gives some of the members before both cases ahead of the operator, and not others.
        throw new UnreadablePattern(
          'a lone & or - after more than one member, in a set that ignores case',
        );
      }
      reading.hasOperator = true;
      afterLone = true;
      terms.splice(0, terms.length, `[${union(terms)}${lone}${setSource(cursor, reading)}]`);
      continue;
    }
    stopAtSplitOperator(cursor);
    const operator = OPERATOR.exec(cursor.rest())?.[0];
    if (operator === undefined) {
      const read = member(cursor, reading);
      if (afterLone && read.isEscape) {
        // ICU applies the operator before to that set too.
        throw new UnreadablePattern('an escape for a set after the set of a lone & or -');
      }
      afterLone = false;
      operands.at(-1)!.push(...(read.source === '' ? [] : [read.source]));
      afterSet = read.isSet;
      continue;
    }
    afterSet = false;
    reading.hasOperator = true;
    if (operands.at(-1)!.length === 0) {
      throw new UnreadablePattern(`a ${operator} with no set before it`);
    }
    cursor.at += operator.length;
    operators.push(operator);
    operands.push([]);
  }
  cursor.at += 1;
  if (operators.length > 0 && operands.at(-1)!.length === 0) {
    throw new UnreadablePattern(`a ${operators.at(-1)} with no set after it`);
  }
  if (operands[0]!.length === 0) {
    throw new UnreadablePattern('an empty class');
  }
  const expression = operators.reduce(
    (left, operator, index) => `[${left}${operator}${union(operands[index + 1]!)}]`,
    union(operands[0]!),
  );
  reading.depth -= 1;
  const closed = reading.closesCase ? caseClosed(expression) : expression;
  return negated ? `[^${closed}]` : closed;
}

/** Stops on `- -` or `& &` with the flag `x`, which ICU takes for one operator in some places. */
function stopAtSplitOperator(cursor: PatternCursor): void {
  const start = cursor.at;
  const char = cursor.take();
  const from = cursor.at;
  if ((char === '-' || char === '&') && cursor.peek() === char && cursor.at > from) {
    throw new UnreadablePattern(`a ${char} and a ${char} with white space between them, in a set`);
  }
  cursor.at = start;
}

/**
 * A lone `&` or `-` with a `[` after it, read up to just after that `[`, as the `v` flag writes
 * it. Anything else leaves the cursor where it was.
 */
function loneOperator(cursor: PatternCursor): string | undefined {
  const start = cursor.at;
  const operator = LONE_OPERATORS[cursor.take()];
  if (operator !== undefined && cursor.peek() === '[') {
    cursor.at += 1;
    return operator;
  }
  cursor.at = start;
  return undefined;
}

/** One member of a set. */
interface Member {
  source: string;
  /** Whether a lone operator can follow it. */
  isSet: boolean;
  /** Whether it is an escape for a set, such as `\d` or `\p{…}`. */
  isEscape?: boolean;
}

/**
 * One member of a set: a character, a range, an escape for a set, or a set inside it. It is a set,
 * for a lone operator after it, when it is a set inside it, `[:name:]`, `\p{…}` or `\P{…}`.
 */
function member(cursor: PatternCursor, reading: Reading): Member {
  const rest = cursor.rest();
  const { closesCase } = reading;
  if (rest.startsWith(POSIX_OPEN)) {
    const negated = rest.startsWith(`${POSIX_OPEN}^`);
    const source = posixProperty(cursor);
    return { source: closesCase ? propertyClosed(source, negated) : source, isSet: true };
  }
  if (rest.startsWith('[')) {
    cursor.at += 1;
    return { source: setSource(cursor, reading), isSet: true };
  }
  if (rest.startsWith(QUOTE_OPEN)) {
    return { source: quoted(cursor), isSet: false };
  }
  const low = setChar(cursor);
  if (low.kind !== 'char') {
    const isSet = /^\\[pP]/.test(rest);
    const source =
      isSet && closesCase ? propertyClosed(low.source, rest.startsWith('\\P')) : low.source;
    return { source, isSet, isEscape: true };
  }
  if (rest.startsWith('&') && rangeFollows(cursor)) {
    // ICU starts the range at the member before the `&`.
    throw new UnreadablePattern('a range that starts at an & that is not quoted');
  }
  return { source: charOrRange(cursor, low.codePoint), isSet: false };
}

/**
 * A property with each case of its characters. ICU adds the other cases of what the property names,
 * and then takes what that leaves out where the property is negated.
 */
export function propertyClosed(source: string, negated: boolean): string {
  if (!negated) {
    return caseClosed(source);
  }
  const named = `[^${source}]`;
  const closed = caseClosed(named);
  return closed === named ? source : `[^${closed}]`;
}

/** `\Q…\E`: each character up to `\E` as itself, where the last one can start a range. */
function quoted(cursor: PatternCursor): string {
  const start = cursor.at + QUOTE_OPEN.length;
  const end = cursor.pattern.indexOf(QUOTE_CLOSE, start);
  if (end < 0) {
    throw new UnreadablePattern('a [ that does not close');
  }
  const chars = Array.from(cursor.pattern.slice(start, end), (char) => char.codePointAt(0)!);
  cursor.at = end + QUOTE_CLOSE.length;
  const last = chars.pop();
  return last === undefined ? '' : chars.map(literal).join('') + charOrRange(cursor, last);
}

/** A character of a set, just read, or the range that it starts. */
function charOrRange(cursor: PatternCursor, low: number): string {
  if (!rangeFollows(cursor)) {
    return literal(low);
  }
  cursor.at += 1;
  cursor.skipSpacing();
  const high = setChar(cursor);
  if (high.kind !== 'char') {
    throw new UnreadablePattern('a range that ends in a set');
  }
  if (high.codePoint < low) {
    const range = `${String.fromCodePoint(low)}-${String.fromCodePoint(high.codePoint)}`;
    throw new UnreadablePattern(`the range ${range}, which ends before it starts`);
  }
  return `${literal(low)}-${literal(high.codePoint)}`;
}

/** Whether a `-` comes next with a character after it, not the `]`, a `[` or a second `-`. */
function rangeFollows(cursor: PatternCursor): boolean {
  if (cursor.peek() !== '-') {
    return false;
  }
  const dash = cursor.at;
  cursor.at += 1;
  const after = cursor.peek();
  cursor.at = dash;
  return after !== undefined && after !== ']' && after !== '-' && after !== '[';
}

/** A character of a set, or an escape that stands for one or for a set. */
function setChar(cursor: PatternCursor): Extract<Escape, { kind: 'char' | 'set' }> {
  const char = cursor.take();
  if (char !== '\\') {
    return { kind: 'char', codePoint: char.codePointAt(0)! };
  }
  if (cursor.pattern[cursor.at] === 'N') {
    cursor.at += 1;
    return { kind: 'char', codePoint: readCharacterName(cursor) };
  }
  const read = cursor.ended ? undefined : readEscape(cursor.pattern, cursor.at);
  const escape = read?.escape;
  if (escape?.kind !== 'char' && escape?.kind !== 'set') {
    const [next = ''] = cursor.rest();
    // In a set, an escape that matches no one character is its letter.
    if (quotesItself(next) && next !== 'Q') {
      return { kind: 'char', codePoint: cursor.take().codePointAt(0)! };
    }
    throw new UnreadablePattern(`the escape \\${next} in a class`);
  }
  cursor.at = read!.end;
  return escape;
}

/** `[:name:]`, `[:^name:]` or `[:name=value:]`, from its `[` to its `:]`. */
function posixProperty(cursor: PatternCursor): string {
  const end = cursor.pattern.indexOf(POSIX_CLOSE, cursor.at + POSIX_OPEN.length);
  if (end < 0) {
    throw new UnreadablePattern('a [: that does not close');
  }
  const body = cursor.pattern.slice(cursor.at + POSIX_OPEN.length, end);
  cursor.at = end + POSIX_CLOSE.length;
  const negated = body.startsWith('^');
  return propertySet(negated ? body.slice(1) : body, negated);
}
