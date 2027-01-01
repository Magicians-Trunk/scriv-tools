/** The flags that an ICU pattern sets inside itself, such as `(?i)` and `(?s-m:…)`. */

/** The flags `(?…)` sets, to the end of its group, each by what it changes. */
export interface Mode {
  /** `i`: case is ignored. */
  ignoresCase: boolean;
  /** `s`: `.` matches new lines. */
  dotAll: boolean;
  /** `m`: `^` and `$` match at the start and end of each line. */
  multiLine: boolean;
  /** `x`: white space and comments in the pattern are passed over. */
  freeSpacing: boolean;
  /** `w`: `\b` finds words by Unicode's text boundaries. */
  unicodeWords: boolean;
  /** `d`: only a line feed ends a line, for `.`, `^` and `$`. */
  unixLines: boolean;
}

const FLAG_NAMES: Record<string, keyof Mode | undefined> = {
  i: 'ignoresCase',
  s: 'dotAll',
  m: 'multiLine',
  x: 'freeSpacing',
  w: 'unicodeWords',
  d: 'unixLines',
  // ICU always ignores case as Unicode does.
  u: undefined,
};

/** The flags `(?…)` can set. */
export const FLAGS = /^\?(?!\))([dimsuwx]*)(?:-([dimsuwx]*))?([:)])/;

/** Turns each flag that `letters` names on or off. */
export function setFlags(mode: Mode, letters: string, on: boolean): void {
  for (const letter of letters) {
    const name = FLAG_NAMES[letter];
    if (name !== undefined) {
      mode[name] = on;
    }
  }
}

/** The flags that JavaScript's regular expression of a pattern needs. */
export const flagsFor = (ignoresCase: boolean) => `${ignoresCase ? 'i' : ''}v`;

/** The flags at the start of a pattern: each one off, but for the case that the caller gives. */
export const firstMode = (ignoresCase: boolean): Mode => ({
  ignoresCase,
  dotAll: false,
  multiLine: false,
  freeSpacing: false,
  unicodeWords: false,
  unixLines: false,
});
