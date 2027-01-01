import { describe, expect, it } from 'vite-plus/test';
import { ITEMS } from '../../test/compile-project.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import {
  changedOrder,
  inOrder,
  off,
  orderedAs,
  stepBefore,
  toolFor,
} from '../../test/compile-orders.ts';
import { layoutStepId, sectionTypesInUse } from '../steps/scrivener-steps.ts';
import { STEP_TYPES } from '../steps/step-types.ts';
import { stepOutput } from '../steps/step-output.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { compileModel, readText } from './compile.ts';
import { stepText } from './compile-evaluate.ts';
import { runSteps, runStepsFrom, startState, stateBefore } from './compile-steps.ts';
import type { CompileStep } from './compile-order.ts';
import { STEP_STATE_VERSION, stateDocument } from './step-state.ts';
import type { StepRun } from './compile-steps.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

/** The fixture's model, with a document that holds a counter and a footnote. */
async function fixtureModel(): Promise<ScrivenerModel> {
  const counted = { id: 'N', title: 'Noted', text: `Count <$n> and ${footnote('A note.')}` };
  return await readModel(await fixtureProject({ items: [...ITEMS, counted] }));
}

/** The text after the last step of a run. */
const lastText = (runs: StepRun[]) => stepText(runs.at(-1)!.state);

/** The compiled text of the model, with its steps in Scrivener's order changed by each `change`. */
async function compiledBy(
  model: ScrivenerModel,
  ...changes: ((steps: CompileStep[]) => CompileStep[])[]
): Promise<string> {
  const steps = changes.reduce((held, change) => change(held), await orderedAs(model));
  return await lastText(await runSteps(inOrder(model, steps), OPTIONS));
}

/** The text after the step with this ID. */
function textAfter(runs: StepRun[], id: string): Promise<string> {
  return stepText(runs.find((run) => run.id === id)!.state);
}

/** A check of an order that stops each compile. */
function checkStart(): never {
  throw new Error('Not yet.');
}

describe('runSteps', () => {
  it("runs Scrivener's steps in order, and the last writes what the compile writes", async () => {
    const model = await fixtureModel();
    const runs = await runSteps(model, OPTIONS);
    expect(runs.map(({ id }) => id)).toEqual(STEP_TYPES);
    expect(await lastText(runs)).toBe(await compileModel(model, OPTIONS));
  });

  it('gives the text after each step', async () => {
    const runs = await runSteps(await fixtureModel(), OPTIONS);
    expect(await textAfter(runs, 'source')).toBe('');
    expect(await textAfter(runs, 'contents')).toBe(
      'Hello “world” — fine… – it’s\n\nFirst line\nmore\n\nCount <$n> and [^cf1]',
    );
    expect(await textAfter(runs, 'section-types')).toContain(
      '[<$title>]\n\n::: {file="<$custom:TargetFile>"}',
    );
    expect(await textAfter(runs, 'styles')).toContain('# First line');
    expect(await textAfter(runs, 'options')).toContain('Count <$n> and \n');
    expect(await textAfter(runs, 'placeholders')).toContain(
      '[Part]\n\n::: {file="<$custom:TargetFile>"}',
    );
    expect(await textAfter(runs, 'late-placeholders')).toContain(
      '::: {file="intro.md"}\n\nHello “world” — fine… – it’s',
    );
    expect(await textAfter(runs, 'punctuation')).toContain('Hello "world" --- fine... -- it\'s');
    expect(await textAfter(runs, 'metadata')).toMatch(
      /^---\ntitle: Fixture {2}\nauthor: Ada\n---\n/,
    );
  });

  it("compiles in Scrivener's order, with a step for each layout, as the project compiles", async () => {
    const model = await fixtureModel();
    expect(await compiledBy(model)).toBe(await compileModel(model, OPTIONS));
  });

  it('runs the replacements in the order it is given, and late placeholders where it puts them', async () => {
    const model = await fixtureModel();
    model.settings.replacements = [{ replace: 'world', with: 'earth <$n>' }];
    model.format.replacements = [{ replace: 'earth', with: 'moon' }];
    expect(await compiledBy(model)).toContain('Hello "moon 1"');
    const swapped = stepBefore('format-replacements', 'project-replacements');
    expect(await compiledBy(model, swapped)).toContain('Hello "earth 1"');
    const lateFirst = stepBefore('late-placeholders', 'project-replacements');
    expect(await compiledBy(model, lateFirst)).toContain('Hello "moon <$n>"');
  });

  it('skips each step that is off', async () => {
    const model = await fixtureModel();
    const without = async (id: string) => await compiledBy(model, off(id));
    expect(await without('punctuation')).toContain('Hello “world” — fine… – it’s');
    expect(await without('styles')).toContain('\n\nFirst line\nmore');
    expect(await without('options')).toContain('Count 1 and [^cf1]');
    expect(await without('metadata')).toMatch(/^\[Part\]/);
    expect(await without('section-types')).toBe(
      '---\ntitle: Fixture  \nauthor: Ada\n---\n\n' +
        'Hello "world" --- fine... -- it\'s\n\n# First line\nmore\n\nCount 1 and ',
    );
    expect(await without('late-placeholders')).toContain('::: {file="<$custom:TargetFile>"}');
    const unfilled = off('placeholders', 'late-placeholders');
    expect(await compiledBy(model, unfilled)).toContain('Count <$n> and');
  });

  it('gives no layout to a section type whose layout step is off', async () => {
    const model = await fixtureModel();
    const [heading] = await sectionTypesInUse(model);
    const text = await compiledBy(model, off(layoutStepId(heading!)));
    expect(text).not.toContain('[Part]');
    expect(text).toContain('::: {file="intro.md"}');
  });

  it('writes the footnotes only when their step runs', async () => {
    const model = await fixtureModel();
    model.settings.text = { ...model.settings.text, removeFootnotes: false };
    expect(await compiledBy(model)).toContain('[^cf1]: A note.');
    const without = await compiledBy(model, off('footnotes'));
    expect(without).toContain('Count 1 and [^cf1]');
    expect(without).not.toContain('[^cf1]: A note.');
  });

  it("carries on from the output of a tool in a step's place, and stops with what it throws", async () => {
    const model = await fixtureModel();
    const steps = await orderedAs(model);
    const placeholders = await stateBefore(model, 'project-replacements', OPTIONS);
    const skipped = { version: STEP_STATE_VERSION, state: stateDocument(placeholders) } as const;
    const given = steps.map((step): CompileStep => {
      if (step.id === 'punctuation') {
        return { ...step, output: () => skipped };
      }
      return step.id === 'write' ? { ...step, output: () => stepOutput({ written: [] }) } : step;
    });
    const text = await lastText(await runSteps(inOrder(model, given), OPTIONS));
    expect(text).toContain('Hello “world” — fine… – it’s');
    expect(text).toContain('::: {file="<$custom:TargetFile>"}');
    const stopped = await changedOrder(model, toolFor('punctuation'));
    await expect(runSteps(stopped, OPTIONS)).rejects.toThrow('The tool gave no output.');
  });

  it('stops where the check of its order does', async () => {
    const model = await fixtureModel();
    const order = { steps: await orderedAs(model), checkStart };
    await expect(runSteps({ ...model, order }, OPTIONS)).rejects.toThrow('Not yet.');
  });
});

/** A model whose document and metadata hold what the compile leaves as written. */
async function straysModel(): Promise<ScrivenerModel> {
  const text = '<$np> and <$np> and <!$Scr_Cs::0>end';
  const stray = { id: 'S', title: 'Stray', text, styles: [STYLES.codeSpan] };
  const model = await readModel(await fixtureProject({ items: [stray] }));
  const page = { kind: 'placeholder' as const, name: 'np', argument: [], slashes: 0 };
  model.settings.metadata = [...model.settings.metadata, { key: 'Page', value: [page] }];
  return model;
}

describe('the placeholders left as written', () => {
  it('tells of each once for each item, and of those outside any item', async () => {
    const heard: [string, string | undefined][] = [];
    const onLeftAsWritten = (placeholder: string, title?: string) =>
      void heard.push([placeholder, title]);
    const text = await lastText(
      await runSteps(await straysModel(), { ...OPTIONS, onLeftAsWritten }),
    );
    expect(text).toContain('page: <$np>\n');
    expect(text).toContain('<$np> and <$np> and <!$Scr_Cs::0>end');
    expect(heard).toEqual([
      ['<!$Scr_Cs::0>', 'Stray'],
      ['<$np>', undefined],
      ['<$np>', 'Stray'],
    ]);
  });

  it("tells of each in one document's text, which runs every text step", async () => {
    const heard: [string, string | undefined][] = [];
    const onLeftAsWritten = (placeholder: string, title?: string) =>
      void heard.push([placeholder, title]);
    const model = await straysModel();
    const item = findItem(indexBinder(model.project.binder), 'S');
    expect(await readText(model, item, { onLeftAsWritten })).toBe(
      '<$np> and <$np> and <!$Scr_Cs::0>end',
    );
    expect(heard).toEqual([
      ['<!$Scr_Cs::0>', 'Stray'],
      ['<$np>', 'Stray'],
    ]);
  });

  it("runs the steps of one document's text in the order of its model", async () => {
    const model = await fixtureModel();
    model.settings.replacements = [{ replace: 'world', with: 'earth' }];
    model.format.replacements = [{ replace: 'earth', with: 'moon' }];
    const intro = findItem(indexBinder(model.project.binder), 'INTRO');
    expect(await readText(model, intro)).toContain('Hello "moon" --- fine');
    const swapped = stepBefore('format-replacements', 'project-replacements');
    expect(await readText(await changedOrder(model, swapped), intro)).toContain('Hello "earth"');
    const less = await changedOrder(model, off('punctuation', 'metadata', 'footnotes'));
    expect(await readText(less, intro)).toContain('Hello “moon” — fine');
  });
});

describe('runStepsFrom', () => {
  it('runs again from a step, given the state before it, and makes no new render', async () => {
    const model = await fixtureModel();
    let reads = 0;
    const counting: ScrivenerModel = {
      ...model,
      documents: {
        ...model.documents,
        promises: {
          ...model.documents.promises,
          text: async (id, part) => {
            reads += 1;
            return await model.documents.promises.text(id, part);
          },
        },
      },
    };
    const runs = await runSteps(counting, OPTIONS);
    expect(await lastText(runs)).toBe(await compileModel(model, OPTIONS));
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    const changed: ScrivenerModel = {
      ...counting,
      format: { ...counting.format, replacements: [{ replace: 'world', with: 'moon' }] },
    };
    const before = runs.find(({ id }) => id === 'project-replacements')!.state;
    const again = await runStepsFrom(changed, 'format-replacements', before);
    expect(again.map(({ id }) => id)).toEqual([
      'format-replacements',
      'late-placeholders',
      'punctuation',
      'metadata',
      'footnotes',
      'write',
    ]);
    const text = await lastText(again);
    expect(reads).toBe(0);
    expect(text).toBe(await compileModel(changed, OPTIONS));
  });

  it('runs again from the first step, given the state before any', async () => {
    const model = await fixtureModel();
    const again = await runStepsFrom(model, 'source', await stateBefore(model, 'source', OPTIONS));
    expect(await lastText(again)).toBe(await compileModel(model, OPTIONS));
  });

  it('stops on an ID that names no step', async () => {
    const model = await fixtureModel();
    const before = await stateBefore(model, 'source');
    await expect(() => runStepsFrom(model, 'nowhere', before)).rejects.toThrow(
      'The compile has no step with the ID "nowhere".',
    );
  });
});

describe('startState', () => {
  it('runs at the time given, or at the time it starts', async () => {
    const model = await fixtureModel();
    expect(startState(model, [], OPTIONS).options.now).toBe(OPTIONS.now);
    expect(startState(model, []).options.now).toBeInstanceOf(Date);
  });
});
