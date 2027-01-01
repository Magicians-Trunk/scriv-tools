/**
 * The matches of a replace across the project in one text, as Scrivener's replace matches them, and
 * what goes in the place of each: the replacement, with the groups of a regular expression that it
 * names.
 */
import { EditError } from '../edit/edit-pieces.ts';
import type { ProjectReplace } from './project-replace.ts';
import { foldSearchText, patternOf, phrasePattern, placesOf } from './search-query.ts';
import type { SearchPattern } from './search-query.ts';

/** A match, and what goes in its place. */
export interface Match {
  from: number;
  to: number;
  text: string;
}

/** `$$`, `$&`, `$<name>`, or `$1` to `$99`, in what replaces a pattern's matches. */
const PART = /\$(?:\$|&|<(?<name>[^>]*)>|(?<number>\d{1,2}))/gu;

/**
 * What replaces a regular expression's match, as Scrivener's Perl-style `$1` names a group. `$1` to
 * `$99` names a numbered group, `$<name>` a named one, `$&` all of the match and `$$` a dollar
 * sign. Each is as the text holds what it matched. One that the pattern does not have stays as the
 * person typed it. The exception is `$12` with no twelfth group, which is the first and a `2`. Each
 * number is the group's number as ICU counts it, which `numbers` turns into the pattern's own.
 */
function expanded(
  by: string,
  match: RegExpExecArray,
  { groups: numbers, names, lost }: SearchPattern['pattern'],
  text: string,
): string {
  const indices = match.indices!;
  const slice = (at: [number, number] | undefined) => (at ? text.slice(at[0], at[1]) : '');
  const isGroup = (number: number) => number > 0 && number < numbers.length;
  const group = (number: number) => {
    if (lost.has(number)) {
      throw new EditError(
        `Group ${names[number] ?? number} of the regular expression repeats, and can be without text. Leave it out of what replaces the match.`,
      );
    }
    return slice(indices[numbers[number]!]);
  };
  const partOf = (
    [typed]: RegExpExecArray,
    { name, number }: Record<string, string | undefined>,
  ) => {
    if (typed === '$$') {
      return '$';
    }
    if (typed === '$&') {
      return slice(indices[0]);
    }
    if (name !== undefined) {
      const named = names.indexOf(name);
      return named > 0 ? group(named) : typed;
    }
    if (isGroup(Number(number))) {
      return group(Number(number));
    }
    const first = Number(number![0]);
    return number!.length === 2 && isGroup(first) ? `${group(first)}${number![1]}` : typed;
  };
  let made = '';
  let after = 0;
  for (const part of by.matchAll(PART)) {
    made += `${by.slice(after, part.index)}${partOf(part, part.groups!)}`;
    after = part.index + part[0].length;
  }
  return `${made}${by.slice(after)}`;
}

/**
 * Each match a replace makes in a text, and what goes in its place, no two that overlap and none
 * empty. The replace compares the text as the search compares it, so every place is the text's
 * own.
 */
export function matcher({ settings, with: by }: ProjectReplace): (text: string) => Match[] {
  if (settings.operator === 'RegEx') {
    const { matchesIn, pattern } = patternOf(settings.search, settings.caseSensitive, 'd');
    const fold = (text: string) => foldSearchText(text, { ...settings, caseSensitive: true });
    return (text) =>
      matchesIn(fold(text)).flatMap((match) =>
        match[0] === ''
          ? []
          : [
              {
                from: match.index,
                to: match.index + match[0].length,
                text: expanded(by, match, pattern, text),
              },
            ],
      );
  }
  const fold = (text: string) => foldSearchText(text, { ...settings, caseSensitive: true });
  const whole = settings.operator === 'WholeWord';
  const phrase = phrasePattern(fold(settings.search), settings, whole);
  return (text) => placesOf(fold(text), phrase).map(([from, to]) => ({ from, to, text: by }));
}
