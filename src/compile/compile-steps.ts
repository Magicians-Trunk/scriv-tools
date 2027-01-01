/**
 * The compile as ordered steps: the steps of the step catalog, each a function from the state
 * before it to the state after it, run in the order that the model is given, or in Scrivener's
 * order. A step that is off is skipped.
 * The text after a step is the text that its state writes (`stepText`). A run keeps each step's
 * state in memory, so a run can start again from any step, given the state of the step before it.
 *
 * The parts of the render say what the render does: which items it takes, the layout of each
 * section type, and how the styles and the text options come out. The render reads them all at
 * once, and runs once for each set of them. The parts can move among the text steps, and the text
 * steps before them run on the render's text too. The text steps change each piece of
 * text, in that order. The metadata step writes the block at the top, and the footnotes
 * step writes the footnotes. Write joins the sections.
 *
 * A person's own tool can stand in for a step. scriv-tools never runs it: the compile takes the
 * tool's output from the order that it is given.
 */
import { withMarkdownStyle } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { RenderPlan } from './compile-render.ts';
import type { TextStepName } from './text-steps.ts';
import { stateOf } from './step-state.ts';
import type { StepType } from '../steps/step-types.ts';
import { orderedSteps } from './compile-order.ts';
import { localLanguage } from '../xml/dates.ts';
import type { CompileStep } from './compile-order.ts';
import type { RepeatedCompile } from './compile-context.ts';
import { notedOutside } from './outside-files.ts';

/** What the compile has done after a step: what the render reads, and what comes after it. */
export interface CompileState {
  /** What the steps before the text steps have done, which the render reads. */
  readonly plan: RenderPlan;
  /** The model that the steps after the render read. */
  readonly model: ScrivenerModel;
  /** What the compile takes besides its model, with the time it runs at. */
  readonly options: RepeatedCompile & {
    /** When the compile runs, for today's-date placeholders. */
    now: Date;
    /** The language and region of the dates and the number words. */
    language: string;
  };
  /** The text steps that have run, in order. */
  readonly textSteps: readonly TextStepName[];
  /** The metadata step has run: the output starts with the block, and placeholders take its names. */
  readonly metadata: boolean;
  /** The footnotes step has run: the output ends with the footnotes. */
  readonly footnotes: boolean;
}

/** One step of a run: its ID, its type, and the state after it. */
export interface StepRun {
  /** The step's ID. */
  id: string;
  /** The step. */
  type: StepType;
  /** The state after the step. A step that is off keeps the state before it. */
  state: CompileState;
}

/** The state with a new render plan, which the model of the state gives. */
function replanned(state: CompileState, change: Partial<RenderPlan>): CompileState {
  return { ...state, plan: { ...state.plan, model: state.model, ...change } };
}

/** The state after a layout step: its section type takes its layout. */
function giveLayout(state: CompileState, { sectionType }: CompileStep): CompileState {
  if (sectionType === undefined) {
    return state;
  }
  const givenLayouts = new Set([...state.plan.givenLayouts, sectionType]);
  return replanned(state, { givenLayouts });
}

/** A text step: it runs on each piece of text, after the text steps before it. */
const textStep =
  (name: TextStepName) =>
  (state: CompileState): CompileState => ({ ...state, textSteps: [...state.textSteps, name] });

/** What each step does to the state before it. */
const STEP_RUNS: Record<StepType, (state: CompileState, step: CompileStep) => CompileState> = {
  source: (state) => replanned(state, { read: true }),
  contents: (state) => replanned(state, { contents: true }),
  'section-types': (state) => replanned(state, { sectionTypes: true }),
  layout: giveLayout,
  styles: (state) => replanned(state, { styles: true }),
  options: (state) => replanned(state, { textOptions: true }),
  placeholders: textStep('placeholders'),
  'project-replacements': textStep('project-replacements'),
  'format-replacements': textStep('format-replacements'),
  'late-placeholders': textStep('late-placeholders'),
  punctuation: textStep('punctuation'),
  metadata: (state) => ({ ...state, metadata: true }),
  footnotes: (state) => ({ ...state, footnotes: true }),
  write: (state) => state,
};

/** The section types of the order's layout steps, each of which takes its layout from its step. */
function branchedTypes(steps: readonly CompileStep[]): Set<string> {
  return new Set(
    steps.flatMap(({ sectionType }) => (sectionType === undefined ? [] : [sectionType])),
  );
}

/**
 * The state before the first step: nothing read, chosen, given or set, and no text step run.
 *
 * @param given - The model to compile.
 * @param steps - The steps of the compile, whose layout steps name the section types they give.
 * @param options - What the compile takes besides its model.
 * @returns The state.
 */
export function startState(
  given: ScrivenerModel,
  steps: readonly CompileStep[],
  options: RepeatedCompile = {},
): CompileState {
  const model = withMarkdownStyle(given, options.markdownStyle);
  const timed = {
    ...options,
    now: options.now ?? new Date(),
    language: options.language ?? model.language ?? localLanguage(),
  };
  return {
    plan: {
      model,
      options: timed,
      read: false,
      contents: false,
      sectionTypes: false,
      branchedLayouts: branchedTypes(steps),
      givenLayouts: new Set(),
      styles: false,
      textOptions: false,
    },
    model,
    options: timed,
    textSteps: [],
    metadata: false,
    footnotes: false,
  };
}

/** The state after a step whose output a person's own tool gives. */
function givenState(state: CompileState, output: NonNullable<CompileStep['output']>): CompileState {
  const given = output();
  // Write's output artifact says what files its tool wrote, so the state stays as it was.
  return 'state' in given ? stateOf(given.state, state.model, state.options) : state;
}

/** The state after a step. A step that is off keeps the state before it. */
function stateAfter(state: CompileState, step: CompileStep): CompileState {
  if (step.bypassed) {
    return state;
  }
  return step.output === undefined
    ? STEP_RUNS[step.type](state, step)
    : givenState(state, step.output);
}

/** Runs each step on the state the step before it left, and keeps the state after each. */
function runFrom(steps: readonly CompileStep[], before: CompileState): StepRun[] {
  let state = before;
  return steps.map((step) => {
    state = stateAfter(state, step);
    return { id: step.id, type: step.type, state };
  });
}

/** The steps of the model's compile, in order, once the check of its order finds that it can start. */
async function startedSteps(model: ScrivenerModel): Promise<readonly CompileStep[]> {
  const steps = orderedSteps(model);
  model.order?.checkStart?.();
  return steps;
}

/** The place of the step with an ID, which stops where the compile has none. */
function placeOf(steps: readonly CompileStep[], id: string): number {
  const place = steps.findIndex((step) => step.id === id);
  if (place < 0) {
    throw new Error(`The compile has no step with the ID "${id}".`);
  }
  return place;
}

/**
 * Runs the compile's steps in the order that the model is given, or in Scrivener's order, and
 * keeps the state after each, in memory.
 *
 * @param model - The model to compile.
 * @param options - What the compile takes besides its model.
 * @returns Each step's run, in order. The last step's state is the compile's.
 * @throws Error What the order gives, where the compile cannot start, or where a step's own tool
 *   gave no output.
 */
export async function runSteps(
  model: ScrivenerModel,
  options: RepeatedCompile = {},
): Promise<StepRun[]> {
  const steps = await startedSteps(model);
  return runFrom(steps, startState(notedOutside(model, options), steps, options));
}

/**
 * The state that a step takes: the one that the steps before it leave.
 *
 * @param model - The model to compile.
 * @param step - The ID of the step.
 * @param options - What the compile takes besides its model.
 * @returns The state.
 * @throws Error When the compile has no step with the ID.
 * @throws Error As `runSteps` throws, for a step before it.
 */
export async function stateBefore(
  model: ScrivenerModel,
  step: string,
  options: RepeatedCompile = {},
): Promise<CompileState> {
  const steps = await startedSteps(model);
  const start = startState(notedOutside(model, options), steps, options);
  return runFrom(steps.slice(0, placeOf(steps, step)), start).at(-1)?.state ?? start;
}

/**
 * Runs the compile again from one step onward, given the state after the step before it. The
 * steps before it do not run again, and a render that no step after it changes is not made again.
 *
 * @param model - The model to compile, with any change to the step's settings.
 * @param from - The ID of the step to run from.
 * @param before - The state after the step before it, from an earlier run, or the state that
 *   `stateBefore` gives.
 * @returns The run of each step from `from` on, in order.
 * @throws Error When the compile has no step with the ID.
 * @throws Error As `runSteps` throws, for a step from `from` on.
 */
export async function runStepsFrom(
  model: ScrivenerModel,
  from: string,
  before: CompileState,
): Promise<StepRun[]> {
  const steps = await startedSteps(model);
  return runFrom(steps.slice(placeOf(steps, from)), { ...before, model });
}
