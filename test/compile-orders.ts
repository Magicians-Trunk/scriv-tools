import { classifyRulesSchema } from '../src/markdown/classify-rules.ts';
import type { ClassifyRules } from '../src/markdown/classify-rules.ts';
import type { CompileOrder, CompileStep } from '../src/compile/compile-order.ts';
import type { ScrivenerModel } from '../src/project/model.ts';
import { scrivenerSteps } from '../src/steps/scrivener-steps.ts';
import type { SourceSettings } from '../src/steps/source-settings.ts';
import { RENDER_PARTS } from '../src/steps/step-catalog.ts';

/** Scrivener's steps for a model as an order gives them, with a step for each layout in use. */
export async function orderedAs(model: ScrivenerModel): Promise<CompileStep[]> {
  const steps = (await scrivenerSteps(model)).map((step): CompileStep => ({
    id: step.id,
    type: step.type,
    bypassed: false,
    ...(step.type === 'layout' ? { sectionType: step.settings.sectionType } : {}),
  }));
  return [{ id: 'source', type: 'source', bypassed: false }, ...steps];
}

/** The model, whose compile runs these steps. */
export const inOrder = (model: ScrivenerModel, steps: readonly CompileStep[]): ScrivenerModel => ({
  ...model,
  order: { ...model.order, steps },
});

/** The model, whose compile runs Scrivener's steps, each with a change that `change` makes. */
export const changedOrder = async (
  model: ScrivenerModel,
  change: (steps: CompileStep[]) => CompileStep[],
): Promise<ScrivenerModel> => inOrder(model, change(await orderedAs(model)));

/** The steps with those of these IDs off. */
export const off =
  (...ids: string[]) =>
  (steps: CompileStep[]): CompileStep[] =>
    steps.map((step) => (ids.includes(step.id) ? { ...step, bypassed: true } : step));

/** The steps with those that `takes` names put before the step with an ID. */
const movedBefore = (takes: (step: CompileStep) => boolean, before: string) =>
  function moved(steps: CompileStep[]): CompileStep[] {
    const rest = steps.filter((step) => !takes(step));
    const at = rest.findIndex(({ id }) => id === before);
    return [...rest.slice(0, at), ...steps.filter(takes), ...rest.slice(at)];
  };

/** The steps with the step of an ID put before another. */
export const stepBefore = (id: string, before: string) =>
  movedBefore((step) => step.id === id, before);

/** Whether a step is a part of the render. */
const isRenderPart = ({ type }: CompileStep) => RENDER_PARTS.some((part) => part === type);

/** The steps with the parts of the render put before the step of an ID. */
export const renderBefore = (before: string) => movedBefore(isRenderPart, before);

/** The output of a tool that no test asks for. */
function noOutput(): never {
  throw new Error('The tool gave no output.');
}

/** The steps with a tool in place of the step of an ID, which gives no output. */
export const toolFor =
  (id: string) =>
  (steps: CompileStep[]): CompileStep[] =>
    steps.map((step) => (step.id === id ? { ...step, output: noOutput } : step));

/** Scrivener's order for a model, whose Source step has settings. */
export const orderWith = async (
  model: ScrivenerModel,
  source: SourceSettings,
): Promise<CompileOrder> => ({ steps: await orderedAs(model), source });

/** The Source step's settings with these rules, in the order of their IDs, as a file keeps them. */
export function withRules(rules: ClassifyRules): SourceSettings {
  const inOrderOfId = Object.entries(rules).toSorted(([one], [other]) => (one < other ? -1 : 1));
  return { rules: classifyRulesSchema.parse(Object.fromEntries(inOrderOfId)) };
}
