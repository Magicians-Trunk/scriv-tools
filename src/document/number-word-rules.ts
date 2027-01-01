/**
 * The number words of Unicode's CLDR, from the files of `cldr-rbnf`. A bundle takes
 * `number-word-rules-browser.ts` in place of this file, and holds the rules itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** The folder of the rules. */
export const rulesFolder = (): string =>
  join(dirname(createRequire(import.meta.url).resolve('cldr-rbnf/package.json')), 'rbnf');

/** What follows a language's ID in the name of its file. */
export const RULES_FILE = '-SpelloutRules.txt';

/**
 * The rules that spell out the numbers of a language.
 *
 * @param id - The ID that CLDR keeps the language under, such as `fr` or `zh_Hant`.
 * @returns The text of its rules. None where CLDR has no such ID.
 */
export async function numberWordRules(id: string): Promise<string | undefined> {
  const file = join(rulesFolder(), `${id}${RULES_FILE}`);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}
