import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { compileInput, readModel } from '../project/model.ts';
import { findItem } from '../project/project.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { Placeholders } from './placeholders.ts';
import type { Replacement } from './replacements.ts';
import { finishText } from './text-steps.ts';

const input = compileInput(
  await readModel(await fixtureProject({ items: [{ id: 'A', title: 'Alpha' }] })),
);
const item = findItem(input.index, 'A');
const names = { projectTitle: '', abbreviatedTitle: '', author: '', forename: '', surname: '' };

/** Runs the project's replacements, then the late placeholders, and gives each text filled between. */
async function replaced(text: BoundText, replacements: Replacement[]) {
  const placeholders = new Placeholders(input, names);
  const fill = vi.spyOn(placeholders, 'evaluateFrom');
  const model = { ...input, settings: { ...input.settings, replacements } };
  const chain = ['project-replacements', 'late-placeholders'] as const;
  const done = await finishText(text, item, chain, placeholders, model);
  return { text: done.text.text, filled: fill.mock.calls.map(([changed]) => changed.text) };
}

describe('the placeholders that a replacement writes', () => {
  it('are filled in only after each replacement that changes the text, and never one switched off', async () => {
    expect(
      await replaced(BoundText.of('alpha'), [
        { replace: 'alpha', with: 'beta', ignore: true },
        { replace: 'gamma', with: 'delta' },
        { replace: 'alpha', with: 'beta' },
      ]),
    ).toEqual({ text: 'beta', filled: ['beta'] });
  });

  it('take the replacements after them', async () => {
    expect(
      await replaced(BoundText.of('name'), [
        { replace: 'name', with: '<$title>' },
        { replace: 'Alpha', with: 'Omega' },
      ]),
    ).toEqual({ text: 'Omega', filled: ['<$title>', 'Omega'] });
  });

  it("are not filled in where only the layout's text changes", async () => {
    const text = BoundText.join(['own ', BoundText.deferred('layout')]);
    expect(await replaced(text, [{ replace: 'layout', with: 'format' }])).toEqual({
      text: 'own format',
      filled: [],
    });
  });
});
