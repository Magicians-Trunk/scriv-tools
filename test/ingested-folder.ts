/** A folder of Markdown files taken into a blank project by the Source rules, all in memory. */
import * as path from 'pathe';
import { newBinderItem } from '../src/binder/binder-item.ts';
import { withEdits } from '../src/compile/apply-change-set.ts';
import { compileFiles } from '../src/compile/compile-files.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { orderedSteps } from '../src/compile/compile-order.ts';
import { readForEditing } from '../src/edit/editable.ts';
import type { PlacesLink } from '../src/markdown/followed-links.ts';
import type { TakesLinkOut } from '../src/markdown/kept-links.ts';
import { keepFileLines } from '../src/project/folder-lines.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { textBytes } from '../src/project/files.ts';
import { readModel, withMarkdownStyle } from '../src/project/model.ts';
import type { ScrivenerModel } from '../src/project/model.ts';
import { createProject } from '../src/project/new-project.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import type { SourceSettings } from '../src/steps/source-settings.ts';
import type { TriedIngest } from '../src/markdown/changed-kinds.ts';
import { classifyFolder } from '../src/markdown/classify-folder.ts';
import { heldNames } from '../src/markdown/ignored-files.ts';
import { landingLevels } from '../src/markdown/landing-levels.ts';
import { ingestByRules } from '../src/markdown/ingest-by-rules.ts';
import { folderStyle } from '../src/markdown/folder-style.ts';
import type { MarkdownStyle } from '../src/document/markdown-style.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';

/** The folder of Markdown files, in the project's files in memory. */
export const ROOT = '/docs';

/** The field that holds each file's path. */
export const FIELD = 'targetfile';

/** A blank project with a TargetFile field, as New Project makes one, in memory. */
export interface Blank {
  dir: string;
  files: MemoryFiles;
  /** How its compile writes lists and tables. As Scrivener does without it. */
  style?: MarkdownStyle;
}

/** A project as `createProject` makes it, changed by `change`, whose folder holds `texts`. */
export async function untouched(
  texts: Record<string, string>,
  change: (project: Project) => void | Promise<void> = () => undefined,
): Promise<Blank> {
  const files = memoryFiles([]);
  const project = await createProject('/work', 'Book', 'Mac', files);
  project.customFields.push({ id: FIELD, type: 'Text', title: 'TargetFile' });
  await change(project);
  await saveProject(project, {});
  const held = { dir: project.dir, files };
  await put(held, texts);
  return held;
}

/**
 * A blank project, changed by `change`, whose folder holds `texts`. A note in its Research folder
 * puts it in use, so the files that come in leave its compile format as it is.
 */
export const blank = (
  texts: Record<string, string>,
  change: (project: Project) => void | Promise<void> = () => undefined,
): Promise<Blank> =>
  untouched(texts, async (project) => {
    const research = project.binder.find(({ type }) => type === 'ResearchFolder')!;
    research.children.push(newBinderItem('Text', 'A note'));
    await change(project);
  });

/** Turns Convert rich text to Markdown on in a project, with its own marks as typed. */
export function converting(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = {
    convert: true,
    doNotEscape: true,
  };
}

/** Turns Convert rich text to Markdown on in a project, with its special characters escaped. */
export function escaping(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = {
    convert: true,
    doNotEscape: false,
  };
}

/**
 * A blank project that starts from a folder of Markdown files, as New Project from Folder makes one,
 * changed by `change`.
 */
export async function fromFolder(
  texts: Record<string, string>,
  change?: (project: Project) => void | Promise<void>,
): Promise<Blank> {
  const held = await blank(texts, change);
  const project = await openInMemory(held.dir, held.files);
  await saveProject(project, { formats: [await keepFileLines(project)] });
  return held;
}

/** Puts files in the folder. */
export const put = ({ files }: Blank, texts: Record<string, string>) =>
  files.writeAll(
    Object.entries(texts).map(([name, text]) => [path.join(ROOT, name), textBytes(text)]),
  );

/** The model of the project as its files hold it, with a format. */
export const modelOf = async ({ dir, files, style }: Blank, format: string) =>
  withMarkdownStyle(await readModel(await openInMemory(dir, files), format), style);

/** A project from a folder that compiles in the style of the folder's own files. */
export async function inOwnStyle(texts: Record<string, string>): Promise<Blank> {
  const held = await fromFolder(texts);
  return { ...held, style: await folderStyle(held.files.promises, ROOT) };
}

/** A model whose Source step says how a new file comes in. */
export const comingInAs = (
  model: ScrivenerModel,
  newFileAs: SourceSettings['newFileAs'],
): ScrivenerModel =>
  newFileAs === undefined
    ? model
    : { ...model, order: { steps: orderedSteps(model), source: { rules: {}, newFileAs } } };

/** Takes the folder in under the Draft by its classification, and saves. */
export async function ingested(
  project: Blank,
  format = 'GitHub',
  takesLinkOut?: TakesLinkOut,
  placesLink?: PlacesLink,
  newFileAs?: SourceSettings['newFileAs'],
  made?: ReadonlySet<string>,
) {
  const model = comingInAs(await modelOf(project, format), newFileAs);
  const under = model.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const landsAt = landingLevels(model, under, FIELD, await heldNames({ model }, FIELD));
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project), { landsAt });
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const { binder } = editing.project;
  const draft = binder.find(({ type }) => type === 'DraftFolder')!;
  const result = await ingestByRules(
    editing,
    draft,
    ROOT,
    {
      classification,
      model,
      ...(takesLinkOut ? { takesLinkOut } : {}),
      ...(placesLink ? { placesLink } : {}),
      ...(made ? { made } : {}),
    },
    styleRoles(editing.project),
    FIELD,
  );
  if (result.problems.length > 0) {
    throw new Error(result.problems.join('\n'));
  }
  const { formats } = result;
  await saveProject(editing.project, {
    documents: await withEdits(editing, result.documents, result.edits),
    ...(formats ? { formats } : {}),
  });
  return { result, classification };
}

/** Takes the folder in as `ingested` does, and gives what the review reads of it before the save. */
export async function tried(project: Blank, format = 'GitHub'): Promise<TriedIngest> {
  const model = await modelOf(project, format);
  const roles = styleRoles(model.project);
  const classification = await classifyFolder(model, ROOT, roles);
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const classified = { classification, model };
  const result = await ingestByRules(editing, draft, ROOT, classified, roles, FIELD);
  return { editing, ingested: result, model, classification, root: ROOT, field: FIELD };
}

/** The text that the compile writes to each file. */
export const compiled = async (project: Blank, format = 'GitHub') =>
  Object.fromEntries(
    (await compileFiles(await modelOf(project, format), FIELD)).files.map(({ name, text }) => [
      name,
      text,
    ]),
  );

/** A file's text in a compile that converts links, which shows the links of the project. */
export async function linkedText(project: Blank, name: string): Promise<string> {
  const model = await modelOf(project, 'GitHub');
  const text = { ...model.settings.text, convertLinks: true };
  const { files } = await compileFiles({ ...model, settings: { ...model.settings, text } }, FIELD);
  return files.find((file) => file.name === name)!.text;
}

/** Gives texts the GitHub format's layout that writes their titles as headings, and their text. */
export async function titledTexts(project: Project): Promise<void> {
  const github = (await listFormats(project)).find(({ name }) => name === 'GitHub')!;
  const named = (layout: string) =>
    github.model.sectionLayouts.find(({ name }) => name === layout)!.id;
  for (const { sectionLayouts } of project.compileSettings!.formats) {
    for (const each of sectionLayouts.filter(({ layoutId }) => layoutId === named('Text Only'))) {
      each.layoutId = named('Title and Text');
    }
  }
}
