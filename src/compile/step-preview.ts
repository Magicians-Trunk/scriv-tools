/**
 * What a step's preview shows. Before the render, a step makes no text: it decides what the render
 * does. So its preview is what the compile has decided by then: after Source the documents it
 * found, after the Contents part the documents the compile takes in their order, after the
 * Section types part the section type of each, and so on through the parts of the render.
 * From the render on, a step's preview is the text after it.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { TextOptions } from '../document/document-text.ts';
import type { DocumentReads } from '../document/document.ts';
import { RENDER_PARTS } from '../steps/step-catalog.ts';
import type { StepSettings } from '../steps/step-catalog.ts';
import { stylesOf } from '../steps/scrivener-steps.ts';
import { compileInput } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync, sectionTypeName } from '../project/project.ts';
import { compileContentsAsync, compiledTypeId } from './compile-contents.ts';
import type { CompiledItem } from './compile-contents.ts';
import { stepText } from './compile-evaluate.ts';
import { plannedModel } from './compile-render.ts';
import type { RenderPlan } from './compile-render.ts';
import type { CompileState, StepRun } from './compile-steps.ts';
import type { TextStepName } from './text-steps.ts';

/** A section type or a layout: its ID, and its name when the project or format lists it. */
export interface Named {
  /** The ID. */
  id: string;
  /** The name, as the compile panel shows it. */
  name?: string;
}

/** One document in a preview before the render. */
export interface PreviewDocument {
  /** The document's binder ID. */
  id: string;
  /** The document's title, as the binder shows it. */
  title: string;
  /**
   * How deep the document is: in the binder for the documents Source found, from 0 at its top,
   * and in the compile for the documents the compile takes, as the section types read it.
   */
  level: number;
  /** The document's section type, once the Section types part has run. */
  sectionType?: Named;
  /** The layout of the document's section type, once that section type has its layout. */
  layout?: Named;
}

/** What the compile has decided by a step before the render. */
export interface CompileDecisions {
  /** The preview is what the compile decided, and holds no text. */
  kind: 'decisions';
  /**
   * The documents: before the Contents part, every document that Source found, in binder order.
   * After it, the documents the compile takes, in compile order. None before Source.
   */
  documents: PreviewDocument[];
  /** The Contents part has run, so `documents` holds the documents the compile takes. */
  taken: boolean;
  /** How each style comes out, once the Styles part has run. */
  styles?: StepSettings<'styles'>;
  /** What the compile keeps of the text and converts, once the Options part has run. */
  textOptions?: TextOptions;
  /** The text steps that have run, in order, which run on the text once the render makes it. */
  textSteps: TextStepName[];
}

/** The text after a step, from the render on. */
export interface CompiledPreview {
  /** The preview is the compiled text. */
  kind: 'text';
  /** The text that the compile writes after the step. */
  text: string;
}

/** What a step's preview shows: what the compile decided, before the render, or the text. */
export type StepPreview = CompileDecisions | CompiledPreview;

/**
 * Each document in the binder, in binder order, with how deep it is. It reads one document after
 * another, and only those with no binder title.
 */
async function foundDocuments(
  items: readonly BinderItem[],
  level: number,
  documents: DocumentReads,
): Promise<PreviewDocument[]> {
  const found: PreviewDocument[] = [];
  for (const item of items) {
    found.push({ id: item.id, title: await adaptiveTitleAsync(item, documents), level });
    found.push(...(await foundDocuments(item.children, level + 1, documents)));
  }
  return found;
}

/** The section type and the layout that the plan's steps give an item, once they have run. */
function givenTo(
  entry: CompiledItem,
  { project, format, assignment }: Pick<ScrivenerModel, 'project' | 'format' | 'assignment'>,
  plan: RenderPlan,
): Pick<PreviewDocument, 'sectionType' | 'layout'> {
  const type = plan.sectionTypes ? compiledTypeId(project, entry) : undefined;
  if (type === undefined) {
    return {};
  }
  const sectionType = { id: type, ...nameOf(sectionTypeName(project, type)) };
  const layoutId = assignment.layouts.get(type);
  if (layoutId === undefined) {
    return { sectionType };
  }
  return {
    sectionType,
    layout: { id: layoutId, ...nameOf(format.layouts.get(layoutId)?.name) },
  };
}

/**
 * The documents the plan's compile takes, in compile order, with each decision on them. It reads
 * one document after another, and only those that it lists with no binder title.
 */
async function takenDocuments(plan: RenderPlan): Promise<PreviewDocument[]> {
  const input = compileInput(plannedModel(plan), plan.options.language);
  const taken: PreviewDocument[] = [];
  for (const entry of await compileContentsAsync(input, {
    ...plan.options,
    onWarning: undefined,
  })) {
    if (entry.outside) {
      continue;
    }
    const { item, level } = entry;
    const title = await adaptiveTitleAsync(item, input.documents.promises);
    taken.push({ id: item.id, title, level, ...givenTo(entry, input, plan) });
  }
  return taken;
}

/** A name, when there is one. */
const nameOf = (name: string | undefined) => (name === undefined ? {} : { name });

/** The documents of the state: none before Source, then those found, then those taken. */
async function documentsOf({ plan, model }: CompileState): Promise<PreviewDocument[]> {
  if (!plan.read) {
    return [];
  }
  if (!plan.contents) {
    return await foundDocuments(model.project.binder, 0, model.documents.promises);
  }
  return await takenDocuments(plan);
}

/**
 * What the compile has decided by a state before the render. It reads a document only for the title
 * of one that it lists, where the binder gives none.
 *
 * @param state - The state after a step.
 * @returns The decisions.
 * @throws Error When the read of a document fails, which names its file.
 */
export async function compileDecisions(state: CompileState): Promise<CompileDecisions> {
  const { plan, model, textSteps } = state;
  return {
    kind: 'decisions',
    documents: await documentsOf(state),
    taken: plan.contents,
    ...(plan.styles ? { styles: stylesOf(model) } : {}),
    ...(plan.textOptions ? { textOptions: model.settings.text } : {}),
    textSteps: [...textSteps],
  };
}

/** Whether a step is a part of the render. */
const isPart = ({ type }: StepRun) => (RENDER_PARTS as readonly string[]).includes(type);

/**
 * The preview of each step of a run, in order. Each step before the last part of the render
 * shows what the compile has decided. The last part makes the render, so it and each step after
 * it show the text. It makes one preview after another.
 *
 * @param runs - The runs of the steps, as `runSteps` or `runStepsFrom` gives them.
 * @returns Each step's preview, in the order of `runs`.
 * @throws Error When the read of a document fails, which names its file.
 */
export async function stepPreviews(runs: readonly StepRun[]): Promise<StepPreview[]> {
  const lastPart = runs.findLastIndex(isPart);
  const previews: StepPreview[] = [];
  for (const [at, { state }] of runs.entries()) {
    previews.push(
      at < lastPart ? await compileDecisions(state) : { kind: 'text', text: await stepText(state) },
    );
  }
  return previews;
}
