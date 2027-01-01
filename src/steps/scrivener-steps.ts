/**
 * Scrivener's steps for a project's compile, in the order Scrivener's compile runs them, with each
 * step's settings as the project's compile settings and format give them.
 */
import { UnsupportedError } from '../project/unsupported.ts';
import {
  compileContentsAsync,
  compiledTypeId,
  splitMetadata,
  widened,
} from '../compile/compile-contents.ts';
import type { CompiledItem } from '../compile/compile-contents.ts';
import { targetFileField } from '../compile/target-file.ts';
import { compileInput } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { writesOwnText } from '../compile/layout-own-text.ts';
import { isMetadataDocument, writesMetadataBlock } from '../project/metadata.ts';
import type { StepToRunBack } from './runs-back.ts';
import type { StepSettings } from './step-catalog.ts';
import type { StepType } from './step-types.ts';

/** The ID of the step for one section type's layout. */
export const layoutStepId = (sectionType: string) => `layout:${sectionType}`;

/** A step of Scrivener's, with its settings. */
export type ScrivenerStep = {
  [Type in Exclude<StepType, 'source'>]: {
    /** The step's ID: its type, or for a layout step the ID that `layoutStepId` gives. */
    id: string;
    /** The step. */
    type: Type;
    /** The step's settings, as the project gives them. */
    settings: StepSettings<Type>;
  };
}[Exclude<StepType, 'source'>];

/**
 * The items the compile takes, in order, as the Contents tab lists them. A filter that stops the
 * compile leaves out none of them here, since the project has its steps all the same.
 */
async function listedContents(model: ScrivenerModel): Promise<CompiledItem[]> {
  try {
    return await compileContentsAsync(compileInput(model));
  } catch (error) {
    if (!(error instanceof UnsupportedError)) {
      throw error;
    }
    const { filter: _filter, ...settings } = model.settings;
    return await compileContentsAsync(compileInput({ ...model, settings }));
  }
}

/**
 * The section types the compile gives its sections, by ID, in the order of the first section of
 * each. A first document called "Metadata" is no section, and neither is an item outside the
 * compile group.
 */
export const sectionTypesInUse = async (model: ScrivenerModel): Promise<string[]> =>
  typesOf(model, await listedContents(model));

/** The section types of the items that a compile lists, as {@link sectionTypesInUse} gives them. */
function typesOf({ project }: ScrivenerModel, listed: CompiledItem[]): string[] {
  const types = splitMetadata(listed)
    .sections.filter(({ outside }) => !outside)
    .map((entry) => compiledTypeId(project, entry));
  return [...new Set(types.filter((type) => type !== undefined))];
}

/** What the compile takes, from the Contents tab and the format's front and back matter. */
function contentsOf({ settings, assignment }: ScrivenerModel): StepSettings<'contents'> {
  const { scope, includeGroupText, treatAsComplete, includeSelectionDescendants, filter } =
    settings;
  return {
    scope,
    includeGroupText,
    treatAsComplete,
    includeSelectionDescendants,
    ...(filter ? { filter } : {}),
    ...(assignment.frontMatter === undefined ? {} : { frontMatter: assignment.frontMatter }),
    ...(assignment.backMatter === undefined ? {} : { backMatter: assignment.backMatter }),
  };
}

/**
 * How each style comes out, and the styles with a MultiMarkdown meaning: the Styles part's
 * settings.
 *
 * @param model - The model, whose format sets the styles.
 * @returns The settings.
 */
export function stylesOf({ format }: ScrivenerModel): StepSettings<'styles'> {
  const meanings = {
    blockQuoteStyle: format.blockQuoteStyle,
    codeBlockStyle: format.codeBlockStyle,
    codeSpanStyle: format.codeSpanStyle,
    captionStyle: format.captionStyle,
  };
  const named = Object.entries(meanings).filter(([, style]) => style !== undefined);
  return { styles: Object.fromEntries(format.styles), ...Object.fromEntries(named) };
}

/** The names for placeholders, and the block at the top of the output. */
function metadataOf(model: ScrivenerModel, listed: CompiledItem[]): StepSettings<'metadata'> {
  const { settings, format } = model;
  const { projectTitle, abbreviatedTitle, author, forename, surname, metadata } = settings;
  const { usePandocSyntax } = format;
  const block = writesMetadataBlock(format, settings, () => isMetadataDocument(listed[0]?.item));
  return {
    projectTitle,
    abbreviatedTitle,
    author,
    forename,
    surname,
    metadata,
    usePandocSyntax,
    block,
  };
}

/** How Write joins the sections, and the TargetFile field that splits them into many files. */
function writeOf({ project, format }: ScrivenerModel): StepSettings<'write'> {
  const { folderSeparators, textSeparators } = format;
  const field = targetFileField(project);
  return {
    folderSeparators,
    textSeparators,
    ...(field === undefined ? {} : { targetFileField: field }),
  };
}

/**
 * The layout step of each section type: first those in use, then those whose documents the scope or
 * the filter leaves out, each kind in the order of its first section. Last come the others of the
 * project, in its own order, which no document takes.
 */
function layoutSteps(
  model: ScrivenerModel,
  listed: CompiledItem[],
  every: CompiledItem[],
): ScrivenerStep[] {
  const { assignment, format, project } = model;
  const taken = new Set([...typesOf(model, listed), ...typesOf(model, every)]);
  const own = project.sectionTypes.definitions.map(({ id }) => id);
  return [...new Set([...taken, ...own])].map((sectionType) => {
    const layout = assignment.layouts.get(sectionType);
    const design = layout === undefined ? undefined : format.layouts.get(layout);
    return {
      id: layoutStepId(sectionType),
      type: 'layout',
      settings: {
        sectionType,
        ...(layout === undefined ? {} : { layout }),
        ...(design === undefined ? {} : { ownText: writesOwnText(design) }),
        ...(taken.has(sectionType) ? {} : { unused: true }),
      },
    };
  });
}

/**
 * Scrivener's steps for the model's project and format, in the order Scrivener runs them, with a
 * layout step for each section type that a document takes. Source has no settings in the project, so the list
 * starts at Contents.
 *
 * @param model - The model, whose compile settings and format give the settings.
 * @returns The steps, with Write last.
 */
export async function scrivenerSteps(model: ScrivenerModel): Promise<ScrivenerStep[]> {
  const { settings, format } = model;
  const listed = await listedContents(model);
  const every = await compileContentsAsync(widened(compileInput(model)));
  const { removeSmartPunctuation } = format;
  return [
    { id: 'contents', type: 'contents', settings: contentsOf(model) },
    { id: 'section-types', type: 'section-types', settings: {} },
    ...layoutSteps(model, listed, every),
    { id: 'styles', type: 'styles', settings: stylesOf(model) },
    { id: 'options', type: 'options', settings: settings.text },
    { id: 'placeholders', type: 'placeholders', settings: {} },
    {
      id: 'project-replacements',
      type: 'project-replacements',
      settings: { rows: settings.replacements },
    },
    {
      id: 'format-replacements',
      type: 'format-replacements',
      settings: { rows: format.replacements },
    },
    { id: 'late-placeholders', type: 'late-placeholders', settings: {} },
    { id: 'punctuation', type: 'punctuation', settings: { removeSmartPunctuation } },
    { id: 'metadata', type: 'metadata', settings: metadataOf(model, listed) },
    { id: 'footnotes', type: 'footnotes', settings: {} },
    { id: 'write', type: 'write', settings: writeOf(model) },
  ];
}

/**
 * The steps of the model's compile, as `stepRunsBack` takes them. An order that the model is given
 * holds no settings for its steps.
 */
export async function stepsToRunBack({
  order,
  ...model
}: ScrivenerModel): Promise<StepToRunBack[]> {
  return order === undefined
    ? (await scrivenerSteps(model)).map((step) => ({ ...step, bypassed: false }))
    : order.steps.map(({ type, bypassed }) => ({ type, bypassed }));
}
