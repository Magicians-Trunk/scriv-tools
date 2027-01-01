import { describe, expect, it } from 'vite-plus/test';
import { placeholderToInsert } from './placeholder-to-insert.ts';
import { SETTINGS } from './register.ts';
import type { SettingId } from './setting-id.ts';

/** The text of a placeholder of the register, with `|` where the cursor goes. */
function textOf(id: SettingId) {
  const made = placeholderToInsert(SETTINGS.get(id)!);
  return made && `${made.text.slice(0, made.cursor)}|${made.text.slice(made.cursor)}`;
}
const NAMES = [...SETTINGS.values()].filter(({ group }) => group !== undefined);

describe('the text that puts a placeholder in', () => {
  it.each([
    ['placeholders-project/year', '<$year>|'],
    ['placeholders-numbers/upper-ahn', '<$AHN>|'],
    ['placeholders-pages/blank-page', '<$BLANK_PAGE>|'],
    ['placeholders-items/created-date', '<$createdDate>|'],
    ['placeholders-items/created-date-pattern', '<$createdDate:|>'],
    ['placeholders-items/level-title', '<$level|_title>'],
    ['placeholders-numbers/hn-level', '<$hn_level|>'],
    ['placeholders-numbers/restart-counter', '<$rst_|>'],
    ['placeholders-numbers/keyed-number', '<$n:|:>'],
    ['placeholders-pages/image-size', '<$img:|;w=;h=>'],
    ['placeholders-pages/include-placeholder-name', '<$include:<$custom:|>>'],
  ] as const)('is, for %s, %s', (id, text) => {
    expect(textOf(id)).toBe(text);
  });

  it('is one placeholder of the register, for each entry that names one', () => {
    const texts = NAMES.map((entry) => placeholderToInsert(entry)?.text);
    expect(texts.filter((text) => text !== undefined && !/^<\$.+>$/.test(text))).toEqual([]);
    expect(NAMES.filter((_entry, at) => texts[at] === undefined).map(({ name }) => name)).toEqual([
      'Escape: a backslash before a placeholder',
      'Placeholder inside a placeholder',
      'Document link on a placeholder',
      'A placeholder name in other capitals',
      "Names that Scrivener's program holds and its Help leaves out",
      'Language and region of the dates and the number words',
      'Dates in a language that this program has none for',
      'Number words in a language that Unicode has none for',
      'A count of all the kinds of text',
    ]);
  });
});
