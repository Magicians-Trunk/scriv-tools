/** A second ingest of a folder, for tests: a project that took it in once, and what each does to it. */
import type { BinderItem } from '../src/binder/binder-item.ts';
import { filesAsWritten } from '../src/compile/files-as-written.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import type { FormatDesign } from '../src/compile/format-design.ts';
import { setFormatDesign } from '../src/compile/format-edit.ts';
import { plainDocument } from '../src/document/document.ts';
import { placeholdersIn } from '../src/markdown/filled-text.ts';
import type { PlacesLink } from '../src/markdown/followed-links.ts';
import type { TakesLinkOut } from '../src/markdown/kept-links.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import {
  blank,
  compiled,
  FIELD,
  fromFolder,
  ingested,
  inUse,
  modelOf,
  put,
} from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** A file of two sections. */
export const SECTIONS = '# A\n\nFirst words.\n\n# B\n\nSecond words.\n';

/** The items that keep a file's path, in the binder's order. */
export const itemsOf = async ({ dir, files }: Blank, name: string) =>
  flatten((await openInMemory(dir, files)).binder).filter(
    ({ metadata }) => metadata?.custom[FIELD] === name,
  );

/** Changes the last item of `a.md` as a person does in the binder, and saves. */
export async function changeLast(
  project: Blank,
  change: (item: BinderItem, binder: BinderItem[]) => void,
): Promise<string> {
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const opened = await openInMemory(project.dir, project.files);
  change(
    flatten(opened.binder).find((item) => item.id === id)!,
    opened.binder,
  );
  await saveProject(opened, {});
  return id;
}

/** Each placeholder that the compile fills in for `a.md`, as the project has it. */
export const placeholdersOf = async (project: Blank) =>
  placeholdersIn((await filesAsWritten(await modelOf(project, 'GitHub'), FIELD)).get('a.md')!).map(
    ({ text }) => text,
  );

/** Gives the last item of `a.md` other text, as a person does in the editor. */
export async function changeText(project: Blank, text: string): Promise<void> {
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const opened = await openInMemory(project.dir, project.files);
  await saveProject(opened, { documents: new Map([[id, { content: plainDocument(text) }]]) });
}

/** What a layout of a format says. */
export type LayoutDesign = FormatDesign['layouts'][number];

/** Gives each layout of the GitHub format text of its own around an item, and other changes. */
export async function wrapped(
  made: Project,
  around: Partial<LayoutDesign> = { prefix: '::: {file}\n\n', suffix: '\n\n:::' },
): Promise<void> {
  const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
  const design = readFormatDesign(github);
  const layouts = design.layouts.map((each) => ({ ...each, ...around }));
  await setFormatDesign(made, github, { ...design, layouts });
  await saveProject(made, { formats: [github] });
}

/** Takes the styles that `goes` picks out of the GitHub format. */
async function withoutStyles(
  made: Project,
  goes: (style: FormatDesign['styles'][number]) => boolean,
): Promise<void> {
  const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
  const design = readFormatDesign(github);
  const styles = design.styles.filter((style) => !goes(style));
  await setFormatDesign(made, github, { ...design, styles });
  await saveProject(made, { formats: [github] });
}

/** Takes the style that writes `***` out of the GitHub format, as an older project has none. */
export const withoutBoth = (made: Project): Promise<void> =>
  withoutStyles(made, ({ prefix }) => prefix === '***');

/** Takes the alerts out of the GitHub format, which then writes no marks of struck-through text. */
export const withoutAlerts = (made: Project): Promise<void> =>
  withoutStyles(made, ({ prefix }) => prefix.startsWith('> [!'));

/** Takes the style of quotes out of the GitHub format. */
export const withoutQuotes = (made: Project): Promise<void> =>
  withoutStyles(made, ({ name }) => name === 'Block Quote');

/** What takes an item out of the compile, in the binder that holds it. */
export type Leaves = (item: BinderItem, binder: BinderItem[]) => void;

/** Takes an item out of the compile. */
export function exclude(item: BinderItem): void {
  item.metadata!.includeInCompile = false;
}

/** Moves an item to the Trash. */
export function trash(item: BinderItem, binder: BinderItem[]): void {
  const held = flatten(binder).find(({ children }) => children.includes(item))!;
  held.children.splice(held.children.indexOf(item), 1);
  binder.find(({ type }) => type === 'TrashFolder')!.children.push(item);
}

/** What goes between the sections of a project, and what makes such a project. */
export const SECTION_GAPS = [
  { gap: 'an empty line', make: inUse },
  { gap: 'a single return', make: fromFolder },
];

/** A project that `make` makes, a blank one by default, and that took `texts` in once. */
export async function taken(
  texts: Record<string, string>,
  change?: (project: Project) => void | Promise<void>,
  make: typeof blank = blank,
): Promise<Blank> {
  const project = await make(texts, change);
  await ingested(project);
  return project;
}

/** What an ingest of the folder with these files says and does, and the files compiled after it. */
export async function again(
  project: Blank,
  texts: Record<string, string> = {},
  takesLinkOut?: TakesLinkOut,
  placesLink?: PlacesLink,
) {
  await put(project, texts);
  const { result } = await ingested(project, 'GitHub', takesLinkOut, placesLink);
  const { leftOut, standing, linksOut, newItems, changedItems, titles, updated } = result;
  const files = await compiled(project);
  return {
    leftOut,
    standing,
    linksOut,
    newItems,
    changedItems,
    titles,
    updated,
    writtenOtherwise: result.writtenOtherwise,
    files,
  };
}
