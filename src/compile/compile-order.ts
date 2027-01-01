/**
 * The order that a compile runs its steps in: the one that its model is given, or Scrivener's. An
 * order can turn a step off, and can give the output of a person's own tool in a step's place.
 */
import type { ScrivenerModel } from '../project/model.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { STEP_TYPES } from '../steps/step-types.ts';
import type { StepType } from '../steps/step-types.ts';
import type { StepScriptOutput } from './step-state.ts';

/** What every step of an order holds, besides its type and the tool in its place. */
export interface StepPlace {
  /** The step's ID, which no other step of the order has. */
  id: string;
  /** The step is off, so the compile skips it. */
  bypassed: boolean;
  /** For a layout step, the ID of the section type whose layout it gives. */
  sectionType?: string;
}

/** A step of the compile, in an order that the compile is given. */
export type CompileStep = StepPlace & {
  /** The step. */
  type: StepType;
  /**
   * Gives the output of a person's own tool that stands in for the step. The compile calls it when
   * it comes to the step, and stops with what it throws. With none, the compile runs the step.
   */
  output?: (() => StepScriptOutput) | undefined;
};

/** The order that a compile runs its steps in, with the settings of its Source step. */
export interface CompileOrder {
  /** The steps, in the order that they run. */
  steps: readonly CompileStep[];
  /** The Source step's settings, which an ingest and an uncompile go by. */
  source?: SourceSettings | undefined;
  /** Runs before the first step of each compile, and throws where the compile cannot start. */
  checkStart?: () => void;
}

/** Scrivener's steps in Scrivener's order. Each section type takes its layout with its type. */
const SCRIVENER_STEPS: readonly CompileStep[] = STEP_TYPES.map((type) => ({
  id: type,
  type,
  bypassed: false,
}));

/**
 * The steps of a model's compile, in order: those that it is given, or Scrivener's.
 *
 * @param model - The model.
 */
export const orderedSteps = ({ order }: Pick<ScrivenerModel, 'order'>): readonly CompileStep[] =>
  order?.steps ?? SCRIVENER_STEPS;
