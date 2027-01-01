/**
 * What a set of an ICU pattern matches where the pattern ignores case. ICU adds each other case of
 * the set's characters at the `]` of each set, after the set's own `&&` and `--` (ICU, `UnicodeSet`,
 * `closeOver`). JavaScript does it to each side of them first. A set of one character alone matches as
 * a literal string does, by full case folding.
 */
import { literal } from './icu-escapes.ts';
import { ONE_CASE_FOLDINGS } from './full-case-folding.ts';

const CODE_POINTS = 0x110000;
/** Where the characters that have another case end. */
const CASED_END = 0x1f000;
/** How many characters each search of every character looks through at once. */
const BLOCK = 0x1000;

/**
 * Every character up to `end`, a block at a time, so that a search can stop early.
 *
 * @yields The characters of one block.
 */
function* blocks(end: number): Generator<string> {
  for (let start = 0; start < end; start += BLOCK) {
    yield String.fromCodePoint(...Array.from({ length: BLOCK }, (_, at) => start + at));
  }
}

let cased: string | undefined;

/** Every character that has another case. */
const casedCharacters = (): string =>
  (cased ??= [...blocks(CASED_END)]
    .flatMap((block) => block.match(/\p{Changes_When_Casemapped}/gv) ?? [])
    .join(''));

/** The characters of a text, as the members of a set. */
const members = (characters: readonly string[]) =>
  characters.map((character) => literal(character.codePointAt(0)!)).join('');

/**
 * A set with each other case of its characters.
 *
 * @param set - The set, for the `v` flag, which matches letter case.
 * @returns The set and the other cases, for a pattern that matches letter case.
 */
export function caseClosed(set: string): string {
  const known = closures.get(set) ?? closure(set);
  closures.set(set, known);
  return known;
}

/** The sets closed so far: a pattern names few, and many of its characters more than once. */
const closures = new Map<string, string>();

function closure(set: string): string {
  const held = casedCharacters().match(new RegExp(set, 'gv'));
  if (!held) {
    return set;
  }
  const all = casedCharacters().match(new RegExp(`[${members(held)}]`, 'giv'))!;
  const own = new Set(held);
  const more = members(all.filter((character) => !own.has(character)));
  return more === '' ? set : `[${set}${more}]`;
}

/**
 * The one character of a set, where that character has no other case and is in a longer case folding,
 * such as `ŉ`. A set of any other character matches the same as the character alone.
 *
 * @param set - The set, for the `v` flag.
 * @returns The character, or nothing for any other set.
 */
export function loneCharacter(set: string): number | undefined {
  const lone = ONE_CASE_FOLDINGS.match(new RegExp(set, 'v'))?.[0].codePointAt(0);
  if (lone === undefined) {
    return undefined;
  }
  const other = new RegExp(`(?!${literal(lone)})${set}`, 'v');
  for (const block of blocks(CODE_POINTS)) {
    if (other.test(block)) {
      return undefined;
    }
  }
  return lone;
}
