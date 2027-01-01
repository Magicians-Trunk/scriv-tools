/**
 * A project's lists by name: its section types, labels and statuses found and changed as a command
 * or a script names them, as the panes of Project Settings do. Custom fields are in
 * list-fields.ts, and the stylesheet's styles in list-styles.ts.
 */
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { idsOf } from '../project/project-ids.ts';
import { named } from '../compile/format-names.ts';
import { alreadyAsAsked } from '../project/already-there.ts';
import { setSectionTypes } from '../compile/format-manage.ts';
import { NONE_ID } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import {
  newLabel,
  newListEntry,
  setLabelSettings,
  setStatusSettings,
} from '../project/project-lists.ts';
import type { ScrivxColor, Label } from '../project/scrivx.ts';
import { withEntry, without, renamed } from './list-entries.ts';
import type { EntryChange } from './list-entries.ts';

const TYPE = 'section type';

/**
 * Adds a section type, last unless given a place.
 *
 * @param project - The project, changed in place.
 * @param name - The new type's name.
 * @param at - Its place in the list, from 0.
 * @throws {@link AlreadyDifferentError} When a type has the name, at a different place. One at
 *   the place given, or with no place given, stays as it is.
 */
export function addSectionType(project: Project, name: string, at?: number): void {
  const { definitions, levels } = project.sectionTypes;
  if (alreadyAsAsked(definitions, name, TYPE, at)) {
    return;
  }
  const added = { id: idsOf(project)(`section type ${name}`), name };
  setSectionTypes(project, { definitions: withEntry(definitions, added, at), levels });
}

/**
 * Renames a section type, or moves it in the list.
 *
 * @param project - The project, changed in place.
 * @param typeName - The type's name now.
 * @param change - Its new name or place.
 * @throws {@link EditError} When there is no such type, or another has the new name.
 */
export function changeSectionType(project: Project, typeName: string, change: EntryChange): void {
  const { definitions, levels } = project.sectionTypes;
  const type = renamed(definitions, named(definitions, typeName, TYPE), change.name, TYPE);
  setSectionTypes(project, { definitions: withEntry(definitions, type, change.at), levels });
}

/**
 * Removes a section type, and each format's choice of layout for it. The items that a person set
 * it on by hand go by the binder's structure again. A level row that went by it keeps its place,
 * with the first type of the list.
 *
 * @param project - The project, changed in place.
 * @param typeName - The type's name.
 * @throws {@link EditError} When there is no such type.
 */
export function removeSectionType(project: Project, typeName: string): void {
  const { definitions, levels } = project.sectionTypes;
  const type = named(definitions, typeName, TYPE);
  setSectionTypes(project, { definitions: without(definitions, type), levels });
}

/** What the binder's structure gives types to, level by level: folders, file groups and files. */
export type LevelKind = keyof Project['sectionTypes']['levels'];

/** The rows of a kind, and the type at a level of it. No such level stops. */
function levelOf(project: Project, kind: LevelKind, level: number) {
  const rows = project.sectionTypes.levels[kind];
  const held = rows[level];
  if (held === undefined) {
    throw new NotFoundError('level', `There is no level ${level}: there are ${rows.length}.`);
  }
  return { rows, held };
}

function setLevels(project: Project, kind: LevelKind, rows: string[]): void {
  const { definitions, levels } = project.sectionTypes;
  setSectionTypes(project, { definitions, levels: { ...levels, [kind]: rows } });
}

const typeId = (project: Project, typeName: string) =>
  named(project.sectionTypes.definitions, typeName, TYPE).id;

/**
 * Gives a level of a kind its section type. Level 0 is the first row, and the last covers every
 * deeper one.
 *
 * @param project - The project, changed in place.
 * @param kind - Folders, file groups or files.
 * @param level - The row, from 0.
 * @param typeName - The section type's name.
 * @throws {@link EditError} When there is no such level or type.
 */
export function setLevelType(
  project: Project,
  kind: LevelKind,
  level: number,
  typeName: string,
): void {
  const { rows } = levelOf(project, kind, level);
  setLevels(project, kind, rows.with(level, typeId(project, typeName)));
}

/**
 * Adds a level beneath one, with that one's type unless the caller names one.
 *
 * @param project - The project, changed in place.
 * @param kind - Folders, file groups or files.
 * @param level - The row the new one goes beneath, from 0.
 * @param typeName - The new level's section type. The row above's if left out.
 * @throws {@link EditError} When there is no such level or type.
 */
export function addLevel(
  project: Project,
  kind: LevelKind,
  level: number,
  typeName?: string,
): void {
  const { rows, held } = levelOf(project, kind, level);
  const type = typeName === undefined ? held : typeId(project, typeName);
  setLevels(project, kind, rows.toSpliced(level + 1, 0, type));
}

/**
 * Removes a level, and moves those beneath it up. The last of a kind stays.
 *
 * @param project - The project, changed in place.
 * @param kind - Folders, file groups or files.
 * @param level - The row, from 0.
 * @throws {@link EditError} When there is no such level, or it is the last of its kind.
 */
export function removeLevel(project: Project, kind: LevelKind, level: number): void {
  const { rows } = levelOf(project, kind, level);
  if (rows.length === 1) {
    throw new EditError('The last level of a kind stays.');
  }
  setLevels(project, kind, rows.toSpliced(level, 1));
}

/** The lists that work one way: an entry for none, a default for new items, and a title. */
export type EntryList = 'label' | 'status';

/** A label or status list as its pane shows it. */
interface Entries {
  title: string;
  defaultId: string;
  entries: Label[];
}

const LISTS: Record<
  EntryList,
  {
    read: (project: Project) => Entries;
    put: (project: Project, list: Entries) => void;
    make: (entries: Label[], name: string) => Label;
  }
> = {
  label: {
    read: ({ labelSettings: { labels, ...rest } }) => ({ ...rest, entries: labels }),
    put: (project, { entries, ...rest }) => setLabelSettings(project, { ...rest, labels: entries }),
    make: newLabel,
  },
  status: {
    read: ({ statusSettings: { statuses, ...rest } }) => ({ ...rest, entries: statuses }),
    put: (project, { entries, ...rest }) =>
      setStatusSettings(project, { ...rest, statuses: entries }),
    make: newListEntry,
  },
};

/**
 * Adds a label or a status, last unless given a place. A label takes the next colour.
 *
 * @param project - The project, changed in place.
 * @param list - `label` or `status`.
 * @param name - The new entry's name.
 * @param at - Its place in the list, from 0.
 * @throws {@link AlreadyDifferentError} When an entry has the name, at a different place. One at
 *   the place given, or with no place given, stays as it is.
 */
export function addListEntry(project: Project, list: EntryList, name: string, at?: number): void {
  const { read, put, make } = LISTS[list];
  const held = read(project);
  if (alreadyAsAsked(held.entries, name, list, at)) {
    return;
  }
  put(project, { ...held, entries: withEntry(held.entries, make(held.entries, name), at) });
}

/**
 * Renames a label or a status, moves it in its list, or makes it the one new items start with.
 * A change can rename the entry for none, and make it the default again.
 *
 * @param project - The project, changed in place.
 * @param list - `label` or `status`.
 * @param entryName - The entry's name now.
 * @param change - Its new name or place, and with `isDefault`, that new items start with it.
 * @throws {@link EditError} When there is no such entry, or another has the new name.
 */
export function changeListEntry(
  project: Project,
  list: EntryList,
  entryName: string,
  { isDefault, ...change }: EntryChange & { isDefault?: boolean | undefined },
): void {
  const { read, put } = LISTS[list];
  const { title, defaultId, entries } = read(project);
  const entry = renamed(entries, named(entries, entryName, list), change.name, list);
  put(project, {
    title,
    defaultId: isDefault ? entry.id : defaultId,
    entries: withEntry(entries, entry, change.at),
  });
}

/**
 * Removes a label or a status: the items that had it have none.
 *
 * @param project - The project, changed in place.
 * @param list - `label` or `status`.
 * @param entryName - The entry's name.
 * @throws {@link EditError} When there is no such entry.
 */
export function removeListEntry(project: Project, list: EntryList, entryName: string): void {
  const { read, put } = LISTS[list];
  const held = read(project);
  put(project, { ...held, entries: without(held.entries, named(held.entries, entryName, list)) });
}

/**
 * Changes what the project calls its labels or its statuses.
 *
 * @param project - The project, changed in place.
 * @param list - `label` or `status`.
 * @param title - What the project calls the list.
 */
export function setListTitle(project: Project, list: EntryList, title: string): void {
  const { read, put } = LISTS[list];
  put(project, { ...read(project), title });
}

/**
 * Changes a label's colour. The entry for no label has none.
 *
 * @param project - The project, changed in place.
 * @param labelName - The label's name.
 * @param color - Its new colour.
 * @throws {@link EditError} When there is no such label, or it is the entry for none.
 */
export function setLabelColor(project: Project, labelName: string, color: ScrivxColor): void {
  const { read, put } = LISTS.label;
  const held = read(project);
  const label = named(held.entries, labelName, 'label');
  if (label.id === NONE_ID) {
    throw new EditError(`"${labelName}" is for no label, and has no colour.`);
  }
  put(project, { ...held, entries: withEntry(held.entries, { ...label, color }, undefined) });
}
