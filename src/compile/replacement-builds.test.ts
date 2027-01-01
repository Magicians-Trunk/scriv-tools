/** How often a compile builds the pattern of a replacement, counted, whatever the number of texts. */
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { compileModel } from './compile.ts';
import { literalPattern } from './literal-pattern.ts';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';
import type { Replacement } from './replacements.ts';

vi.mock(import('./literal-pattern.ts'), async (real) => {
  const held = await real();
  return { literalPattern: vi.fn<typeof held.literalPattern>(held.literalPattern) };
});
vi.mock(import('./icu-pattern.ts'), async (real) => {
  const held = await real();
  return { readIcuPattern: vi.fn<typeof held.readIcuPattern>(held.readIcuPattern) };
});
vi.mock(import('./icu-regexp.ts'), async (real) => {
  const held = await real();
  return { ...held, patternRegExp: vi.fn<typeof held.patternRegExp>(held.patternRegExp) };
});

afterEach(() => vi.clearAllMocks());

/** Compiles a project of `count` documents with one replacement, and counts what it builds. */
async function builds(count: number, row: Replacement) {
  const { dir, files } = fixtureFiles({
    items: Array.from({ length: count }, (_, at) => ({ id: `D${at}`, title: 'T', text: 'a word' })),
    format: (format) => void (format.replacements = []),
    compile: ({ projectSettings }) => void (projectSettings.replacements = [row]),
  });
  const model = await readModel(await openInMemory(dir, files));
  vi.clearAllMocks();
  const text = await compileModel(model, { onLeftAsWritten: () => {} });
  expect(text.split('a thing')).toHaveLength(count + 1);
  return [literalPattern, readIcuPattern, patternRegExp].map(
    (made) => vi.mocked(made).mock.calls.length,
  );
}

describe('the pattern of a replacement', () => {
  it.each<[string, Replacement, number[]]>([
    ['plain text', { replace: 'word', with: 'thing' }, [1, 0, 0]],
    [
      'plain text in its own case',
      { replace: 'word', with: 'thing', caseSensitive: true },
      [1, 0, 0],
    ],
    ['plain text with Whole Word', { replace: 'word', with: 'thing', wholeWord: true }, [1, 0, 0]],
    ['text with $@', { replace: 'w$@d', with: 'thing$@' }, [2, 0, 0]],
    ['a regular expression', { replace: 'w(o)rd', with: 'thing', regex: true }, [0, 1, 1]],
  ])('is built once in a compile of many documents, for %s', async (_, row, built) => {
    expect(await builds(2, row)).toEqual(built);
    expect(await builds(30, row)).toEqual(built);
  });

  it('is read once, and made for each text, where it finds word boundaries by the text', async () => {
    const row = { replace: String.raw`(?w)\bword\b`, with: 'thing', regex: true };
    const [, read, made] = await builds(30, row);
    expect(read).toBe(1);
    expect(made).toBeGreaterThanOrEqual(30);
  });
});
