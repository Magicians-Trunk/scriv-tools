/** The parts of the character formatting that a run of RTF sets itself, and so reads from no text before it. */
import type { CharacterFormat } from './rich-text.ts';
import { paragraphWord } from './rich-text-format.ts';
import type { RtfToken } from './rtf-syntax.ts';

/** The part of the character formatting that a word sets whole. */
const SET_WHOLE: ReadonlyMap<string, keyof CharacterFormat> = new Map([
  ['f', 'font'],
  ['fs', 'size'],
  ['b', 'bold'],
  ['i', 'italic'],
  ['cf', 'color'],
  ['cb', 'background'],
  ['kerning', 'kerning'],
]);

/** What a span sets that starts all of the character formatting over, with `\plain`. */
const ALL_SET = 'all';

/** The words of a paragraph's layout and its list marker that `paragraphWord` does not read. */
const LAYOUT_WORDS = new Set(['pard', 'tx', 'tqr', 'tqc', 'tqdec', 'listtext']);

/** Text that is only line ends, which RTF does not read as text. */
const LINE_ENDS = /^[\r\n]*$/;

/**
 * The parts of the character formatting that tokens set before their first character, so that they
 * read none of it from before them. It stops at the first token that can be more than formatting.
 */
export function setFirst(tokens: RtfToken[]): ReadonlySet<string> {
  const sets = new Set<string>();
  for (const token of tokens) {
    if (token.kind === 'text' && LINE_ENDS.test(token.text)) {
      continue;
    }
    // A list marker that starts its look over reads none, and the text after it starts as before it.
    if (token.kind === 'group' && setFirst(token.tokens).has(ALL_SET)) {
      continue;
    }
    if (token.kind !== 'control') {
      return sets;
    }
    const { word, parameter } = token;
    if (word === 'plain') {
      return sets.add(ALL_SET);
    }
    const part = SET_WHOLE.get(word);
    if (part !== undefined) {
      sets.add(part);
    } else if (!LAYOUT_WORDS.has(word) && !paragraphWord({}, word, parameter)) {
      return sets;
    }
  }
  return sets;
}

/**
 * The character formatting to put in effect before a span: what the span needs, and what is in effect
 * already in each part that the span sets itself.
 */
export function withoutSet(
  now: CharacterFormat,
  needed: CharacterFormat,
  sets: ReadonlySet<string>,
): CharacterFormat {
  if (sets.has(ALL_SET)) {
    return now;
  }
  const partsOf = (format: CharacterFormat, isSet: boolean) =>
    Object.fromEntries(Object.entries(format).filter(([part]) => sets.has(part) === isSet));
  return { ...partsOf(needed, false), ...partsOf(now, true) };
}
