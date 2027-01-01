/**
 * The number words of Unicode's CLDR in a bundle, which has no installed package to read. The build
 * plugin of `number-words-plugin.ts` writes them into the bundle.
 */
import languages from 'virtual:scriv-tools/number-word-rules';
import type * as Local from './number-word-rules.ts';

/** The rules that spell out the numbers of a language, as Node's module gives them. */
export const numberWordRules: typeof Local.numberWordRules = async (id) =>
  (await languages[id]?.())?.default;
