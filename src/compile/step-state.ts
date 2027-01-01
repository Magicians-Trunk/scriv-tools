/**
 * Each step's input and output as JSON, in one versioned schema, for a script that stands in for a
 * step. The compile passes each step the state after the step before it, and the step gives the
 * state after it. The state says what the steps have done so far: the project read, the contents
 * chosen, the section types and layouts given, the styles and text options set, the text steps
 * run, and the metadata and footnotes written. The project itself stays in its `.scriv`, which a
 * script can change.
 *
 * - Input - every step takes the same document: the version, the project's `.scriv` folder, the
 *   step, and the state after the step before it.
 * - Output - every step but Write prints the version and the state after it. Write prints the
 *   step's output artifact, with the files it wrote (see `stepOutputSchema`).
 */
import { z } from 'zod';
import type { ScrivenerModel } from '../project/model.ts';
import { STEP_OUTPUT_VERSION, stepOutputSchema } from '../steps/step-output.ts';
import type { StepOutput } from '../steps/step-output.ts';
import { STEP_TYPES } from '../steps/step-types.ts';
import type { StepType } from '../steps/step-types.ts';
import type { CompileOptions } from './compile.ts';
import type { CompileState } from './compile-steps.ts';
import type { CompileStep } from './compile-order.ts';
import { compileGroupSchema } from './compile-group.ts';
import { contentsChoicesSchema } from './table-of-contents.ts';
import type { TextStepName } from './text-steps.ts';

/** The text steps, by their types, each with what it does. */
const TEXT_STEP_TYPES = {
  /** Fills in the placeholders. */
  placeholders: 'placeholders',
  /** Runs the project's replacements. */
  'project-replacements': 'project-replacements',
  /** Runs the format's replacements. */
  'format-replacements': 'format-replacements',
  /** Fills in the placeholders that the replacements wrote. */
  'late-placeholders': 'late-placeholders',
  /** Takes the smart punctuation out of the text, when its setting is on. */
  punctuation: 'punctuation',
} as const satisfies { [Name in TextStepName]: Name };

/** A text step, by its type. */
const textStep = z.enum(TEXT_STEP_TYPES);

/** A step of the compile, by its type, each with what it does. */
const stepType = z.enum({
  /** Reads the project, which the compile starts from. */
  source: 'source',
  /** Chooses what the compile takes: the Contents tab. A part of the render. */
  contents: 'contents',
  /** Gives each document its section type. A part of the render. */
  'section-types': 'section-types',
  /** One section type's branch, which gives the section type its layout. A part of the render. */
  layout: 'layout',
  /** Sets how each style comes out. A part of the render. */
  styles: 'styles',
  /** Sets what the compile keeps of the text: the Options tab. A part of the render. */
  options: 'options',
  ...TEXT_STEP_TYPES,
  /** Gives the names for placeholders, and writes the project's block at the top of the output. */
  metadata: 'metadata',
  /** Writes the footnotes. */
  footnotes: 'footnotes',
  /** Joins the sections and writes the files. */
  write: 'write',
} as const satisfies { [Name in StepType]: Name });

/** The version of the step's input and output that this scriv-tools reads and writes. */
export const STEP_STATE_VERSION = 1;

/** What the compile takes besides its project. */
const stateOptions = z.object({
  /** The author's name, for `<$author>` where the compile metadata names none. */
  author: z.string().optional(),
  /** The author's first name, for `<$forename>` where the metadata has none. */
  forename: z.string().optional(),
  /** The author's last name, for `<$surname>` where the metadata has none. */
  surname: z.string().optional(),
  /** The language and region of the dates and the number words, such as `en-US`. */
  language: z.string(),
  /** When the compile runs, for today's-date placeholders, as an ISO 8601 date and time. */
  now: z.iso.datetime(),
  /** The compile group. With none, the compile takes the Draft folder. */
  group: compileGroupSchema.optional(),
  /** The binder IDs of the current selection, for a contents filter that goes by it. */
  selection: z.array(z.string()).optional(),
  /** The choices for `<$toc>`. */
  contents: contentsChoicesSchema.partial().optional(),
});

/** The schema of the state after a step: what the steps so far have done. */
export const compileStateSchema = z.object({
  /** The Source step has run: the compile has read the project. */
  read: z.boolean(),
  /** The Contents step has run: the compile takes the items it chooses. */
  contents: z.boolean(),
  /** The Section types step has run: each item has its section type. */
  sectionTypes: z.boolean(),
  /**
   * The IDs of the section types that have a layout step of their own in the compile's order. Each takes
   * its layout when its step runs. Every other section type takes its layout with the section
   * types.
   */
  branchedLayouts: z.array(z.string()),
  /** The IDs of the section types whose layout step has run. */
  givenLayouts: z.array(z.string()),
  /** The Styles step has run: each style comes out as the format says. */
  styles: z.boolean(),
  /** The Options step has run: the compile keeps and converts the text as the Options tab says. */
  textOptions: z.boolean(),
  /** The text steps that have run, in order. Each runs on the text once the render makes it. */
  textSteps: z.array(textStep),
  /** The Metadata step has run: the output starts with the block, and placeholders take its names. */
  metadata: z.boolean(),
  /** The Footnotes step has run: the output ends with the footnotes. */
  footnotes: z.boolean(),
  /** What the compile takes besides its project. */
  options: stateOptions,
});

/** The state after a step, as JSON. */
export type CompileStateDocument = z.infer<typeof compileStateSchema>;

/** The schema of a step's input, which a script reads on stdin. */
export const stepInputSchema = z.object({
  /** The version of the input's form, which a reader checks first. */
  version: z.literal(STEP_STATE_VERSION),
  /** The full path of the project's `.scriv` folder. */
  project: z.string(),
  /** The step that the script stands in for. */
  step: z.object({
    /** The step's ID. */
    id: z.string(),
    /** The step's type. */
    type: stepType,
    /** For a layout step, the ID of the section type whose branch it is. */
    sectionType: z.string().optional(),
  }),
  /** The state after the step before it. */
  state: compileStateSchema,
});

/** A step's input. */
export type StepInput = z.infer<typeof stepInputSchema>;

/** The schema of the output of every step but Write, which a script prints on stdout. */
export const stepStateOutputSchema = z.object({
  /** The version of the output's form, which a reader checks first. */
  version: z.literal(STEP_STATE_VERSION),
  /** The state after the step. */
  state: compileStateSchema,
});

/** The output of a step other than Write: the state after it. */
export type StepStateOutput = z.infer<typeof stepStateOutputSchema>;

/** What a script in a step's place printed: the state after the step, or Write's output artifact. */
export type StepScriptOutput = StepStateOutput | StepOutput;

/** The schema of a step's output, and its version: Write's output artifact, or the state after it. */
function outputOf(type: StepType) {
  return type === 'write'
    ? { schema: stepOutputSchema, version: STEP_OUTPUT_VERSION }
    : { schema: stepStateOutputSchema, version: STEP_STATE_VERSION };
}

/** One step's input and output, as JSON Schema. */
export interface StepJsonSchemas {
  /** The step's input, which a script reads on stdin. */
  input: z.core.JSONSchema.BaseSchema;
  /** The step's output, which a script prints on stdout. */
  output: z.core.JSONSchema.BaseSchema;
}

/**
 * Each step's input and output as JSON Schema, by the step's type, for a script in another
 * language to read and write them with.
 */
export function stepJsonSchemas(): Record<string, StepJsonSchemas> {
  const input = z.toJSONSchema(stepInputSchema);
  const entries = STEP_TYPES.map((type): [StepType, StepJsonSchemas] => [
    type,
    { input, output: z.toJSONSchema(outputOf(type).schema, { io: 'input' }) },
  ]);
  return Object.fromEntries(entries);
}

/**
 * The state after a step, as JSON.
 *
 * @param state - The state.
 * @returns The state's document.
 */
export function stateDocument({
  plan,
  textSteps,
  metadata,
  footnotes,
  options,
}: CompileState): CompileStateDocument {
  const { author, forename, surname, language, group, selection, contents } = options;
  return {
    read: plan.read,
    contents: plan.contents,
    sectionTypes: plan.sectionTypes,
    branchedLayouts: [...plan.branchedLayouts],
    givenLayouts: [...plan.givenLayouts],
    styles: plan.styles,
    textOptions: plan.textOptions,
    textSteps: [...textSteps],
    metadata,
    footnotes,
    options: {
      author,
      forename,
      surname,
      language,
      now: options.now.toISOString(),
      group,
      selection,
      contents,
    },
  };
}

/**
 * The state that a step's output gives, for the compile to carry on from.
 *
 * @param document - The state after the step, as JSON.
 * @param model - The model to compile, read again after the script, since it can change the
 *   project.
 * @param options - What the compile takes besides its model. The document's own values take the
 *   place of its names, its language, its time, its group, its selection and its contents choices.
 * @returns The state.
 */
export function stateOf(
  document: CompileStateDocument,
  model: ScrivenerModel,
  options: CompileOptions,
): CompileState {
  const { author, forename, surname, language, group, selection, contents } = document.options;
  const now = new Date(document.options.now);
  const names = { author, forename, surname, language };
  const given = { ...options, ...names, group, selection, contents, now };
  return {
    plan: {
      model,
      options: given,
      read: document.read,
      contents: document.contents,
      sectionTypes: document.sectionTypes,
      branchedLayouts: new Set(document.branchedLayouts),
      givenLayouts: new Set(document.givenLayouts),
      styles: document.styles,
      textOptions: document.textOptions,
    },
    model,
    options: given,
    textSteps: [...document.textSteps],
    metadata: document.metadata,
    footnotes: document.footnotes,
  };
}

/** The output of a script in a step's place is not there, not JSON, of another version, or broken. */
export class StepScriptOutputError extends Error {
  /** The ID of the step that the script stands in for. */
  readonly step: string;

  constructor(step: string, message: string) {
    super(message);
    this.name = 'StepScriptOutputError';
    this.step = step;
  }
}

/** What a script in a step's place prints, for each message that says it printed something else. */
const PRINTS = "A script prints the step's output as JSON on stdout.";

/** The JSON that a script printed, or stops when there is none or it is not JSON. */
function printedJson(id: string, text: string): ReturnType<typeof JSON.parse> {
  if (text.trim() === '') {
    throw new StepScriptOutputError(
      id,
      `The script in place of the step "${id}" printed no output. ${PRINTS}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new StepScriptOutputError(
      id,
      `The script in place of the step "${id}" printed output that is not JSON. ${PRINTS}`,
    );
  }
}

/** The version that an output names, when it names one as a number. */
const versioned = z.looseObject({ version: z.number() });

/**
 * Reads and checks what a script in a step's place printed. A missing, broken or unsupported
 * output stops the compile.
 *
 * @param step - The step that the script stands in for.
 * @param text - What the script printed on stdout.
 * @returns The step's output: the state after it, or for Write its output artifact.
 * @throws {@link StepScriptOutputError} When the script printed nothing, or text that is not JSON,
 *   or output of another version, or output that does not match the step's schema.
 */
export function readScriptOutput(
  step: Pick<CompileStep, 'id' | 'type'>,
  text: string,
): StepScriptOutput {
  const { schema, version } = outputOf(step.type);
  const json = printedJson(step.id, text);
  const named = versioned.safeParse(json);
  if (named.success && named.data.version !== version) {
    throw new StepScriptOutputError(
      step.id,
      `The script in place of the step "${step.id}" printed output of version ${named.data.version}. This scriv-tools reads version ${version} only.`,
    );
  }
  const read = schema.safeParse(json);
  if (!read.success) {
    throw new StepScriptOutputError(
      step.id,
      `The output of the script in place of the step "${step.id}" does not match its schema, version ${version}. Correct each place below:\n${z.prettifyError(read.error)}`,
    );
  }
  return read.data;
}
