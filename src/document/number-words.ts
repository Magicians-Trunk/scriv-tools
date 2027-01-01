/**
 * Numbers in the words of a language, as macOS spells them: by the rules of Unicode's CLDR.
 * Scrivener's Help says that `<$w>`, `<$W>` and `<$t>` use the current language settings.
 */
import { LOCALE } from '../xml/dates.ts';
import { numberWordRules } from './number-word-rules.ts';
import { NUMBERING, readRuleSets } from './number-word-sets.ts';
import type { Rule, RulePart, RuleSets } from './number-word-sets.ts';

/** How a language spells its numbers. */
interface Speller {
  language: string;
  sets: RuleSets;
}

/** The languages whose rules CLDR keeps under the ID of another. */
const KEPT_UNDER = new Map([
  ['nb', 'no'],
  ['tl', 'fil'],
]);

/** The region whose Portuguese the bare ID holds. Each other region writes as Portugal does. */
const PORTUGUESE_OF = 'BR';

/** The IDs that CLDR can keep a language's rules under, the nearest first. */
function rulesIds(tag: string): string[] {
  const { language, script, region } = new Intl.Locale(tag).maximize();
  const kept = KEPT_UNDER.get(language) ?? language;
  const ids = [`${kept}_${region}`, `${kept}_${script}`];
  if (language === 'pt' && region !== PORTUGUESE_OF) {
    return [...ids, 'pt_PT'];
  }
  // The bare ID is in the language's usual script, which another script can't take words from.
  return new Intl.Locale(language).maximize().script === script ? [...ids, kept] : ids;
}

/** What spells the numbers of a language, or nothing where CLDR has no rules for it. */
async function spellerOf(language: string): Promise<Speller | undefined> {
  for (const id of rulesIds(language)) {
    const rules = await numberWordRules(id);
    if (rules !== undefined) {
      return { language, sets: readRuleSets(rules) };
    }
  }
  return undefined;
}

/** Whether a rule writes the rest of a number. */
const writesRest = ({ parts }: Rule): boolean =>
  parts.some((part) => part.kind === 'number' && part.of === 'rest');

/**
 * The rule of a set for a number: the last one that starts at it or before it. Where the number
 * has no rest, and that rule writes one, it is the rule before that.
 */
function ruleFor(rules: readonly Rule[], value: number): Rule {
  const at = rules.findLastIndex(({ base }) => base <= value);
  const rule = rules[at]!;
  const isBefore = writesRest(rule) && value % rule.divisor === 0 && rule.base % rule.divisor !== 0;
  return isBefore ? rules[at - 1]! : rule;
}

/** What a piece of a rule writes for a number. */
function partText(
  speller: Speller,
  set: string,
  { divisor }: Rule,
  part: RulePart,
  value: number,
): string {
  if (part.kind === 'text') {
    return part.text;
  }
  const quotient = Math.floor(value / divisor);
  if (part.kind === 'plural') {
    const { forms } = part;
    return (
      forms.get(new Intl.PluralRules(speller.language).select(quotient)) ?? forms.get('other')!
    );
  }
  const number = { quotient, rest: value % divisor, same: value }[part.of];
  const by = part.by || set;
  return by.startsWith('%')
    ? spelledBy(speller, by, number)
    : new Intl.NumberFormat(speller.language, { useGrouping: by.includes(',') }).format(number);
}

/** A number as a set writes it. */
function spelledBy(speller: Speller, set: string, value: number): string {
  const rule = ruleFor(speller.sets.get(set)!, value);
  return rule.parts.map((part) => partText(speller, set, rule, part, value)).join('');
}

/** What spells the numbers of each language, read once. */
const spellers = new Map<string, Promise<Speller | undefined>>();

/** What spells the numbers of a language, from the first read of it that did not fail. */
async function keptSpeller(language: string): Promise<Speller | undefined> {
  const kept = spellers.get(language) ?? spellerOf(language);
  spellers.set(language, kept);
  try {
    return await kept;
  } catch (error) {
    spellers.delete(language);
    throw error;
  }
}

/**
 * Whether the compile has number words in a language.
 *
 * @param language - The language and region, such as `fr-FR`.
 * @returns Whether CLDR has the rules for them.
 */
export const hasNumberWords = async (language: string): Promise<boolean> =>
  (await keptSpeller(language)) !== undefined;

/**
 * A number in the words of a language, or in US English where CLDR has no words for that language.
 *
 * @param value - The number, from 1.
 * @param language - The language and region, such as `fr-FR`.
 * @returns The words, such as `vingt-et-un`. German words have soft hyphens between their parts.
 */
async function numberWords(value: number, language: string): Promise<string> {
  const speller = (await keptSpeller(language)) ?? (await keptSpeller(LOCALE))!;
  return spelledBy(speller, NUMBERING, value);
}

/**
 * Where a word starts, for a capital there. A word goes on after a soft hyphen and an apostrophe,
 * and Georgian has no capital for the start of a word.
 */
const WORD_START = /(?<![\p{L}\p{M}][\u00AD'’]*)(?!\p{Script=Georgian})\p{L}/gu;

/** The number types that write a number in words: `w` one, `W` ONE and `t` One. */
export const IN_WORDS: ReadonlySet<string> = new Set(['w', 'W', 't']);

/**
 * A number in words, in the letter case of its number type.
 *
 * @param type - The number type, one of `IN_WORDS`.
 * @param value - The number, from 1.
 * @param language - The language and region, such as `fr-FR`.
 * @returns The words. The capitals are where macOS puts them.
 */
export async function wordedNumber(type: string, value: number, language: string): Promise<string> {
  const words = await numberWords(value, language);
  if (type === 'w') {
    return words;
  }
  return type === 'W'
    ? words.toUpperCase()
    : words.replace(WORD_START, (letter) => letter.toUpperCase());
}
