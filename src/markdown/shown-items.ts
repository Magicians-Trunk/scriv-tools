/** What the binder shows of each item, before an ingest and after it. */
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';

/** What the binder holds of an item that an ingest can change. */
export interface ShownItem {
  title: string;
  sectionType: string | undefined;
}

/** Each item of the binder, by its ID, as the binder shows it. */
export const shownItems = ({ binder }: Project): Map<string, ShownItem> =>
  new Map(
    flatten(binder).map(({ id, title = '', metadata }) => [
      id,
      { title, sectionType: metadata?.sectionType?.id },
    ]),
  );

/** A title of the project that an ingest changes to the one that the file gives. */
export interface ChangedTitle {
  /** The item's binder ID. */
  item: string;
  /** The title before, `''` for none. */
  was: string;
  /** The title after, `''` for none. */
  now: string;
}

/** The titles that an ingest changed to the ones that the files give. */
export const changedTitles = (
  before: ReadonlyMap<string, ShownItem>,
  after: ReadonlyMap<string, ShownItem>,
): ChangedTitle[] =>
  [...before].flatMap(([item, { title: was }]) => {
    const now = after.get(item)!.title;
    return was === now ? [] : [{ item, was, now }];
  });

/** How many of the items that were there have another title, section type or document. */
export const changedCount = (
  before: ReadonlyMap<string, ShownItem>,
  after: ReadonlyMap<string, ShownItem>,
  documents: ReadonlyMap<string, ItemDocumentsChange>,
): number =>
  [...before].filter(
    ([id, { title, sectionType }]) =>
      documents.has(id) ||
      after.get(id)!.title !== title ||
      after.get(id)!.sectionType !== sectionType,
  ).length;
