/**
 * The character `\N{…}` names in an ICU pattern (ICU User Guide, Regular Expressions, Regular
 * Expression Metacharacters). The ICU of macOS takes the name of a character exactly as Unicode
 * writes it, in any case of its ASCII letters, with no loose matching. It takes no alias, and no
 * name for a control or a private use character.
 */
import { characterNamesTable } from './character-names-table.ts';
import { UnreadablePattern } from './icu-cursor.ts';
import type { PatternCursor } from './icu-cursor.ts';

/** Each name, as Unicode writes it, with its code point, made when a pattern first names one. */
let codePointsByName: ReadonlyMap<string, number> | undefined;

/**
 * The code point a name names.
 *
 * @param name - The name, as the pattern writes it between `\N{` and `}`.
 * @returns The code point, or nothing when the name names no character.
 */
function namedCodePoint(name: string): number | undefined {
  codePointsByName ??= new Map(Array.from(characterNamesTable(), ([code, named]) => [named, code]));
  return codePointsByName.get(name.replace(/[a-z]/g, (letter) => letter.toUpperCase()));
}

/**
 * Reads `\N{…}` from just after its `N`, as ICU reads it: with the flag `x`, it passes over white
 * space and comments, in the name too.
 *
 * @param cursor - The cursor, just after the `N`. It ends just after the `}`.
 * @returns The code point the name names.
 * @throws UnreadablePattern, when there is no name in braces, or it names no character.
 */
export function readCharacterName(cursor: PatternCursor): number {
  if (cursor.takeSignificant() !== '{') {
    throw new UnreadablePattern('a \\N with no {');
  }
  let name = '';
  for (let char = cursor.takeSignificant(); char !== '}'; char = cursor.takeSignificant()) {
    if (char === undefined) {
      throw new UnreadablePattern('a \\N{ that does not close');
    }
    name += char;
  }
  const codePoint = namedCodePoint(name);
  if (codePoint === undefined) {
    throw new UnreadablePattern(`no character has the name ${name}`);
  }
  return codePoint;
}
