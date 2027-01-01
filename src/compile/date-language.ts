/** The language that a compile writes its dates and its times in. */
import { isLanguage } from '../xml/dates.ts';
import type { CompileInput } from '../project/model.ts';

/** The language of the dates where the program has none in the language of the compile. */
const FALLBACK = 'en-US';

/** The name of a language in English, as a warning gives it, such as `Welsh (United Kingdom)`. */
const nameOf = (language: string): string =>
  new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' }).of(language)!;

/**
 * The language of a date or a time that the compile now writes. A browser has dates in fewer
 * languages than Node has. Where it has none, the date is in US English, and the compile warns.
 *
 * @param input - The language of the compile, and what the compile warns of.
 * @returns The language to write the date in.
 */
export function dateLanguage({
  language,
  leftOut,
}: Pick<CompileInput, 'language' | 'leftOut'>): string {
  if (isLanguage(language)) {
    return language;
  }
  leftOut.add('placeholders-project/dates-language', `the language ${nameOf(language)}`);
  return FALLBACK;
}
