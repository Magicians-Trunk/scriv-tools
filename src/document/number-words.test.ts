import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import * as bundled from './number-word-rules-browser.ts';
import { numberWordRules } from './number-word-rules.ts';
import { counterRules } from './number-word-sets.ts';
import { NUMBER_WORDS_MODULE, numberWordsPlugin } from './number-words-plugin.ts';
import { hasNumberWords, wordedNumber } from './number-words.ts';

/** A soft hyphen, which macOS puts between the parts of a German word. */
const SOFT = '\u00AD';

/** Numbers in small letters, in a language. */
const worded = (language: string, ...values: number[]) =>
  Promise.all(values.map((value) => wordedNumber('w', value, language)));

// macOS 27's NSNumberFormatter, in its spell-out style, gave each of these words.
describe('a number in words', () => {
  it('is in US English as macOS writes it', async () => {
    expect(await worded('en-US', 1, 13, 20, 21, 100, 121, 1234, 2_000_005)).toEqual([
      'one',
      'thirteen',
      'twenty',
      'twenty-one',
      'one hundred',
      'one hundred twenty-one',
      'one thousand two hundred thirty-four',
      'two million five',
    ]);
  });

  it('is in the language of the compile, by that language’s own rules', async () => {
    expect(await worded('fr-FR', 21, 71, 80, 200)).toEqual([
      'vingt-et-un',
      'soixante-et-onze',
      'quatre-vingts',
      'deux cents',
    ]);
    expect(await worded('de-DE', 21)).toEqual([`ein${SOFT}und${SOFT}zwanzig`]);
  });

  it('takes the words of the region, or of the script, before those of the language', async () => {
    expect(await worded('fr-CH', 71)).toEqual(['septante-et-un']);
    expect(await worded('pt-BR', 16)).toEqual(['dezesseis']);
    expect(await worded('pt-PT', 16)).toEqual(['dezasseis']);
    expect(await worded('pt-MZ', 16)).toEqual(['dezasseis']);
    expect(await worded('sr-Latn-RS', 1)).toEqual(['jedan']);
    expect(await worded('zh-TW', 10_000)).not.toEqual(await worded('zh-CN', 10_000));
  });

  it('takes the words of Norwegian for Bokmål', async () => {
    expect(await worded('nb-NO', 1)).toEqual(await worded('no', 1));
    expect(await hasNumberWords('nb-NO')).toBe(true);
  });

  it('takes the form of a word that its count asks for', async () => {
    const [one, two, five] = await worded('ru-RU', 1000, 2000, 5000);
    expect([one, two, five]).toEqual(['одна тысяча', 'две тысячи', 'пять тысяч']);
  });

  it('is in US English where the language has no words, or has them in another script', async () => {
    expect(await hasNumberWords('eu-ES')).toBe(false);
    expect(await hasNumberWords('kk-Arab-CN')).toBe(false);
    expect(await worded('eu-ES', 21)).toEqual(['twenty-one']);
  });

  it('is in digits past the last number that the language has a word for', async () => {
    expect(await worded('en-US', 1e15, 1e18)).toEqual([
      'one quadrillion',
      '1,000,000,000,000,000,000',
    ]);
    expect(await worded('hi-IN', 1e18)).toEqual(['10,00,00,00,00,00,00,00,000']);
  });

  it('has the capitals that macOS gives it', async () => {
    expect(await wordedNumber('W', 121, 'en-US')).toBe('ONE HUNDRED TWENTY-ONE');
    expect(await wordedNumber('t', 121, 'en-US')).toBe('One Hundred Twenty-One');
    // A word goes on after a soft hyphen and an apostrophe. Georgian has no such capital.
    expect(await wordedNumber('t', 21, 'de-DE')).toBe(`Ein${SOFT}und${SOFT}zwanzig`);
    expect(await wordedNumber('t', 21, 'fil-PH')).toBe('Dalawáng Pû’t Isá');
    expect(await wordedNumber('t', 1, 'ka-GE')).toBe('ერთი');
  });
});

/** The module of the languages as a build loads it. */
function languages(perLanguage?: boolean): string {
  const plugin = numberWordsPlugin(perLanguage === undefined ? {} : { perLanguage });
  return plugin.load(plugin.resolveId(NUMBER_WORDS_MODULE)!)!;
}

describe('the number words in a bundle', () => {
  it.each(['fr', 'de_CH', 'pl', 'zh_Hant'])('are those of the package for %s', async (id) => {
    expect(await bundled.numberWordRules(id)).toBe(counterRules((await numberWordRules(id))!));
  });

  it('are none for an ID that Unicode has no rules for', async () => {
    expect(await bundled.numberWordRules('eu')).toBeUndefined();
    expect(await numberWordRules('eu')).toBeUndefined();
  });

  it('are all in one file, or load one language at a time', () => {
    expect(languages()).toMatch(/^import \* as rules0 from /);
    expect(languages()).not.toContain('import(');
    expect(languages(true)).toMatch(/^export default \{/);
    expect(languages(true)).toMatch(/"fr": \(\) => import\("[^"]+fr-SpelloutRules\.txt\?/);
  });

  it('take the place of the module for Node, only where scriv-tools imports it', () => {
    const plugin = numberWordsPlugin();
    // Before the build's own resolver, which would find the module for Node first.
    expect(plugin.enforce).toBe('pre');
    const here = import.meta.dirname;
    expect(plugin.resolveId('./number-word-rules.ts', join(here, 'number-words.ts'))).toBe(
      join(here, 'number-word-rules-browser.ts'),
    );
    expect(plugin.resolveId('./number-word-rules.ts', join(here, 'other.ts'))).toBeUndefined();
    expect(plugin.resolveId('./number-word-rules.ts')).toBeUndefined();
    expect(plugin.resolveId('./a.ts', join(here, 'number-words.ts'))).toBeUndefined();
    expect(plugin.load('./a.ts')).toBeUndefined();
  });

  it('leave a file that a dev server serves by its own address to that server', () => {
    const plugin = numberWordsPlugin();
    const [path] = /[^"]+fr-SpelloutRules\.txt[^"]*/.exec(languages())!;
    expect(plugin.resolveId(path)).toBe(path);
    expect(plugin.resolveId(`/@fs${path}`)).toBeUndefined();
    // Vitest's cache names a file under the package from there, as in a public copy.
    expect(plugin.resolveId(path.slice(path.indexOf('/node_modules/')))).toBeUndefined();
  });

  it('hold only the rules that a count needs, as the text of a module', async () => {
    const plugin = numberWordsPlugin();
    const [path] = /[^"]+fr-SpelloutRules\.txt[^"]*/.exec(languages())!;
    const rules = counterRules((await numberWordRules('fr'))!);
    expect(plugin.load(path)).toBe(`export default ${JSON.stringify(rules)};`);
  });
});
