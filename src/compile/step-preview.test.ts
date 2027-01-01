import { describe, expect, it } from 'vite-plus/test';
import { ITEMS } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { changedOrder, off, renderBefore, stepBefore } from '../../test/compile-orders.ts';
import { stylesOf } from '../steps/scrivener-steps.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { stepText } from './compile-evaluate.ts';
import { compileModel } from './compile.ts';
import { runSteps, runStepsFrom } from './compile-steps.ts';
import type { StepRun } from './compile-steps.ts';
import { stepPreviews } from './step-preview.ts';
import type { StepPreview } from './step-preview.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

const fixtureModel = async (): Promise<ScrivenerModel> =>
  readModel(await fixtureProject({ items: ITEMS }));

/** Each step's preview, by the step's ID. */
async function previewsOf(runs: StepRun[]): Promise<Record<string, StepPreview>> {
  const previews = await stepPreviews(runs);
  return Object.fromEntries(runs.map(({ id }, at) => [id, previews[at]!]));
}

/** The documents of a preview, none for a preview of text. */
const documentsOf = (preview: StepPreview | undefined) =>
  preview?.kind === 'decisions' ? preview.documents : [];

const HEADING = { id: 'T-HEADING', name: 'Heading' };
const SECTION = { id: 'T-SECTION', name: 'Section' };
const HEADING_LAYOUT = { id: 'L-HEADING', name: 'Heading' };
const TEXT_LAYOUT = { id: 'L-TEXT', name: 'Text Section' };

describe('stepPreviews', () => {
  it('shows what each step before the render decided, and the text from the render on', async () => {
    const model = await fixtureModel();
    const runs = await runSteps(model, OPTIONS);
    const previews = await previewsOf(runs);
    expect(previews.source).toEqual({
      kind: 'decisions',
      documents: [
        { id: 'DRAFT', title: 'Draft', level: 0 },
        { id: 'PART', title: 'Part', level: 1 },
        { id: 'INTRO', title: 'Intro', level: 2 },
        { id: 'UNTITLED', title: 'First line', level: 1 },
        { id: 'SKIPPED', title: 'Skipped', level: 1 },
      ],
      taken: false,
      textSteps: [],
    });
    expect(previews.contents).toEqual({
      kind: 'decisions',
      documents: [
        { id: 'PART', title: 'Part', level: 1 },
        { id: 'INTRO', title: 'Intro', level: 2 },
        { id: 'UNTITLED', title: 'First line', level: 1 },
      ],
      taken: true,
      textSteps: [],
    });
    expect(previews['section-types']).toMatchObject({
      documents: [
        { id: 'PART', sectionType: HEADING, layout: HEADING_LAYOUT },
        { id: 'INTRO', sectionType: SECTION, layout: TEXT_LAYOUT },
        { id: 'UNTITLED', sectionType: SECTION, layout: TEXT_LAYOUT },
      ],
    });
    expect(previews.styles).toMatchObject({ kind: 'decisions', styles: stylesOf(model) });
    expect(previews.styles).not.toHaveProperty('textOptions');
    expect(previews.options).toEqual({ kind: 'text', text: await stepText(runs[5]!.state) });
    expect(previews.write).toEqual({ kind: 'text', text: await compileModel(model, OPTIONS) });
  });

  it("gives each section type's layout as its own step gives it", async () => {
    const model = await fixtureModel();
    const runs = await runSteps(await changedOrder(model, (steps) => steps), OPTIONS);
    const previews = await previewsOf(runs);
    const layoutsAfter = (id: string) => documentsOf(previews[id]).map(({ layout }) => layout);
    expect(documentsOf(previews['section-types'])[0]?.sectionType).toEqual(HEADING);
    expect(layoutsAfter('section-types')).toEqual([undefined, undefined, undefined]);
    expect(layoutsAfter('layout:T-HEADING')).toEqual([HEADING_LAYOUT, undefined, undefined]);
    expect(layoutsAfter('styles')).toEqual([HEADING_LAYOUT, TEXT_LAYOUT, TEXT_LAYOUT]);
  });

  it('names no section type or layout that the project and format do not list', async () => {
    const model = await fixtureModel();
    model.project.sectionTypes.definitions = [];
    model.assignment.layouts.set('T-HEADING', 'AS-IS');
    const [, , sectionTypes] = await stepPreviews(await runSteps(model, OPTIONS));
    const [part] = documentsOf(sectionTypes);
    expect(part?.sectionType).toEqual({ id: 'T-HEADING' });
    expect(part?.layout).toEqual({ id: 'AS-IS' });
  });

  it('gives each document no section type when its section types part is off', async () => {
    const model = await fixtureModel();
    const ordered = await changedOrder(model, off('section-types'));
    const previews = await previewsOf(await runSteps(ordered, OPTIONS));
    const types = documentsOf(previews.styles).map(({ sectionType }) => sectionType);
    expect(types).toEqual([undefined, undefined, undefined]);
  });

  it('shows the text steps that ran before the parts of the render, moved after them', async () => {
    const model = await fixtureModel();
    const ordered = await changedOrder(model, renderBefore('format-replacements'));
    const runs = await runSteps(ordered, OPTIONS);
    const previews = await previewsOf(runs);
    expect(previews.placeholders).toMatchObject({ kind: 'decisions', textSteps: ['placeholders'] });
    expect(previews['project-replacements']).toMatchObject({
      textSteps: ['placeholders', 'project-replacements'],
    });
    expect(previews.styles).toMatchObject({ kind: 'decisions', styles: stylesOf(model) });
    const options = runs.find(({ id }) => id === 'options')!;
    expect(previews.options).toEqual({ kind: 'text', text: await stepText(options.state) });
    expect(previews.footnotes).toEqual({ kind: 'text', text: await compileModel(model, OPTIONS) });
  });

  it('shows the text at each step of a run that starts after the render', async () => {
    const model = await fixtureModel();
    const runs = await runSteps(model, OPTIONS);
    const before = runs.find(({ id }) => id === 'placeholders')!.state;
    const again = await runStepsFrom(model, 'project-replacements', before);
    expect((await stepPreviews(again)).map(({ kind }) => kind)).toEqual(again.map(() => 'text'));
  });

  it('shows no documents before Source runs', async () => {
    const model = await fixtureModel();
    const ordered = await changedOrder(model, stepBefore('source', 'write'));
    const [first] = await stepPreviews(await runSteps(ordered, OPTIONS));
    expect(first).toEqual({ kind: 'decisions', documents: [], taken: true, textSteps: [] });
  });

  it('gives the text options once the Options part runs before the last part', async () => {
    const model = await fixtureModel();
    const ordered = await changedOrder(model, stepBefore('options', 'styles'));
    const previews = await previewsOf(await runSteps(ordered, OPTIONS));
    expect(previews.options).toMatchObject({ textOptions: model.settings.text });
    expect(previews.options).not.toHaveProperty('styles');
    expect(previews.styles).toMatchObject({ kind: 'text' });
  });

  it('gives each warning once, as the compile does, and none for a step before the render', async () => {
    const model = await readModel(
      await fixtureProject({
        items: ITEMS,
        compile: (settings) =>
          void (settings.formats[0]!.frontAndBackMatter = {
            defaultFront: { add: true, folderId: 'PART' },
          }),
      }),
    );
    const compiled: string[] = [];
    await compileModel(model, {
      ...OPTIONS,
      onWarning: ({ message }) => void compiled.push(message),
    });
    expect(compiled).toHaveLength(1);
    const heard: string[] = [];
    const runs = await runSteps(model, {
      ...OPTIONS,
      onWarning: ({ message }) => void heard.push(message),
    });
    await stepPreviews(runs);
    expect(heard).toEqual(compiled);
  });
});
