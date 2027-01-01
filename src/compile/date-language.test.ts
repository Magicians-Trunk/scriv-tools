import { expect, it } from 'vite-plus/test';
import { compileModel } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';
import { layouts } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { localLanguage } from '../xml/dates.ts';
import { readModel } from '../project/model.ts';

/** A language that neither a browser nor Node has dates in. */
const KLINGON = 'tlh';

/** The compile of a text in a language that the model keeps, and what it warns of. */
async function compiled(text: string, language: string, hasMetadata = false) {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'A', text }],
    format: (format) => {
      for (const layout of Object.values(layouts(format))) {
        layout.include = { ...layout.include, metadata: hasMetadata };
      }
    },
  });
  const warnings: CompileWarning[] = [];
  const written = await compileModel(
    { ...(await readModel(project)), language },
    { now: new Date(2026, 9, 31), onWarning: (warning) => void warnings.push(warning) },
  );
  return { written, warnings: warnings.map(({ message }) => message) };
}

/** The warning, which ends with the item where a document's own dates are in question. */
const WARNING =
  '“Dates in a language that this program has none for” (Placeholders): The program has no dates for this language, so the compile writes the dates and the times in US English. It is in the language Klingon';

it('is US English where the app has no dates in it, and the compile says so once', async () => {
  const text = 'On <$date:EEEE>, <$longdate> and <$createdDate:EEEE>';
  const { written, warnings } = await compiled(text, KLINGON);
  expect(written).toContain('On Saturday, October 31, 2026 and ');
  expect(warnings).toEqual([`${WARNING}.`]);
});

it('says so of the dates of a layout’s metadata', async () => {
  const { written, warnings } = await compiled('text', KLINGON, true);
  expect(written).toMatch(/Created:\t\w+ \d+, \d+ at /);
  expect(warnings).toEqual([`${WARNING}, in "A".`]);
});

it('says nothing where the text has no date, or the app has its dates', async () => {
  expect((await compiled('text', KLINGON)).warnings).toEqual([]);
  expect((await compiled('<$date:EEEE>', 'fr-FR')).warnings).toEqual([]);
  expect((await compiled('<$date:EEEE>', localLanguage())).warnings).toEqual([]);
});
