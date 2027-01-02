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

/**
 * What a new project holds that a person can change, without the custom fields that a file needs and
 * without the metadata of its compile. The number of each ID takes its place, in the order that the
 * project names them. The layouts of each format come first, by their names.
 */
async function settingsOf(project: Project): Promise<unknown> {
  const { binder, sectionTypes, styles, compileSettings } = project;
  const layouts = (await listFormats(project)).map(({ id, name, model }) => [
    id,
    name,
    model.sectionLayouts.map((layout) => [layout.id, layout.name]),
  ]);
  const ids = new Map<string, number>();
  const numbered = (_: string, value: unknown) => {
    if (typeof value !== 'string' || !PROJECT_ID.test(value)) {
      return value;
    }
    const number = ids.get(value) ?? ids.size;
    ids.set(value, number);
    return number;
  };
  const { metadata: _, ...choices } = compileSettings?.projectSettings ?? {};
  const settings = { ...compileSettings, projectSettings: choices };
  return JSON.parse(
    JSON.stringify([layouts, binder.map(itemAsMade), sectionTypes, styles, settings], numbered),
  );
}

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
  const made = await createProject('/', 'Made', '', memoryFiles(), {
    convertLinks: options?.convertLinksToMmd !== undefined,
  });
  // A project with a format that the library can't read is not as it was made.
  const settings = await settingsOf(project).catch(() => undefined);
  if (!same(settings, await settingsOf(made))) {
    return false;
  }
  const empty = await Promise.all(flatten(project.binder).map((item) => isEmpty(documents, item)));
  return empty.every(Boolean);
}
