import { describe, expect, it } from 'vite-plus/test';
import { fromFolder, inUse, modelOf } from '../../test/ingested-folder.ts';
import type { blank } from '../../test/ingested-folder.ts';
import { typed } from '../../test/typed-sections.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileModel } from './compile.ts';

/** The compile of typed texts, and what it warns of. */
async function warned(texts: readonly string[], make = fromFolder, around = {}) {
  const model = await modelOf(await typed(texts, around, make), 'GitHub');
  const warnings: CompileWarning[] = [];
  const text = await compileModel(model, { onWarning: (each) => warnings.push(each) });
  return { text, said: warnings.map(({ message }) => message) };
}

describe('two sections that a line break alone stands between', () => {
  it('are named, and stay in the file as they are', async () => {
    const { text, said } = await warned(['Mine.', 'My words.']);
    expect(text).toBe('Mine.  \nMy words.');
    expect(said).toEqual([
      'The compile writes a line break alone between "A" and "B", so Markdown reads the end of the one and the start of the other as one paragraph. To keep them apart, give the last paragraph of "A" space after it, or choose Empty line as the separator in the format\'s Separators pane (L&L manual 24.4.2, Separator Settings).',
    ]);
  });

  it('are named once, with the count of the places', async () => {
    const { said } = await warned(['One.\n\nTwo.', 'Three.\n\nFour.', 'Five.']);
    expect(said).toEqual([
      expect.stringMatching(/between "A" and "B".* in 2 places, and this is the first\./),
    ]);
  });

  it.each<[string, string[], typeof blank, object]>([
    ['an empty line stands between them', ['Mine.', 'My words.'], inUse, {}],
    ['the second starts with a heading', ['Mine.', 'My words.'], fromFolder, { titles: true }],
    ['a code block ends the first', ['```\nx\n```', 'My words.'], fromFolder, {}],
    ['the second has no words', ['Mine.', ''], fromFolder, {}],
  ])('are not named where %s', async (_, texts, make, around) => {
    expect((await warned(texts, make, around)).said).toEqual([]);
  });
});
