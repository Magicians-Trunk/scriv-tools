/** Whether a project is still as `createProject` made it, with nothing of a person's in it. */
import { listFormats } from '../../compile/compile-format.ts';
import type { DocumentReads } from '../../document/document.ts';
import { same } from '../../rtf/rich-text.ts';
import type { BinderItem } from '../../binder/binder-item.ts';
import { memoryFiles } from '../memory-files.ts';
import { createProject, PROJECT_ID } from '../new-project.ts';
import { flatten } from '../project.ts';
import type { Project } from '../project.ts';

/** An item as a new project has it, without its ID and its dates. */
const itemAsMade = ({ type, title, metadata, children }: BinderItem): unknown => ({
  type,
  title,
  metadata,
  children: children.map(itemAsMade),
});

/** What a person can change in a project beside its formats, as `settingsOf` says. */
function choicesOf({ binder, sectionTypes, styles, compileSettings }: Project): unknown[] {
  const { metadata: _, ...choices } = compileSettings?.projectSettings ?? {};
  const settings = { ...compileSettings, projectSettings: choices };
  return [binder.map(itemAsMade), sectionTypes, styles, settings];
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && PROJECT_ID.test(value);

/** Settings with no ID in them. */
const withoutIds = (settings: unknown): unknown =>
  JSON.parse(JSON.stringify(settings, (_, value: unknown) => (isId(value) ? '' : value)));

/**
 * What a new project holds that a person can change, without the custom fields that a file needs and
 * without the metadata of its compile. The number of each ID takes its place, in the order that the
 * project names them. The layouts of each format come first, by their names.
 */
async function settingsOf(project: Project): Promise<unknown> {
  const layouts = (await listFormats(project)).map(({ id, name, model }) => [
    id,
    name,
    model.sectionLayouts.map((layout) => [layout.id, layout.name]),
  ]);
  const ids = new Map<string, number>();
  const numbered = (_: string, value: unknown) => {
    if (!isId(value)) {
      return value;
    }
    const number = ids.get(value) ?? ids.size;
    ids.set(value, number);
    return number;
  };
  return JSON.parse(JSON.stringify([layouts, choicesOf(project)], numbered));
}

/** What a new project holds, with its links as Markdown or as words. */
async function readNew(convertLinks: boolean) {
  const made = await createProject('/', 'Made', '', memoryFiles(), { convertLinks });
  return { choices: withoutIds(choicesOf(made)), settings: await settingsOf(made) };
}

/** What `readNew` gave, by whether the links are Markdown. */
const NEW = new Map<boolean, ReturnType<typeof readNew>>();

/** Whether an item has no text, no notes and no synopsis. */
async function isEmpty(documents: DocumentReads, { id }: BinderItem): Promise<boolean> {
  const parts = await Promise.all([documents.text(id), documents.text(id, 'notes')]);
  const isBare = parts.every(({ paragraphs }) =>
    paragraphs.every(({ content }) => content.length === 0),
  );
  return isBare && (await documents.synopsis(id)) === '';
}

/**
 * Whether a project is as `createProject` made it: with its one empty document, and the styles, section
 * types and compile settings of a new project. Its custom fields, its name and the metadata of its
 * compile say nothing of it.
 *
 * @param project - The project.
 * @param documents - Its documents, as promises.
 */
export async function isAsMade(project: Project, documents: DocumentReads): Promise<boolean> {
  const { options } = project.compileSettings?.projectSettings ?? {};
  const convertLinks = options?.convertLinksToMmd !== undefined;
  const made = NEW.get(convertLinks) ?? readNew(convertLinks);
  NEW.set(convertLinks, made);
  const { choices, settings } = await made;
  if (!same(withoutIds(choicesOf(project)), choices)) {
    return false;
  }
  for (const item of flatten(project.binder)) {
    if (!(await isEmpty(documents, item))) {
      return false;
    }
  }
  // A project with a format that the library can't read is not as it was made.
  return same(await settingsOf(project).catch(() => undefined), settings);
}
