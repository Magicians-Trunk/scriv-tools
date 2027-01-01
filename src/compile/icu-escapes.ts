/**
 * ICU's backslash escapes, as a replacement's regular expression holds them. Each one becomes
 * the JavaScript that matches the same text under the `v` flag. Each set follows ICU's own
 * definition (ICU User Guide, Regular Expressions, Regular Expression Metacharacters).
 */
import { GRAPHEME_CLUSTER } from './grapheme-cluster.ts';
import { UnreadablePattern } from './icu-cursor.ts';
import { HEX_RADIX } from '../project/files.ts';

/** What one escape reads as. */
export type Escape =
  /** One character, such as `\t` or `\x{41}`. */
  | { kind: 'char'; codePoint: number }
  /** A set of characters, such as `\d`. It matches one character, in a class or outside one. */
  | { kind: 'set'; source: string }
  /** `\R`, one new line, which can be a CR LF. */
  | { kind: 'newLine' }
  /** `\X`, a grapheme cluster, which never gives back a part of what it matched. */
  | { kind: 'cluster'; source: string }
  /** A test that matches no text, such as `\b` or `\A`. */
  | { kind: 'assertion'; source: string }
  /** A back reference by number, with every digit written after the backslash. */
  | { kind: 'backReference'; digits: string }
  /** `\k<name>`, a back reference by name. */
  | { kind: 'namedReference'; name: string }
  /** `\Q`, which starts quoted text. */
  | { kind: 'quote' }
  /** `\G`, the end of the last match, or the start of the text before the first. */
  | { kind: 'lastMatchEnd' };

/** An escape as read, and where the text after it starts. */
export interface ReadEscape {
  escape: Escape;
  end: number;
}

/** ICU's word characters, for `\w` and `\b`. */
const WORD = String.raw`\p{Alphabetic}\p{M}\p{Nd}\p{Pc}‌‍`;
/** ICU's white space, for `\s`. */
const SPACE = String.raw`\p{White_Space}`;
/** ICU's horizontal white space, for `\h`. */
const HORIZONTAL = String.raw`\t\p{Zs}`;
/** ICU's new line characters, for `\v`, `\R`, `\Z` and `.`. */
export const NEW_LINE = String.raw`\n\v\f\r\u0085  `;
/** What `\b` passes over as it looks for the characters on each side: combining marks. */
const COMBINING = String.raw`[\p{Grapheme_Extend}\p{Cf}]`;

const set = (members: string, negated: boolean) => `[${negated ? '^' : ''}${members}]`;

const SETS: Record<string, string> = {
  d: String.raw`\p{Nd}`,
  D: String.raw`\P{Nd}`,
  s: set(SPACE, false),
  S: set(SPACE, true),
  w: set(WORD, false),
  W: set(WORD, true),
  h: set(HORIZONTAL, false),
  H: set(HORIZONTAL, true),
  v: set(NEW_LINE, false),
  V: set(NEW_LINE, true),
};

/**
 * A word boundary: the character after it is a word character and the one before it is not, or
 * the other way round. Combining marks do not count, so no boundary falls before one.
 */
const WORD_BOUNDARY = (() => {
  const word = set(WORD, false);
  const before = `[${word}--${COMBINING}]${COMBINING}*`;
  return `(?!${COMBINING})(?:(?<=${before})(?!${word})|(?<!${before})(?=${word}))`;
})();

/**
 * A place that is not between the two halves of a character. A search of JavaScript also tries the
 * places between them, where neither `[^]` nor `$` matches.
 */
export const WHOLE_CHARACTER = '(?=[^]|$)';

/** A CR LF as one new line, or one character of `members`, which is then not its first half. */
export const orCrLf = (members: string) => `(?:\\r\\n|(?!\\r\\n)${members})`;

/** The start of the text. */
export const TEXT_START = '(?<![^])';
/** The end of the text. */
export const TEXT_END = '(?![^])';
export const NOT_IN_CR_LF = '(?!(?<=\\r)\\n)';

/** The end of the text, or just before a new line that ends it, but not inside a CR LF. */
const END_BEFORE_NEW_LINE = `(?=(?:\\r\\n|${set(NEW_LINE, false)})?${TEXT_END})${NOT_IN_CR_LF}`;

/** What `^` and `$` match: the start and end of the text, or, with the flag `m`, of each line. */
export const LINE_ANCHORS = {
  start: TEXT_START,
  end: END_BEFORE_NEW_LINE,
  /**
   * The start of the text, or just after a new line that does not end the text. Inside a CR LF it
   * holds too, except where the search looks for it alone (see: `startsLine` of `IcuPattern`).
   */
  lineStart: `(?:${TEXT_START}|(?<=${set(NEW_LINE, false)})(?=[^]))`,
  /** The end of the text, or just before a new line, but not inside a CR LF. */
  lineEnd: `(?:${TEXT_END}|(?=${set(NEW_LINE, false)})${NOT_IN_CR_LF})`,
};

/** What `^` and `$` match with the flag `d`, for which only a line feed ends a line. */
export const UNIX_LINE_ANCHORS: typeof LINE_ANCHORS = {
  start: TEXT_START,
  end: `(?=\\n?${TEXT_END})`,
  /** Also the end of the text after a line feed, unlike without the flag `d`. */
  lineStart: `(?:${TEXT_START}|(?<=\\n))`,
  lineEnd: `(?:${TEXT_END}|(?=\\n))`,
};

const OTHERS: Record<string, Escape> = {
  b: { kind: 'assertion', source: WORD_BOUNDARY },
  B: { kind: 'assertion', source: `(?!${WORD_BOUNDARY})` },
  A: { kind: 'assertion', source: TEXT_START },
  z: { kind: 'assertion', source: TEXT_END },
  Z: { kind: 'assertion', source: END_BEFORE_NEW_LINE },
  R: { kind: 'newLine' },
  X: { kind: 'cluster', source: GRAPHEME_CLUSTER },
  G: { kind: 'lastMatchEnd' },
};

/**
 * The POSIX classes, each by ICU's name for it, as what it holds (ICU User Guide, Strings,
 * UnicodeSet, Properties). Each one matches what the ICU of macOS matches for it.
 */
const POSIX: Record<string, string> = {
  // The `\p{ASCII}` of V8 leaves out `ſ` where the pattern ignores case.
  ascii: String.raw`\0-\x7F`,
  alpha: String.raw`\p{Alphabetic}`,
  lower: String.raw`\p{Lowercase}`,
  upper: String.raw`\p{Uppercase}`,
  punct: String.raw`\p{P}`,
  digit: String.raw`\p{Nd}`,
  xdigit: String.raw`\p{Nd}\p{Hex_Digit}`,
  alnum: String.raw`\p{Alphabetic}\p{Nd}`,
  space: String.raw`\p{White_Space}`,
  blank: HORIZONTAL,
  cntrl: String.raw`\p{Cc}`,
  graph: String.raw`[^\p{White_Space}\p{Cc}\p{Cs}\p{Cn}]`,
  print: String.raw`[\t\p{Zs}[^\p{White_Space}\p{Cc}\p{Cs}\p{Cn}]]--\p{Cc}`,
  word: WORD,
};

/**
 * The `Is` ICU takes before a property's name: with that case, once, at the very start, and only
 * before a name with no value.
 */
const IS = /^Is(?=[^=]+$)/;

/** A property's name as ICU compares it: with no capitals, spaces, `_` or `-`. */
const looseName = (name: string) => name.toLowerCase().replace(/[\s_-]/g, '');

/** A name in the form of Unicode's own, such as `Uppercase_Letter` for `uppercase letter`. */
const titled = (name: string) =>
  name
    .split(/[\s_-]+/)
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase())
    .join('_');

/** Whether JavaScript knows a property. What a property of strings leaves out, `\P`, it never knows. */
function isKnown(name: string, letter: 'p' | 'P' = 'p'): boolean {
  try {
    return new RegExp(`\\${letter}{${name}}`, 'v').unicodeSets;
  } catch {
    return false;
  }
}

/**
 * A property's name as JavaScript reads it. ICU reads a name in any capitals, with spaces or `-` for
 * its `_`, and takes the name of a script alone. A name that JavaScript does not know stops the read.
 */
function knownProperty(name: string): string {
  const written = name.split('=').map(titled).join('=');
  const known = [name, written, `Script=${written}`].find((at) => isKnown(at));
  if (known === undefined) {
    throw new UnreadablePattern(`the property name "${name}", which scriv-tools does not know`);
  }
  if (!isKnown(known, 'P')) {
    throw new UnreadablePattern(`the property ${name}, which holds strings of characters`);
  }
  return known;
}

/**
 * A property, as `\p{…}` or `[:…:]` names it, for the `v` flag. A POSIX class matches as ICU's
 * does. JavaScript reads fewer property names than ICU does.
 *
 * @param name - The name, as the pattern writes it, such as `alpha` or `Script=Greek`.
 * @param negated - Whether it matches what the property leaves out, as `\P{…}` does.
 * @returns The set, for the `v` flag.
 * @throws UnreadablePattern, for a name that JavaScript does not know, and for a property that holds
 *   strings.
 */
export function propertySet(name: string, negated: boolean): string {
  const bare = name.replace(IS, '');
  const posix = POSIX[looseName(bare)];
  if (posix !== undefined) {
    return `[${negated ? '^' : ''}${posix}]`;
  }
  return `\\${negated ? 'P' : 'p'}{${knownProperty(bare)}}`;
}

const CONTROLS: Record<string, number> = {
  a: 0x07,
  e: 0x1b,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
};

/** The escapes that read a number in hexadecimal, with the digits each one takes. */
const HEX: Record<string, RegExp> = {
  x: /^(?:\{([0-9a-f]{1,6})\}|([0-9a-f]{2}))/i,
  u: /^([0-9a-f]{4})/i,
  U: /^([0-9a-f]{8})/i,
};

const LARGEST_CODE_POINT = 0x10ffff;
const LARGEST_OCTAL = 0o377;

/** How many control characters there are, from U+0000 to U+001F: `\cX` is X's code modulo this. */
const CONTROL_CHARACTERS = 32;

/** The letters and digits that start an escape, which ICU refuses where the rest of it is not there. */
const STARTS_ESCAPE = /^[cpuxNPU\d]$/;

/** Whether a backslash before a character stands for the character alone, where it starts no escape. */
export const quotesItself = (letter: string): boolean =>
  letter !== '' && !STARTS_ESCAPE.test(letter);

/**
 * Reads the escape whose backslash is just before `start`. It gives nothing for an escape that
 * JavaScript cannot match as ICU does, or that ICU does not have.
 */
export function readEscape(pattern: string, start: number): ReadEscape | undefined {
  const letter = String.fromCodePoint(pattern.codePointAt(start)!);
  const end = start + letter.length;
  const rest = pattern.slice(end);
  const known = SETS[letter];
  if (known !== undefined) {
    return { escape: { kind: 'set', source: known }, end };
  }
  const other = OTHERS[letter];
  if (other) {
    return { escape: other, end };
  }
  const control = CONTROLS[letter];
  if (control !== undefined) {
    return char(control, end);
  }
  if (letter === 'Q') {
    return { escape: { kind: 'quote' }, end };
  }
  if (letter === 'c') {
    return controlLetter(rest, end);
  }
  if (letter === '0') {
    return octal(rest, end);
  }
  if (letter === 'p' || letter === 'P') {
    return property(letter, rest, end);
  }
  if (letter === 'k') {
    return namedReference(rest, end);
  }
  const hex = HEX[letter]?.exec(rest);
  if (hex) {
    return char(Number.parseInt(hex[1] ?? hex[2]!, HEX_RADIX), end + hex[0].length);
  }
  const digits = /^[1-9]\d*/.exec(pattern.slice(start));
  if (digits) {
    return { escape: { kind: 'backReference', digits: digits[0] }, end: start + digits[0].length };
  }
  // Before any other character a backslash quotes. The readers read `\N{…}` themselves, since the
  // flag `x` changes its name.
  return quotesItself(letter) ? char(letter.codePointAt(0)!, end) : undefined;
}

function char(codePoint: number, end: number): ReadEscape | undefined {
  if (codePoint > LARGEST_CODE_POINT) {
    return undefined;
  }
  return { escape: { kind: 'char', codePoint }, end };
}

/** `\cX`, the control character of a letter. */
function controlLetter(rest: string, end: number): ReadEscape | undefined {
  const letter = /^[A-Za-z]/.exec(rest)?.[0];
  return letter === undefined
    ? undefined
    : char(letter.charCodeAt(0) % CONTROL_CHARACTERS, end + 1);
}

/** `\0ooo`, from one to three octal digits after the zero. */
function octal(rest: string, end: number): ReadEscape | undefined {
  const digits = /^[0-7]{1,3}/.exec(rest)?.[0];
  if (digits === undefined) {
    return undefined;
  }
  const value = Number.parseInt(digits, 8);
  return value > LARGEST_OCTAL ? undefined : char(value, end + digits.length);
}

/** `\p{…}` and `\P{…}`, a property and what it leaves out. */
function property(letter: string, rest: string, end: number): ReadEscape | undefined {
  const name = /^\{([^}]*)\}/.exec(rest);
  if (!name) {
    return undefined;
  }
  const source = propertySet(name[1]!, letter === 'P');
  return { escape: { kind: 'set', source }, end: end + name[0].length };
}

/** `\k<name>`, a back reference to a named group. */
function namedReference(rest: string, end: number): ReadEscape | undefined {
  const found = /^<([A-Za-z][A-Za-z0-9]*)>/.exec(rest);
  return found
    ? { escape: { kind: 'namedReference', name: found[1]! }, end: end + found[0].length }
    : undefined;
}

/** One character, as JavaScript's `v` flag reads it in a class or outside one. */
export function literal(codePoint: number): string {
  const text = String.fromCodePoint(codePoint);
  return /^[A-Za-z0-9]$/.test(text) ? text : `\\u{${codePoint.toString(HEX_RADIX)}}`;
}
