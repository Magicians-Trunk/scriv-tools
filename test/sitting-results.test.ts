/** What Scrivener 3.5.2 refused to compile in part D of the sitting, which stops here too. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { emptyMetadata } from '../src/binder/binder-item.ts';
import { stopOnNothing } from '../src/compile/compile-contents.ts';
import { compileModel } from '../src/compile/compile.ts';
import { flatten } from '../src/project/project.ts';
import { GROUPS, groupsCompile, off, REFUSED } from './sitting-groups.ts';

// Scrivener compiled the sitting on a Mac in New York, and its searches count back from the day there.
beforeAll(() => {
  vi.stubEnv('TZ', 'America/New_York');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Every document of the Draft folder that a whole compile writes, in order. */
const EVERY = [
  'Opening',
  'Group Folder',
  'Ticked',
  'Ticked copy',
  'Unticked',
  'Never',
  'Red Draft',
  'Made Today',
  'Status Only',
  'Phrase',
  'Apart',
  'Whole',
  'Curly',
  'Broken',
  'Type One',
  'Type Two',
  'Type Three',
  'Back Markdown Page',
];

/** Those documents without these. */
const without = (...titles: string[]) => EVERY.filter((title) => !titles.includes(title));

/** The titles that Scrivener wrote for each compile of `GROUPS`, in order. */
const TITLES: Record<string, string[]> = {
  '01-collection-loose': ['Ticked', 'Outside Note'],
  '02-collection-loose-draft': ['Ticked'],
  '03-search-group': ['Ticked', 'Ticked copy', 'Outside Note'],
  '03b-search-group-complete': ['Ticked', 'Ticked copy', 'Outside Note'],
  '04-selection-outside': ['Red Draft', 'Outside Note'],
  '06-no-label': without('Never', 'Red Draft', 'Back Markdown Page'),
  '06b-no-status': without('Red Draft', 'Status Only', 'Back Markdown Page'),
  '07-filter-selection': ['Group Folder', 'Red Draft'],
  '08-filter-search': ['Ticked', 'Ticked copy'],
  '09-ready-untouched': ['Ticked', 'Ticked copy'],
  '10-ready-yes': ['Ticked', 'Ticked copy'],
  '10b-ready-no': without('Ticked', 'Ticked copy', 'Back Markdown Page'),
  '10c-checked-yes': without('Unticked', 'Back Markdown Page'),
  '10d-checked-no': ['Unticked'],
  '11b-no-label-after': without('Red Draft', 'Back Markdown Page'),
  '12-duplicates': ['Ticked', 'Ticked copy'],
  '12b-changed': ['Red Draft', 'Made Today'],
  '12c-made': ['Made Today'],
  '12f-quote': ['Curly'],
  '13-search-all-words': ['Phrase', 'Apart'],
  '13b-search-exact-phrase': ['Phrase'],
  '13c-search-whole-word': ['Whole'],
  '13d-search-regex': ['Ticked', 'Ticked copy', 'Left Out'],
  '13e-search-included': ['Ticked', 'Ticked copy'],
  '13g-scope-excluded': ['Left Out'],
  '14-list-none': without('Ticked', 'Ticked copy', 'Back Markdown Page'),
  '15-locked-back-mmd': EVERY,
};

/** The titles that a compile writes, in order. */
const titlesIn = (text: string) => [...text.matchAll(/^# (.+)$/gm)].map(([, title]) => title);

describe('the compile groups and filters that the sitting compiled', () => {
  it.each(GROUPS)('compile the documents of $file, in order', async (given) => {
    const { model, options } = await groupsCompile(given);
    await stopOnNothing(model, options);
    expect(titlesIn(await compileModel(model, options))).toEqual(TITLES[given.file]);
  });

  it.each(REFUSED)('stops $file, which Scrivener refused', async ({ next, ...given }) => {
    const { model, options } = await groupsCompile(given);
    await expect(stopOnNothing(model, options)).rejects.toThrow(
      `There is nothing to compile. ${next}`,
    );
  });
});

describe('stopOnNothing', () => {
  it.each([
    ['Included', false, 'Include in Compile on. Turn it on for a document'],
    ['Excluded', true, 'Include in Compile off. Turn it off for a document'],
    ['All', false, 'Include in Compile on. Turn it on for a document'],
  ])('names what %s documents need', async (scope, included, next) => {
    const { model, options } = await groupsCompile({ file: '', filter: off, scope });
    for (const item of flatten(model.project.binder)) {
      item.metadata = { ...emptyMetadata(), ...item.metadata, includeInCompile: included };
    }
    await expect(stopOnNothing(model, options)).rejects.toThrow(
      `There is nothing to compile. The compile group has no document with ${next}`,
    );
  });

  it('goes on with the Draft folder where a caller names no group', async () => {
    const { model } = await groupsCompile({ file: '', filter: off });
    await expect(stopOnNothing(model)).resolves.toBeUndefined();
  });
});
