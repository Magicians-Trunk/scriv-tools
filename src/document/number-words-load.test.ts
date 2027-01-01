import { expect, it, vi } from 'vite-plus/test';
import type * as Rules from './number-word-rules-browser.ts';
import { wordedNumber } from './number-words.ts';

const load = vi.hoisted(() => vi.fn<typeof Rules.numberWordRules>());
vi.mock('./number-word-rules-browser.ts', () => ({ numberWordRules: load }));

it('loads a language again after a load of it failed', async () => {
  const { numberWordRules } = await vi.importActual<typeof Rules>('./number-word-rules-browser.ts');
  load.mockRejectedValueOnce(new Error('The file did not load.'));
  load.mockImplementation(numberWordRules);
  await expect(wordedNumber('w', 2, 'fr-FR')).rejects.toThrow('The file did not load.');
  expect(await wordedNumber('w', 2, 'fr-FR')).toBe('deux');
  const loads = load.mock.calls.length;
  // A load that did not fail stays.
  expect(await wordedNumber('w', 3, 'fr-FR')).toBe('trois');
  expect(load).toHaveBeenCalledTimes(loads);
});
