/**
 * A replacement's regular expression, which Scrivener reads in ICU's syntax, read into one that
 * JavaScript's `v` flag matches the same way (ICU User Guide, Regular Expressions). JavaScript has
 * no atomic group, so `(?>X)` becomes `(?:(?=(X))\N)`: a lookahead never backtracks into what it
 * matched. That group takes a number, so ICU's groups after it number differently in JavaScript.
 * A literal string that ignores case matches by full case folding, as ICU's does, so `ss` matches
 * `ß` (ICU User Guide, Regular Expressions, Case Insensitive Matching). The flags `m`, `s`, `x`,
 * `d` and `w` change what ICU reads, so the reader applies each one where it reads it (ICU User Guide,
 * Regular Expressions, Flag Options). With the flag `w`, `\b` and `\B` find words as ICU's word
 * break iterator does, which a pattern cannot hold, so each text gets a regular expression with
 * their test for that text.
 */
import { readCharacterName } from './character-names.ts';
import { PatternCursor, UnreadablePattern } from './icu-cursor.ts';
import { propertyClosed, readSet } from './icu-class.ts';
import { LINE_ANCHORS, NEW_LINE, UNIX_LINE_ANCHORS, orCrLf, readEscape } from './icu-escapes.ts';
import { loneCharacter } from './case-closure.ts';
import type { IcuPattern } from './icu-pattern-types.ts';
import { IcuLimits } from './icu-limits.ts';
import { firstMode, FLAGS, flagsFor, setFlags } from './icu-flags.ts';
import type { Mode } from './icu-flags.ts';
import { IcuGroups, KINDS, repeatOf } from './icu-groups.ts';
import { written } from './icu-tokens.ts';
import type { MarkTest, SetToken, Token, WordBoundary } from './icu-tokens.ts';

interface Group {
  /** The flags where the group opened, which its close brings back. */
  mode: Mode;
  /** The atomic group's own number, for `(?>…)`. */
  atomic?: number;
  /** The token the group starts at. */
  start: number;
}

/** How many characters after the `(` the error shows, of a group the reader can't read. */
const SHOWN_GROUP_START = 3;

/**
 * Reads an ICU pattern.
 *
 * @param pattern - The pattern, as the replacement holds it.
 * @param ignoresCase - Whether the pattern ignores case, as the `i` flag the caller gives it.
 * @returns The pattern for JavaScript, and its group numbers.
 * @throws UnreadablePattern, which names the part JavaScript cannot match as ICU does.
 */
export function readIcuPattern(pattern: string, ignoresCase: boolean): IcuPattern {
  return new PatternReader(pattern, ignoresCase).read();
}

class PatternReader {
  private readonly cursor: PatternCursor;
  private readonly tokens: Token[] = [];
  /** What each group of the pattern holds, as the reader gets to it. */
  private readonly held = new IcuGroups();
  private readonly limits = new IcuLimits();
  private readonly groups: Group[];
  private mode: Mode;
  private atomics = 0;
  /** The token the last thing a quantifier can repeat starts at. */
  private repeatable: number | undefined;
  /** How many alternatives the whole pattern has, and how many of them start at `\G`. */
  private alternatives = 1;
  private fromLastMatch = 0;
  /** Whether nothing that matches is read since the start of an alternative of the pattern. */
  private atAlternativeStart = true;

  constructor(pattern: string, ignoresCase: boolean) {
    this.cursor = new PatternCursor(pattern);
    this.mode = firstMode(ignoresCase);
    this.groups = [{ mode: this.mode, start: 0 }];
  }

  read(): IcuPattern {
    for (let char = this.cursor.takeSignificant(); char; char = this.cursor.takeSignificant()) {
      this.step(char);
    }
    if (this.groups.length > 1) {
      throw new UnreadablePattern('a group that does not close');
    }
    const fromLastMatch = this.fromLastMatch > 0;
    if (fromLastMatch && this.fromLastMatch < this.alternatives) {
      throw new UnreadablePattern('\\G at the start of some alternatives and not others');
    }
    this.limits.check();
    const { ignoresCase, mixesMarks, ...pattern } = written(this.tokens);
    if (mixesMarks) {
      this.limits.add('foldedMarks');
    }
    return {
      ...pattern,
      lost: this.held.lost,
      limits: this.limits.found,
      startsLine: this.held.startsLine,
      flags: flagsFor(ignoresCase),
      fromLastMatch,
    };
  }

  private step(char: string): void {
    if (char === '\\') {
      this.escape();
      return;
    }
    if (char === '(') {
      this.open();
      return;
    }
    if (char === ')') {
      this.close();
      return;
    }
    if (char === '|') {
      this.alternative();
      return;
    }
    if (char === '[') {
      this.set();
      return;
    }
    const { multiLine, unixLines } = this.mode;
    if (char === '.') {
      if (this.mode.dotAll) {
        this.orCrLf('[^]');
      } else {
        this.matched(`[^${unixLines ? '\\n' : NEW_LINE}]`);
      }
      return;
    }
    const anchors = unixLines ? UNIX_LINE_ANCHORS : LINE_ANCHORS;
    if (char === '^') {
      if (multiLine) {
        this.held.lineStart();
        if (unixLines) {
          this.limits.upsets('a ^ with the flags d and m');
        }
      }
      this.assertion(anchors[multiLine ? 'lineStart' : 'start']);
      return;
    }
    if (char === '$') {
      this.assertion(anchors[multiLine ? 'lineEnd' : 'end']);
      return;
    }
    if ('*+?{'.includes(char)) {
      this.quantifier(char);
      return;
    }
    if (char === '}') {
      throw new UnreadablePattern('a } that is not quoted');
    }
    this.literal(char.codePointAt(0)!);
  }

  private atom(...tokens: Token[]): void {
    this.repeatable = this.tokens.length;
    this.atAlternativeStart = false;
    this.tokens.push(...tokens);
  }

  /** Something that matches text, which JavaScript writes as `source`. */
  private matched(source: Token): void {
    this.held.text();
    this.atom(source);
  }

  private literal(char: number): void {
    this.matched({ char, ignoresCase: this.mode.ignoresCase });
  }

  /** One character of `members`, or a CR LF as one. */
  private orCrLf(members: string): void {
    if (this.held.looksBehind) {
      this.limits.upsets('a \\R or (?s). in a look-behind');
      this.limits.add('newLineBehind');
    }
    this.matched(orCrLf(members));
  }

  /** `[…]`, from just after its `[`. */
  private set(): void {
    const { ignoresCase } = this.mode;
    const read = readSet(this.cursor, ignoresCase);
    const lone = ignoresCase ? loneCharacter(read.set) : undefined;
    if (lone === undefined) {
      this.matched(read);
    } else {
      this.matched({ char: lone, ignoresCase, startsString: true });
    }
  }

  /** A back reference by its digits or its name. */
  private reference(to: string, named: boolean): void {
    const { ignoresCase } = this.mode;
    if (ignoresCase) {
      this.limits.add('foldedReference');
    }
    this.atom({ refers: 'capture', to, named, ignoresCase, ...this.held.reference() });
  }

  /** `\X`, which gives nothing back, as an atomic group does. */
  private cluster(source: string): void {
    const atomic = this.atomics++;
    this.held.text(true);
    this.limits.upsets('a \\X');
    this.atom(
      '(?:(?=',
      { opens: 'atomic', atomic },
      { marks: source },
      '))',
      { refers: 'atomic', atomic },
      ')',
    );
  }

  private assertion(source: string | WordBoundary | MarkTest): void {
    this.held.test();
    this.repeatable = undefined;
    this.atAlternativeStart = false;
    this.tokens.push(source);
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.cursor.freeSpacing = mode.freeSpacing;
  }

  private escape(): void {
    const { cursor } = this;
    const [letter = ''] = cursor.rest();
    if (cursor.ended) {
      throw new UnreadablePattern('a \\ at the end');
    }
    if (this.mode.unicodeWords && (letter === 'b' || letter === 'B')) {
      cursor.at += 1;
      this.assertion({ wordBoundary: letter === 'b' });
      return;
    }
    if (letter === 'N') {
      cursor.at += 1;
      this.literal(readCharacterName(cursor));
      return;
    }
    const read = readEscape(cursor.pattern, cursor.at);
    if (!read) {
      throw new UnreadablePattern(`the escape \\${letter}`);
    }
    cursor.at = read.end;
    const { escape } = read;
    if (escape.kind === 'quote') {
      this.quoted();
      return;
    }
    if (escape.kind === 'lastMatchEnd') {
      this.lastMatchEnd();
      return;
    }
    if (escape.kind === 'assertion') {
      const isWordTest = letter === 'b' || letter === 'B';
      if (isWordTest) {
        this.limits.wordTest();
      }
      this.assertion(isWordTest ? { marks: escape.source } : escape.source);
      return;
    }
    if (escape.kind === 'backReference') {
      this.reference(escape.digits, false);
      return;
    }
    if (escape.kind === 'namedReference') {
      this.reference(escape.name, true);
      return;
    }
    if (escape.kind === 'newLine') {
      this.orCrLf(`[${NEW_LINE}]`);
      return;
    }
    if (escape.kind === 'cluster') {
      this.cluster(escape.source);
      return;
    }
    if (escape.kind === 'char') {
      this.literal(escape.codePoint);
      return;
    }
    this.matched(this.escapedSet(escape.source));
  }

  /** `\d`, `\p{…}` and the like. */
  private escapedSet(set: string): SetToken {
    const closed = () => propertyClosed(set, set.startsWith('\\P'));
    return { set, ignoresCase: this.mode.ignoresCase, hasOperator: false, closed };
  }

  /** `\G`, which the sticky flag matches where it starts each alternative of the pattern. */
  private lastMatchEnd(): void {
    if (this.groups.length > 1 || !this.atAlternativeStart) {
      throw new UnreadablePattern('\\G after the start of the pattern or of its alternative');
    }
    this.fromLastMatch += 1;
    this.assertion('');
  }

  /** `\Q…\E`: each character up to `\E`, or to the end, as itself. */
  private quoted(): void {
    const { cursor } = this;
    const end = cursor.pattern.indexOf('\\E', cursor.at);
    const text = cursor.pattern.slice(cursor.at, end < 0 ? undefined : end);
    for (const char of text) {
      this.literal(char.codePointAt(0)!);
    }
    cursor.at = end < 0 ? cursor.pattern.length : end + 2;
  }

  private open(): void {
    const { cursor } = this;
    const group: Group = { mode: this.mode, start: this.tokens.length };
    this.repeatable = undefined;
    if (cursor.peek() !== '?') {
      this.held.start('capture');
      this.tokens.push({ opens: 'capture' });
    } else if (cursor.rest().startsWith('?#')) {
      cursor.passComment();
      return;
    } else if (!this.special(cursor.rest(), group)) {
      return;
    }
    this.atAlternativeStart = false;
    this.groups.push(group);
  }

  /** A group that starts `(?`. It gives false for flags that apply to the rest of their group. */
  private special(rest: string, group: Group): boolean {
    const named = /^\?<([A-Za-z][A-Za-z0-9]*)>/.exec(rest);
    const plain = /^\?(?::|=|!|<=|<!)/.exec(rest)?.[0];
    if (named) {
      const name = named[1]!;
      this.held.name(name);
      this.held.start('capture');
      this.cursor.at += named[0].length;
      this.tokens.push({ opens: 'capture', name });
    } else if (plain !== undefined) {
      this.held.start(KINDS[plain]!);
      this.cursor.at += plain.length;
      if (plain === '?<!' && !(this.atAlternativeStart && this.groups.length === 1)) {
        this.limits.upsets('a negative look-behind that something comes before');
      }
      this.tokens.push(`(${plain}`);
    } else if (rest.startsWith('?>')) {
      this.held.start('atomic');
      this.cursor.at += 2;
      group.atomic = this.atomics++;
      this.tokens.push('(?:(?=', { opens: 'atomic', atomic: group.atomic });
    } else {
      return this.flags(rest);
    }
    return true;
  }

  /** `(?imswxdu-imswxdu)`, for the rest of its group, or `(?imswxdu-imswxdu:…)`, for what it holds. */
  private flags(rest: string): boolean {
    const found = FLAGS.exec(rest);
    if (!found) {
      throw new UnreadablePattern(`the group (${rest.slice(0, SHOWN_GROUP_START)}`);
    }
    const [whole, on = '', off = '', ends] = found;
    this.cursor.at += whole.length;
    const mode = { ...this.mode };
    setFlags(mode, on, true);
    setFlags(mode, off, false);
    this.setMode(mode);
    if (ends === ':') {
      this.held.start('plain');
      this.tokens.push('(?:');
      return true;
    }
    return false;
  }

  private close(): void {
    if (this.groups.length === 1) {
      throw new UnreadablePattern('a ) with no group to close');
    }
    const group = this.groups.pop()!;
    this.held.end();
    this.tokens.push(')');
    if (group.atomic !== undefined) {
      this.tokens.push(')', { refers: 'atomic', atomic: group.atomic }, ')');
    }
    this.setMode(group.mode);
    this.repeatable = group.start;
  }

  /** `|`: flags set before it still apply after it, to the end of the group. */
  private alternative(): void {
    this.held.alternative();
    this.tokens.push('|');
    this.repeatable = undefined;
    if (this.groups.length > 1) {
      return;
    }
    this.alternatives += 1;
    this.atAlternativeStart = true;
  }

  private quantifier(char: string): void {
    const start = this.repeatable;
    if (start === undefined) {
      throw new UnreadablePattern(`a ${char} with nothing to repeat`);
    }
    const sign = char === '{' ? `{${this.cursor.takeBounds()}` : char;
    const mode = this.cursor.peek();
    this.held.repeat(repeatOf(sign, mode));
    this.repeatable = undefined;
    const repeated = this.tokens[start];
    if (typeof repeated === 'object' && 'char' in repeated) {
      repeated.quantified = true;
    }
    if (mode === '?') {
      this.cursor.at += 1;
      this.tokens.push(`${sign}?`);
      return;
    }
    if (mode !== '+') {
      this.tokens.push(sign);
      return;
    }
    // A possessive quantifier is the atomic group of what it repeats.
    this.cursor.at += 1;
    const atomic = this.atomics++;
    this.tokens.splice(start, 0, '(?:(?=', { opens: 'atomic', atomic });
    this.tokens.push(sign, '))', { refers: 'atomic', atomic }, ')');
  }
}
