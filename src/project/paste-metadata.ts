/**
 * The metadata of items taken in from another project, as this project's lists and fields hold it
 * (see: `pasteItems`): matched by name, with what this project has no place for named.
 */
import type { ItemMetadata } from '../binder/binder-item.ts';
import type { CopiedNames } from './copy-items.ts';
import { inAnyCase } from './in-any-case.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { newLabel, newListEntry } from './project-lists.ts';

/**
 * What names an entry of a list of this project for one of the other's. It adds the entry when it
 * is not there.
 */
export function matcher<Entry extends { id: string; name: string }>(
  theirs: Entry[],
  ours: Entry[],
  make: (ours: Entry[], from: Entry) => Entry,
) {
  return (id: string | undefined) => {
    const from = theirs.find((entry) => entry.id === id);
    if (!from) {
      return undefined;
    }
    const found = ours.find(({ name }) => name === from.name);
    if (found) {
      return found.id;
    }
    const made = make(ours, from);
    ours.push(made);
    return made.id;
  };
}

/** This project's ID for each of the other's, by the name both give it: none where only one does. */
function byName(theirs: { id: string; name: string }[], ours: { id: string; name: string }[]) {
  const named = new Map(ours.map(({ id, name }) => [name, id]));
  return new Map(
    theirs.flatMap(({ id, name }): [string, string][] => {
      const found = named.get(name);
      return found === undefined ? [] : [[id, found]];
    }),
  );
}

/** How each of the other project's IDs in an item's metadata reads in this project's lists. */
export function listMatchers(project: Project, names: CopiedNames) {
  project.keywords ??= [];
  const keywords = project.keywords;
  const label = matcher(names.labels, project.labelSettings.labels, (ours, { name, color }) => ({
    ...newLabel(ours, name),
    ...(color ? { color } : {}),
  }));
  const status = matcher(names.statuses, project.statusSettings.statuses, (ours, { name }) =>
    newListEntry(ours, name),
  );
  const keyword = matcher(
    names.keywords.map(({ id, title, color }) => ({ id, name: title, color })),
    flatten(keywords).map(({ id, title, color }) => ({ id, name: title, color })),
    (ours, { name, color }) => {
      const made = { id: newListEntry(ours, name).id, title: name, color, children: [] };
      keywords.push(made);
      return { id: made.id, name, color };
    },
  );
  const types = byName(names.sectionTypes, project.sectionTypes.definitions);
  const sectionType = (id: string) => types.get(id);
  return { label, status, keyword, sectionType };
}

/** The names of what this project has no place for, which the paste drops, each once. */
export interface Dropped {
  fields: Set<string>;
  sectionTypes: Set<string>;
}

/**
 * An item's custom metadata as this project's fields hold it: by the fields of the same titles, in
 * any case. It adds the title of each field with a value that has none here to those dropped.
 */
function customValues(
  project: Project,
  names: CopiedNames,
  custom: Record<string, string>,
  dropped: Dropped,
) {
  const values: Record<string, string> = {};
  for (const [id, value] of Object.entries(custom)) {
    const from = names.fields.find((field) => field.id === id);
    if (!from) {
      continue;
    }
    const to = project.customFields.find((field) => inAnyCase(field.title, from.title));
    if (!to || to.type !== from.type) {
      if (value !== '') {
        dropped.fields.add(from.title);
      }
      continue;
    }
    if (to.type !== 'List') {
      values[to.id] = value;
    } else {
      const options = (to.listOptions ??= { none: '', options: [] }).options;
      const choose = matcher(from.listOptions?.options ?? [], options, (ours, { name }) =>
        newListEntry(ours, name),
      );
      const chosen = choose(value);
      if (chosen !== undefined) {
        values[to.id] = chosen;
      }
    }
  }
  return values;
}

/** The item's metadata, its IDs those of this project's lists. It adds what has no place to `dropped`. */
export function metadataIn(
  project: Project,
  names: CopiedNames,
  lists: ReturnType<typeof listMatchers>,
  { labelId, statusId, sectionType, custom, ...rest }: ItemMetadata,
  dropped: Dropped,
): ItemMetadata {
  const label = lists.label(labelId);
  const status = lists.status(statusId);
  const type = sectionType?.id ? lists.sectionType(sectionType.id) : undefined;
  const typeFrom = names.sectionTypes.find(({ id }) => id === sectionType?.id);
  if (type === undefined && typeFrom !== undefined) {
    dropped.sectionTypes.add(typeFrom.name);
  }
  return {
    ...rest,
    ...(label === undefined ? {} : { labelId: label }),
    ...(status === undefined ? {} : { statusId: status }),
    ...(type === undefined ? {} : { sectionType: { id: type } }),
    custom: customValues(project, names, custom, dropped),
  };
}
