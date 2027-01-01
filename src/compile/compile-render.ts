/**
 * The render of a compile's sections: each item the compile takes, rendered in the layout its
 * section type gives, with the styles and text options of the steps that have run. The steps
 * before the text steps say what the render does. The render runs once for each set of them, and
 * every step after them reads the same render.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { Rendered, TextOptions } from '../document/document-text.ts';
import type { ImageNotFound, MissingImage } from '../document/compiled-images.ts';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import { compileInput } from '../project/model.ts';
import type { CompileInput, ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync, findItem } from '../project/project.ts';
import type { FenceEnd, FencedDocument } from './code-fences.ts';
import { compileContentsAsync, splitMetadata } from './compile-contents.ts';
import type { CompiledItem } from './compile-contents.ts';
import type { CompileFormat } from './compile-format.ts';
import type { RepeatedCompile } from './compile-context.ts';
import { counted } from './note-definitions.ts';
import type { Note } from './note-definitions.ts';
import { LeftOut } from './left-out.ts';
import { withOwnBlocks } from './own-blocks.ts';
import { sectionEntry, usedLayoutIds } from './section-entry.ts';
import type { Entry } from './section.ts';

/** A `<$…>` the compile writes out as it is, and the item it is in. */
export interface LeftAsWritten {
  /** The placeholder, as written. */
  placeholder: string;
  /** The item it is in, if any. */
  item?: BinderItem | undefined;
}

/** An image that the compile did not find, and the item whose text names it, if any. */
export interface MissingIn extends ImageNotFound, Pick<MissingImage, 'text' | 'layout'> {
  /** The binder ID of the item whose section holds it, if any. */
  /** The item whose text names it, if any. */
  item?: BinderItem | undefined;
}

/** A style that a section's text uses, and the project's list of styles does not have. */
export interface UnlistedIn {
  /** The style's ID. */
  id: string;
  /** The item whose text uses it. */
  item: BinderItem;
}

/** A style that a layout's prefix or suffix uses, and the format does not have. */
export interface UnlistedInLayout {
  /** The style's ID. */
  id: string;
  /** The part of the layout, such as `the prefix of the section layout "Text"`. */
  layout: string;
}

/**
 * What the steps before the text steps have done, which the render reads: the project read, the
 * contents chosen, the section types given, the layouts given, and the styles and text options
 * set. A step that changes none of them keeps the same plan, so it keeps the same render.
 */
export interface RenderPlan {
  /** The model, as the render reads it. */
  readonly model: ScrivenerModel;
  /** What the compile takes besides its model. */
  readonly options: RepeatedCompile;
  /** The source step has run: the compile has read the project. */
  readonly read: boolean;
  /** The contents step has run: the compile takes the items it chooses. */
  readonly contents: boolean;
  /** The section types step has run: each item has its section type. */
  readonly sectionTypes: boolean;
  /**
   * The section types that have a layout step of their own in the order. Each takes its layout
   * when its step runs. Every other section type takes its layout with the section types.
   */
  readonly branchedLayouts: ReadonlySet<string>;
  /** The section types whose layout step has run. */
  readonly givenLayouts: ReadonlySet<string>;
  /** The styles step has run: each style comes out as the format says. */
  readonly styles: boolean;
  /** The options step has run: the compile keeps and converts the text as the Options tab says. */
  readonly textOptions: boolean;
}

/** What the render made: each section's entry, and what the render numbered and left as written. */
export interface RenderedCompile {
  /** The model as the render read it, with the styles, text options and layouts of the plan. */
  input: CompileInput;
  /** The item called "Metadata", first in the compile, which adds to the metadata block. */
  metadataItem: BinderItem | undefined;
  /** The IDs of the items outside the compile group, which count for the counters only. */
  outside: ReadonlySet<string>;
  /** Each section's entry, in compile order. */
  entries: Entry[];
  /** The footnotes, in the order they number. */
  notes: Note[];
  /** The footnotes of the items outside the compile group, which only the counts read. */
  outsideNotes: Note[];
  /** Each `<$…>` the render left as written. */
  strays: LeftAsWritten[];
  /** Each linked image whose file is not there. */
  missing: MissingIn[];
  /** Each style that a section's text uses and the project's list does not have. */
  unlisted: UnlistedIn[];
  /** The ends of fenced code that the render found, by the document they are in. */
  fenced: Map<string, FencedDocument>;
}

/** The text options of a compile whose options step has not run: it keeps all and converts none. */
const NO_TEXT_OPTIONS: TextOptions = {
  convertLists: false,
  convertLinks: false,
  removeAnnotations: false,
  removeComments: false,
  removeFootnotes: false,
  deleteStruckThrough: false,
};

/** The format with no style settings, for a compile whose styles step has not run. */
function withoutStyles(format: CompileFormat): CompileFormat {
  const unstyled: CompileFormat = { ...format, styles: new Map() };
  delete unstyled.blockQuoteStyle;
  delete unstyled.codeBlockStyle;
  delete unstyled.codeSpanStyle;
  delete unstyled.captionStyle;
  return unstyled;
}

/** The layout of each section type that takes one, as the plan's steps give them. */
function plannedLayouts(plan: RenderPlan, model: ScrivenerModel): Map<string, string> {
  if (!plan.sectionTypes) {
    return new Map();
  }
  const { branchedLayouts, givenLayouts } = plan;
  const given = [...model.assignment.layouts].filter(
    ([sectionType]) => !branchedLayouts.has(sectionType) || givenLayouts.has(sectionType),
  );
  return new Map(given);
}

/**
 * A model with the plan's styles, text options and layouts: a style, an option or a layout whose
 * step has not run does nothing.
 *
 * @param plan - What the steps before the text steps have done.
 * @param model - The model.
 * @returns The model as the plan's render reads it.
 */
export function plannedModel(plan: RenderPlan, model: ScrivenerModel = plan.model): ScrivenerModel {
  return {
    ...model,
    format: plan.styles ? model.format : withoutStyles(model.format),
    settings: plan.textOptions ? model.settings : { ...model.settings, text: NO_TEXT_OPTIONS },
    assignment: { ...model.assignment, layouts: plannedLayouts(plan, model) },
  };
}

/**
 * Keeps each fence end of an item's render with the document it is in. Each line is its
 * document's, once, however many include links bring the document in.
 *
 * @param fenced - The fence ends so far, by document.
 * @param input - The model as the compile reads it.
 * @param item - The item whose render found the ends.
 * @param ends - The fence ends.
 */
async function holdFenceEnds(
  fenced: Map<string, FencedDocument>,
  input: CompileInput,
  item: BinderItem,
  ends: FenceEnd[],
): Promise<void> {
  for (const end of ends) {
    const holder = end.included === undefined ? item : findItem(input.index, end.included);
    const held = fenced.get(holder.id) ?? {
      document: await adaptiveTitleAsync(holder, input.documents.promises),
      item: holder.id,
      ends: [],
    };
    if (!held.ends.some(({ line }) => line === end.line)) {
      held.ends.push(end);
    }
    fenced.set(holder.id, held);
  }
}

/**
 * Each image that an item's text names and the compile did not find, with the item that holds the
 * name: an included document, where an include link brings its text in, or else the item itself. One
 * that a section layout names is in no item.
 *
 * @param input - The model as the compile reads it.
 * @param images - The images.
 * @param item - The item whose text it is, if any.
 * @returns Each image, with its item.
 */
export const missingIn = (
  input: CompileInput,
  images: readonly MissingImage[],
  item?: BinderItem,
): MissingIn[] =>
  images.map(({ path, file, included, text, layout }) => ({
    path,
    file,
    ...(text ? { text } : {}),
    ...(included === undefined
      ? { item: layout === undefined ? item : undefined, layout }
      : { item: findItem(input.index, included) }),
  }));

/**
 * Each style that an item's text uses and the project's list does not have, with the item that holds
 * the text: an included document, where an include link brings its text in, or else the item itself.
 */
export const unlistedIn = (
  input: CompileInput,
  styles: readonly UnlistedStyle[],
  item: BinderItem,
): UnlistedIn[] =>
  styles.map(({ id, included }) => ({
    id,
    item: included === undefined ? item : findItem(input.index, included),
  }));

/**
 * Keeps what the render of an item numbered and left as written, and gives its text. An item
 * outside the compile group keeps its footnotes alone, for the counts.
 *
 * @param made - What the render has made so far.
 * @param rendered - The item's render.
 * @param item - The item.
 * @returns The render's text.
 */
export async function collect<T extends Rendered>(
  made: RenderedCompile,
  rendered: T,
  item: BinderItem,
): Promise<T['text']> {
  if (made.outside.has(item.id)) {
    made.outsideNotes.push(...rendered.notes.map((note) => ({ note, item })));
    return rendered.text;
  }
  made.notes.push(...rendered.notes.map((note) => ({ note, item })));
  made.strays.push(...rendered.leftAsWritten.map((placeholder) => ({ placeholder, item })));
  made.missing.push(...missingIn(made.input, rendered.missingImages, item));
  await holdFenceEnds(made.fenced, made.input, item, rendered.fenceEnds);
  return rendered.text;
}

/** The items the plan's compile takes: none until it has read the project and chosen them. */
async function listedItems(plan: RenderPlan, input: CompileInput): Promise<CompiledItem[]> {
  if (!plan.read || !plan.contents) {
    return [];
  }
  return await compileContentsAsync(input, plan.options);
}

/** Renders the plan's sections, one after another: each counts the notes of those before it. */
async function render(plan: RenderPlan): Promise<RenderedCompile> {
  const planned: CompileInput = {
    ...compileInput(plannedModel(plan), plan.options.language),
    ...(plan.options.keepsShapers ? { keepsShapers: true } : {}),
  };
  const listed = await listedItems(plan, planned);
  // A first item called "Metadata" adds to the metadata block instead of compiling as a section,
  // when it is in the group.
  const { metadata, sections } = splitMetadata(listed);
  const written = await withOwnBlocks(
    planned,
    usedLayoutIds(
      planned,
      sections.filter(({ outside }) => !outside),
    ),
  );
  // The layouts that only items outside the compile group take give the output nothing, and no warning.
  const { format } = await withOwnBlocks(
    { ...written, leftOut: new LeftOut() },
    usedLayoutIds(planned, sections),
  );
  const input = { ...written, format };
  const made: RenderedCompile = {
    input,
    metadataItem: metadata?.outside ? undefined : metadata?.item,
    // Outside the compile group, an item counts for the counters and the counts, and the
    // compile keeps nothing else.
    outside: new Set(listed.filter((entry) => entry.outside).map(({ item }) => item.id)),
    entries: [],
    notes: [],
    outsideNotes: [],
    strays: [],
    missing: [],
    unlisted: [],
    fenced: new Map(),
  };
  for (const compiledItem of sections) {
    const unlistedStyles: UnlistedStyle[] = [];
    const entry = await sectionEntry(
      { ...input, unlistedStyles },
      compiledItem,
      counted(made.notes),
      (rendered, item) => collect(made, rendered, item),
    );
    made.entries.push(entry);
    if (!compiledItem.outside) {
      made.unlisted.push(...unlistedIn(input, unlistedStyles, compiledItem.item));
    }
  }
  return made;
}

/** The render of each plan, made or under way. */
const renders = new WeakMap<RenderPlan, Promise<RenderedCompile>>();

/** Renders a plan's sections. A render that fails keeps nothing. */
async function keptRender(plan: RenderPlan): Promise<RenderedCompile> {
  try {
    return await render(plan);
  } catch (error) {
    renders.delete(plan);
    throw error;
  }
}

/**
 * The render of a plan's sections, made once for each plan. Calls for one plan at the same time share
 * one render. After a render that fails, the next call renders again. What reads it copies what it
 * changes.
 *
 * @param plan - What the steps before the text steps have done.
 * @returns The render.
 * @throws Error When the read of a document fails, which names its file.
 */
export function renderedSections(plan: RenderPlan): Promise<RenderedCompile> {
  const made = renders.get(plan) ?? keptRender(plan);
  renders.set(plan, made);
  return made;
}
