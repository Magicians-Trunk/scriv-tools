import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadFiles } from '../../test/unread-project.ts';
import type { StepRun } from './compile-steps.ts';
import { scrivenerSteps, sectionTypesInUse } from '../steps/scrivener-steps.ts';
import { isFailedRead } from '../project/held-files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { compileOrder } from './compile-contents.ts';
import { runSteps, runStepsFrom, stateBefore } from './compile-steps.ts';
import { stateDocument } from './step-state.ts';

/** The file of the text of the item with no title. */
const UNTITLED = 'Files/Data/U/content.rtf';

/** The fixture's model, with each of its documents held by its path alone. */
async function unreadDocuments(options: FixtureOptions) {
  const fixture = fixtureFiles(options);
  const unread = unreadFiles(fixture);
  const model = await readModel(await openInMemory(fixture.dir, unread.files));
  unread.asked.length = 0;
  return { model, ...unread };
}

/** Two documents, one with no title. */
const ITEMS: FixtureOptions['items'] = [
  { id: 'A', title: 'Alpha', text: 'one' },
  { id: 'U', text: 'Proper Nouns' },
];

/** The steps that ran, by their IDs. */
const idsOf = (runs: StepRun[]) => runs.map(({ id }) => id);

/** The steps of a model run again from the second, after a run of them all. */
async function runAgain(model: ScrivenerModel) {
  const [first, second] = await runSteps(model);
  return idsOf(await runStepsFrom(model, second!.id, first!.state));
}

/** The steps of a model, each by the call that gives it. */
const CALLS: [string, (model: ScrivenerModel) => Promise<unknown>][] = [
  ['compileOrder', async (model) => (await compileOrder(model)).map(({ id }) => id)],
  ['sectionTypesInUse', sectionTypesInUse],
  ['scrivenerSteps', scrivenerSteps],
  ['runSteps', async (model) => idsOf(await runSteps(model))],
  [
    'stateBefore',
    async (model) => stateDocument(await stateBefore(model, 'write', { now: new Date(0) })),
  ],
  ['runStepsFrom', runAgain],
];

describe('the steps of a compile, over documents held by their path alone', () => {
  it.each(CALLS)('%s reads no document', async (_name, call) => {
    const { model, asked } = await unreadDocuments({ items: ITEMS });
    const given = await call(model);
    expect(asked).toEqual([]);
    const { dir, files } = fixtureFiles({ items: ITEMS });
    const whole = await call(await readModel(await openInMemory(dir, files)));
    expect(given).toEqual(whole);
  });

  it('names the items in compile order, and the steps of the section types', async () => {
    const { model } = await unreadDocuments({ items: ITEMS });
    expect((await compileOrder(model)).map(({ id }) => id)).toEqual(['A', 'U']);
    const layouts = (await scrivenerSteps(model)).flatMap((step) =>
      step.type === 'layout' ? [step.settings] : [],
    );
    const used = await sectionTypesInUse(model);
    expect(used).not.toEqual([]);
    expect(layouts.map(({ sectionType, unused }) => ({ sectionType, unused }))).toEqual([
      ...used.map((sectionType) => ({ sectionType, unused: undefined })),
      { sectionType: 'T-HEADING', unused: true },
    ]);
  });
});

describe('an untitled folder as both front and back matter, held by its path alone', () => {
  const BOTH: FixtureOptions = {
    items: [{ id: 'A', title: 'Alpha', text: 'one' }],
    topLevel: [{ id: 'U', type: 'Folder', text: 'Proper Nouns', children: [] }],
    compile: (settings) =>
      void (settings.formats[0]!.frontAndBackMatter = {
        defaultFront: { add: true, folderId: 'U' },
        defaultBack: { add: true, folderId: 'U' },
      }),
  };

  it('stops the list of items, and reads that folder alone to name it', async () => {
    const { model, asked } = await unreadDocuments(BOTH);
    const stopped: unknown = await compileOrder(model).catch((error: unknown) => error);
    expect(stopped).toBeInstanceOf(UnsupportedError);
    expect(String(stopped)).toContain('the folder “Proper Nouns” as both front and back matter');
    expect(asked).toEqual([UNTITLED]);
  });

  it('gives a read that fails, in place of the stop', async () => {
    const { model, locked } = await unreadDocuments(BOTH);
    locked.add(UNTITLED);
    const failed: unknown = await scrivenerSteps(model).catch((error: unknown) => error);
    expect(isFailedRead(failed)).toBe(true);
    expect(String(failed)).toContain(refusalOf(UNTITLED));
  });
});

describe('a matter folder inside the Draft, held by its path alone', () => {
  it('reads nothing to name it, since nobody hears the warning', async () => {
    const { model, asked } = await unreadDocuments({
      items: [
        { id: 'A', title: 'Alpha', text: 'one' },
        { id: 'U', type: 'Folder', text: 'Proper Nouns', children: [{ id: 'B', title: 'Beta' }] },
      ],
      compile: (settings) =>
        void (settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'U' },
          defaultBack: { folderId: '' },
        }),
    });
    expect((await compileOrder(model)).map(({ id }) => id)).toEqual(['B', 'A', 'U']);
    expect(asked).toEqual([]);
  });
});
