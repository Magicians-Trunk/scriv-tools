/**
 * Each test compiles as on a computer in US English, the language of the samples that Scrivener
 * compiled, whatever computer runs the tests. A test of another language gives it to the compile.
 */
import { vi } from 'vite-plus/test';
import type * as Dates from '../src/xml/dates.ts';

vi.mock('../src/xml/dates.ts', async (original) => {
  const dates = await original<typeof Dates>();
  return { ...dates, localLanguage: () => dates.LOCALE };
});
