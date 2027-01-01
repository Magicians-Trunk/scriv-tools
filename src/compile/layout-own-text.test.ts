import { describe, expect, it } from 'vite-plus/test';
import { field } from '../../test/fixture.ts';
import { PICTURE } from '../../test/setting-trial.ts';
import { writesOwnText } from './layout-own-text.ts';
import type { OwnTextFields } from './layout-own-text.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import type { OwnBlocks } from './own-blocks.ts';
import type { LayoutLine } from './layout-lines.ts';

const line = (text: string): LayoutLine => (text === '' ? [] : [{ kind: 'text', text }]);
const lines = (...texts: string[]) => texts.map(line);
/** A prefix or suffix of this RTF, before the compile renders it. */
const own = (rtf: string): OwnBlocks => ({ document: field(rtf), styles: [] });

describe('writesOwnText', () => {
  /** A layout that writes the item's text and nothing of its own, as Text Only does. */
  const textOnly: OwnTextFields = {
    includeMetadata: false,
    titles: { typedPrefix: [], typedSuffix: [] },
    prefixLines: lines(''),
    suffixLines: [],
    uppercasedWords: 0,
    blankLineSeparator: '',
  };
  const writes = (changes: Partial<OwnTextFields>) => writesOwnText({ ...textOnly, ...changes });

  it('finds no text of its own in a layout that writes only what the item gives', () => {
    expect(writes({})).toBe(false);
    const whole = { ...textOnly, includeTitles: true, includeSynopsis: true, includeNotes: true };
    expect(writesOwnText(whole)).toBe(false);
  });

  it.each<[string, Partial<OwnTextFields>]>([
    ['the metadata', { includeMetadata: true }],
    ['a title prefix', { titles: { typedPrefix: readPlaceholders('Part '), typedSuffix: [] } }],
    ['a title suffix', { titles: { typedPrefix: [], typedSuffix: readPlaceholders('.') } }],
    ['a prefix', { prefixLines: lines('Part') }],
    ['a suffix', { suffixLines: lines('', '') }],
    ['a picture alone as the prefix', { prefixBlocks: own(PICTURE) }],
    ['a picture alone as the suffix', { suffixBlocks: own(PICTURE) }],
    ['capitals', { uppercasedWords: 3 }],
    ['text for each empty line', { blankLineSeparator: '#' }],
  ])('finds text of its own in a layout that writes %s', (_, changes) => {
    expect(writes(changes)).toBe(true);
  });
});
