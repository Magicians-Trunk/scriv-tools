import { describe, expect, it } from 'vite-plus/test';
import { compileProject } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { roundTrip } from '../../test/round-trip.ts';
import { readModel } from '../project/model.ts';
import { compileModel, readText } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';

/** The compile of a page in a language, and what it warns of. */
async function compiled(text: string, language: string) {
  const warnings: CompileWarning[] = [];
  const project = await fixtureProject({ items: [{ id: 'P', title: 'Page', text }] });
  const onWarning = (warning: CompileWarning) => warnings.push(warning);
  const written = await compileProject(project, { language, onWarning });
  return { written, warnings: warnings.map(({ message }) => message) };
}

describe('the number words of a compile', () => {
  it('are in the language that the compile is given, with no warning', async () => {
    const { written, warnings } = await compiled('<$w> <$W> <$t>|<$w:a:k>, <$w#a:k>|', 'fr-FR');
    expect(written).toContain('un UN Un|un, un|');
    expect(warnings).toEqual([]);
  });

  it('are in the language of the model, where the options give none', async () => {
    const project = await fixtureProject({ items: [{ id: 'P', title: 'Page', text: 'a <$w>' }] });
    const model = { ...(await readModel(project)), language: 'fr-FR' };
    expect(await compileModel(model)).toContain('a un');
    expect(await readText(model, project.binder[0]!.children[0]!)).toContain('a un');
    expect(await compileModel(model, { language: 'it-IT' })).toContain('a uno');
  });

  it('are in US English where the language has none, and the compile says so', async () => {
    const { written, warnings } = await compiled('<$w> <$w>', 'eu-ES');
    expect(written).toContain('one two');
    expect(warnings).toEqual([
      expect.stringContaining('The compile has no number words for this language'),
    ]);
  });

  it('come back as their placeholder, with an edit beside them', async () => {
    const trip = await roundTrip({
      a: { text: 'Part <$w> of the book' },
      language: 'fr-FR',
      change: ['un of the book', 'un of the tale'],
    });
    expect(trip.text).toEqual(['Part <$w> of the tale']);
    expect(trip.again).toBe(trip.file);
  });
});
