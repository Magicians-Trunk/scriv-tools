/** What a section copy adds to the target's lists: labels, statuses, keywords and list choices. */
import { flatten } from './project.ts';
import type { Project } from './project.ts';

/** The entries a copy added to the target's lists, each by its name. */
export interface ListsAdded {
  /** Its labels. */
  labels: string[];
  /** Its statuses. */
  statuses: string[];
  /** Its keywords. */
  keywords: string[];
  /** Its list fields' choices, each with the field's title. */
  choices: {
    /** The title of the list field. */
    field: string;
    /** The choice. */
    choice: string;
  }[];
}

/** The names a project's lists hold, to tell what a copy adds to them. */
export function listNames(project: Project): ListsAdded {
  return {
    labels: project.labelSettings.labels.map(({ name }) => name),
    statuses: project.statusSettings.statuses.map(({ name }) => name),
    keywords: flatten(project.keywords ?? []).map(({ title }) => title),
    choices: project.customFields.flatMap(({ title, listOptions }) =>
      (listOptions?.options ?? []).map(({ name }) => ({ field: title, choice: name })),
    ),
  };
}

/** The entries after those that were there before. */
const newer = (before: string[], after: string[]) => after.slice(before.length);

/** What `now` holds that `was` does not. */
export function listsAdded(was: ListsAdded, now: ListsAdded): ListsAdded {
  return {
    labels: newer(was.labels, now.labels),
    statuses: newer(was.statuses, now.statuses),
    keywords: newer(was.keywords, now.keywords),
    choices: now.choices.filter(
      (entry) =>
        !was.choices.some(({ field, choice }) => field === entry.field && choice === entry.choice),
    ),
  };
}
