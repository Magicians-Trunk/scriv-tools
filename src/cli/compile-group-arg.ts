/** `compile --group`: the compile group, as the Compile menu of the Contents tab picks it. */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import type { BinderItem } from '../binder/binder-item.ts';
import { parseSelector } from '../binder/selector.ts';
import { DRAFT_GROUP } from '../compile/compile-group.ts';
import { SELECTION_TYPE } from '../compile/compile-settings.ts';
import type { CompileGroup } from '../compile/compile-group.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { projectDocuments } from '../document/document.ts';
import { adaptiveTitleAsync, draftFolder, flatten, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { readUiState } from '../project/window-state.ts';
import { onlyItem } from './selected.ts';

/** The value of `--group` for the Draft folder. */
const DRAFT = 'draft';
/** The value of `--group` for the items selected in the binder. */
const SELECTION = 'selection';
/** What starts the value of `--group` for a collection. */
const COLLECTION = 'collection:';

export const group = {
  type: 'string',
  valueHint: 'group',
  description:
    'The compile group: the part of the project to compile, as the Compile menu of the Contents tab picks it. ' +
    'Without this option, the compile takes the group that the compile panel showed last, or the Draft folder. ' +
    `${DRAFT} is the Draft folder. ` +
    `${SELECTION} is the items selected in the binder, as the project saved them. ` +
    `${COLLECTION}<title> is a collection, such as ${COLLECTION}Search Results. ` +
    'Any other value is a selector, id:<ID> or path:<binder path>, that names one folder in the Draft folder, or one document there with documents inside it.',
} as const;

/** A usage error about `--group`. */
const wrong = (message: string, code: ExitCode = EXIT.usage) =>
  new UsageError(message, ['group'], code);

/**
 * The current selection of a command line: the items selected in the binder, as the project saved
 * them. `--group selection` and a contents filter on Documents in Current Selection take it.
 *
 * @param project - The project.
 * @returns The binder IDs of the items, or nothing where the project saved none.
 */
async function savedSelection(
  project: Pick<Project, 'dir' | 'files'>,
): Promise<string[] | undefined> {
  const { held } = await readUiState(project);
  const ids = held?.binder?.selection ?? [];
  return ids.length === 0 ? undefined : ids;
}

/**
 * The current selection that a project's contents filter goes by, or nothing where it goes by none.
 *
 * @param model - The project, with its compile settings.
 * @returns The binder IDs of the items.
 * @throws {@link UnsupportedError} When the filter goes by the selection and the project saved none.
 */
export async function filteredSelection({
  project,
  settings,
}: Pick<ScrivenerModel, 'project' | 'settings'>): Promise<string[] | undefined> {
  if (settings.filter?.field !== 'selection') {
    return undefined;
  }
  const ids = await savedSelection(project);
  if (ids === undefined) {
    throw settingStop(
      'contents/filter-selection',
      'a contents filter on the current selection, and the project saved no selection',
      "Select documents in the binder and save the project, choose another filter, or turn the filter off, in Scrivener's compile panel",
    );
  }
  return ids;
}

/** The compile group of the items selected in the binder, as the project saved them. */
async function selectedGroup(project: Project, asked: string): Promise<CompileGroup> {
  const ids = await savedSelection(project);
  if (ids === undefined) {
    throw wrong(`${asked} the items selected in the binder, and the project saved none.`);
  }
  return { kind: 'selection', ids };
}

/** The way from the group that the project keeps to the whole project. */
const TO_DRAFT = `Give --group ${DRAFT} for the whole Draft folder`;

/** Whether an item is somewhere in the Draft folder. */
function isInDraft(project: Project, item: BinderItem): boolean {
  const { parents } = indexBinder(project.binder);
  const draft = draftFolder(project);
  let up = parents.get(item);
  while (up && up !== draft) {
    up = parents.get(up);
  }
  return up !== undefined;
}

/** The error of a kept group that the project no longer has where the compile takes it from. */
const goneGroup = (what: string, where: string) =>
  wrong(
    `The project keeps ${what} as its compile group, and ${where}. ${TO_DRAFT}, or choose another group in Scrivener's compile panel.`,
    EXIT.notFound,
  );

/** The folder or document that the project keeps as its compile group, by its title. */
async function keptContainer(project: Project, id: string): Promise<string> {
  const item = flatten(project.binder).find((each) => each.id === id);
  if (item === undefined || !isInDraft(project, item)) {
    throw goneGroup('a folder', `its Draft folder does not have that folder, ${id}`);
  }
  const { promises } = projectDocuments(project.dir, project.files);
  return `"${await adaptiveTitleAsync(item, promises)}"`;
}

/** The collection that the project keeps as its compile group, by its title. */
function keptCollection({ collections }: Project, id: string): string {
  const collection = collections.find((each) => each.id === id);
  if (collection === undefined) {
    throw goneGroup('a collection', `it has no such collection, ${id}`);
  }
  return `the collection "${collection.title}"`;
}

/** Hears what a command says of the compile group that it takes from the project. */
type SaysGroup = (message: string) => void;

/** What a command says of the compile group that it takes from the project. */
const takesKept = (what: string) =>
  `The project keeps ${what} as its compile group, and the command takes that group. ${TO_DRAFT}.`;

/** The compile group that the compile panel showed last, which the project keeps. */
async function keptGroup(project: Project, say: SaysGroup): Promise<CompileGroup> {
  const kept = project.compileSettings?.projectSettings.content?.group;
  switch (kept?.type) {
    case undefined:
      return DRAFT_GROUP;
    case 'BinderItem':
      say(takesKept(await keptContainer(project, kept.id)));
      return { kind: 'container', id: kept.id };
    case 'Collection':
      say(takesKept(keptCollection(project, kept.id)));
      return { kind: 'collection', id: kept.id };
    case SELECTION_TYPE: {
      const selected = await selectedGroup(
        project,
        `The compile panel showed Current Selection last. Give --group ${DRAFT} for the Draft folder. The compile group takes`,
      );
      say(takesKept('the items selected in the binder'));
      return selected;
    }
    default:
      throw settingStop(
        'contents/group-kept',
        `a compile group of the type "${kept!.type}"`,
        `Give --group, such as --group ${DRAFT}`,
      );
  }
}

/**
 * The compile group that the value of `--group` names in the project, or the one that the project
 * keeps with no value.
 *
 * @param project - The project.
 * @param value - The value of `--group`, if the command line has one.
 * @param say - Hears of a group that the project keeps, and that the command line does not name.
 * @throws {@link UsageError} When it names nothing that the Compile menu offers, or the project no
 *   longer has the group that it keeps.
 */
export async function compileGroupOf(
  project: Project,
  value: string | undefined,
  say: SaysGroup,
): Promise<CompileGroup> {
  if (value === undefined) {
    return await keptGroup(project, say);
  }
  if (value === DRAFT) {
    return DRAFT_GROUP;
  }
  if (value === SELECTION) {
    return await selectedGroup(project, `--group ${SELECTION} takes`);
  }
  if (value.startsWith(COLLECTION)) {
    const title = value.slice(COLLECTION.length);
    const found = project.collections.find(
      (collection) => collection.title === title && collection.type !== 'Binder',
    );
    if (found) {
      return { kind: 'collection', id: found.id };
    }
    const titles = project.collections
      .filter(({ type }) => type !== 'Binder')
      .map((collection) => collection.title);
    throw wrong(
      `The project has no collection called "${title}". Its collections are: ${titles.join(', ')}.`,
      EXIT.notFound,
    );
  }
  const documents = projectDocuments(project.dir, project.files);
  const item = await onlyItem({ project, documents }, parseSelector([value]));
  if (!isInDraft(project, item) || item.children.length === 0) {
    throw wrong(
      `--group ${value} names an item that is not a folder, or a document with documents inside it, in the Draft folder.`,
    );
  }
  return { kind: 'container', id: item.id };
}

/**
 * The compile group that an uncompile compares with: the one that `--group` names, or the one that
 * the project of the last commit keeps, as the compile that wrote the files took it.
 *
 * @param project - The project at the last commit.
 * @param value - The value of `--group`, if the command line has one.
 * @param say - Hears of a group that the project keeps, and that the command line does not name.
 * @throws {@link UsageError} As `compileGroupOf` throws, and for the items selected in the binder.
 */
export async function comparedGroupOf(
  project: Project,
  value: string | undefined,
  say: SaysGroup,
): Promise<CompileGroup> {
  const compared = await compileGroupOf(project, value, say);
  if (compared.kind === 'selection') {
    throw wrong(
      `The compile group is the items selected in the binder. The project keeps only the last selection, so nothing says which documents the files came from. Take the changes into the project by hand, or give --group with the group that wrote the files, such as --group ${DRAFT}.`,
    );
  }
  return compared;
}
