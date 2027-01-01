/**
 * A step's output artifact: the one JSON document that says what a step made, the files and the
 * warnings. `project compile --json` prints it for Write. A person's own tool before or after the
 * compile can write one too, so each hands the next the same document.
 */
import * as path from 'node:path';
import { z } from 'zod';

/** The version of the output artifact that this scriv-tools reads and writes. */
export const STEP_OUTPUT_VERSION = 2;

/** The full path of a file. */
const fullPath = z
  .string()
  .refine((file) => path.isAbsolute(file), { message: 'Give the full path of each file.' });

/** The schema of a warning of a step: its sentence, and the setting of the compile it is about. */
const stepWarningSchema = z.object({
  /** What the person should know, as sentences. */
  message: z.string(),
  /** The setting of Scrivener's compiler that the warning is about, if it is about one. */
  setting: z
    .object({
      /** Its ID in the register of settings, such as `styles/look`. */
      id: z.string(),
      /** Its name. */
      name: z.string(),
      /** The tab or pane that Scrivener shows it in. */
      pane: z.string(),
    })
    .optional(),
});

/** A warning of a step. */
export type StepWarning = z.infer<typeof stepWarningSchema>;

/** The schema of a step's output artifact. */
export const stepOutputSchema = z.object({
  /** The version of the artifact's form, which a reader checks first. */
  version: z.literal(STEP_OUTPUT_VERSION),
  /** The step wrote nothing, and `written` names the files it would have written. */
  dryRun: z.boolean(),
  /** The full path of each file that the step made, in order. */
  written: z.array(fullPath),
  /** The full path of each file that the step removed, in order. */
  removed: z.array(fullPath),
  /** What the person should know of the step, each warning with its setting, if it has one. */
  warnings: z.array(stepWarningSchema),
});

/** A step's output artifact. */
export type StepOutput = z.infer<typeof stepOutputSchema>;

/** The output artifact as JSON Schema, for a tool in another language to write one with. */
export const stepOutputJsonSchema = () => z.toJSONSchema(stepOutputSchema, { io: 'input' });

/** What a step did: the files it made and removed, its warnings, and whether it was a dry run. */
export interface StepDone {
  /** The full path of each file that the step made. */
  written: readonly string[];
  /** The full path of each file that the step removed. */
  removed?: readonly string[];
  /** What the person should know of the step. */
  warnings?: readonly StepWarning[];
  /** The step wrote nothing. */
  dryRun?: boolean | undefined;
}

/** A step's output artifact, from what it did. */
export function stepOutput({ written, removed = [], warnings = [], dryRun }: StepDone): StepOutput {
  return {
    version: STEP_OUTPUT_VERSION,
    dryRun: dryRun === true,
    written: [...written],
    removed: [...removed],
    warnings: [...warnings],
  };
}

/**
 * Reads a step's output artifact from its JSON text.
 *
 * @param text - The artifact's text.
 * @returns The artifact.
 * @throws SyntaxError When the text is not JSON.
 * @throws Error When the JSON is not an output artifact of this version, with each place that
 *   does not match.
 */
export function readStepOutput(text: string): StepOutput {
  const read = stepOutputSchema.safeParse(JSON.parse(text));
  if (!read.success) {
    throw new Error(
      `The output artifact does not match its schema, version ${STEP_OUTPUT_VERSION}. Correct each place below:\n${z.prettifyError(read.error)}`,
    );
  }
  return read.data;
}
