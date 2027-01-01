import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadFiles } from '../../test/unread-project.ts';
import { isFailedRead } from '../project/held-files.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import type { CompileOptions } from './compile.ts';
import { runSteps } from './compile-steps.ts';
import { compileDecisions, stepPreviews } from './step-preview.ts';
import type { CompileDecisions } from './step-preview.ts';

/** A titled document, one that takes its title from its text, and one that the compile leaves out. */
const PROJECT: FixtureOptions = {
  items: [
    { id: 'A', title: 'Alpha', text: 'one' },
    { id: 'U', text: 'Proper Nouns', children: [{ id: 'V', text: 'Verbs' }] },
    { id: 'X', text: 'Left out', include: false },
  ],
};

/** The file of an item's text. */
const textOf = (id: string) => `Files/Data/${id}/content.rtf`;

/** The steps of the fixture's compile, with each of its documents held by its path alone. */
async function unreadSteps(options?: CompileOptions) {
  const fixture = fixtureFiles(PROJECT);
  const unread = unreadFiles(fixture);
  const model = await readModel(await openInMemory(fixture.dir, unread.files));
  const runs = await runSteps(model, options);
  unread.asked.length = 0;
  const stateAfter = (step: string) => runs.find(({ id }) => id === step)!.state;
  return { runs, stateAfter, ...unread };
}

const titlesOf = ({ documents }: CompileDecisions) => documents.map(({ title }) => title);

/** What a call stopped with, which must be a read that failed. */
async function failedReadOf(call: Promise<unknown>): Promise<string> {
  const failed: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(isFailedRead(failed)).toBe(true);
  return String(failed);
}

describe('the previews before the render, over documents held by their path alone', () => {
  it('reads after Source only each document with no title, in binder order', async () => {
    const { stateAfter, asked } = await unreadSteps();
    expect(titlesOf(await compileDecisions(stateAfter('source')))).toEqual([
      'Draft',
      'Alpha',
      'Proper Nouns',
      'Verbs',
      'Left out',
    ]);
    expect(asked).toEqual([textOf('U'), textOf('V'), textOf('X')]);
  });

  it.each(['contents', 'section-types', 'styles'])(
    'reads after %s only the documents with no title that the compile takes',
    async (step) => {
      const { stateAfter, asked } = await unreadSteps();
      expect(titlesOf(await compileDecisions(stateAfter(step)))).toEqual([
        'Alpha',
        'Proper Nouns',
        'Verbs',
      ]);
      expect(asked).toEqual([textOf('U'), textOf('V')]);
    },
  );

  it('reads no document outside the compile group, which it does not list', async () => {
    const { stateAfter, asked } = await unreadSteps({ group: { kind: 'container', id: 'U' } });
    expect(titlesOf(await compileDecisions(stateAfter('contents')))).toEqual(['Verbs']);
    expect(asked).toEqual([textOf('V')]);
  });

  it.each(['source', 'contents'])(
    'stops after %s on a read that fails, which names its file, and reads again next time',
    async (step) => {
      const { stateAfter, locked } = await unreadSteps();
      const state = stateAfter(step);
      locked.add(textOf('U'));
      expect(await failedReadOf(compileDecisions(state))).toContain(refusalOf(textOf('U')));
      locked.clear();
      expect(titlesOf(await compileDecisions(state))).toContain('Proper Nouns');
    },
  );
});

describe('the previews of every step, over documents held by their path alone', () => {
  it('gives the same as over files read whole, and reads each document once', async () => {
    const { runs, asked } = await unreadSteps();
    const { dir, files: whole } = fixtureFiles(PROJECT);
    const previews = await stepPreviews(runs);
    expect(asked).toEqual(['U', 'V', 'X', 'A'].map(textOf));
    const model = await readModel(await openInMemory(dir, whole));
    expect(previews).toEqual(await stepPreviews(await runSteps(model)));
  });

  it('stops at the text of a document whose read fails, and names its file', async () => {
    const { runs, locked } = await unreadSteps();
    locked.add(textOf('A'));
    expect(await failedReadOf(stepPreviews(runs))).toContain(textOf('A'));
  });
});
