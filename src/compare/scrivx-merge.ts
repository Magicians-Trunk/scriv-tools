/**
 * A three-way merge of the `.scrivx` file on its model. Every save stamps the file, so a text merge
 * conflicts on line 2 whatever else changed. Here stamps take the later side and never conflict.
 * The binder merges item by item (see `mergeBinder`). Scrivener's own collections merge by kind,
 * since a project has one of each, and the others by ID.
 */
import { mergeBinder } from './binder-merge.ts';
import type { BinderConflict } from './binder-merge.ts';
import { ownCollection } from './project-compare.ts';
import { withOurIds } from './one-of-each.ts';
import { stampTime } from '../xml/dates.ts';
import { same } from '../rtf/rich-text.ts';
import {
  SCRIVENER_COLLECTIONS,
  scrivxFile,
  takesScrivenerColour,
  writeScrivx,
} from '../project/scrivx.ts';
import type { Collection, Scrivx } from '../project/scrivx.ts';
import { chosenSession, withRecordsOf } from '../project/project-targets.ts';
import type { ProjectTargets, SessionTarget } from '../project/project-targets.ts';
import { mergeFields, mergeKeyed, pick } from './value-compare.ts';
import type { ValueConflict } from './value-compare.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml, wellFormed, XmlFormatError } from '../xml/xml.ts';

/** A place where the project files of two sides could not merge: a value, or the binder. */
export type ScrivxConflict = ValueConflict | BinderConflict;

/** A project file merged, and what stays in conflict. */
export interface MergedScrivx {
  /** The merged project file, its stamps, creator and device from the side saved later, ours if at once. */
  merged: Scrivx;
  /** What could not merge: the binder's conflicts first, then the values'. */
  conflicts: ScrivxConflict[];
}

/**
 * Merges three versions of a project file. What conflicts stays as ours has it.
 *
 * @param base - The version both sides came from.
 * @param ours - Our version.
 * @param theirs - Their version.
 * @returns The merged project file and the conflicts left.
 */
export function mergeScrivx(base: Scrivx, ours: Scrivx, theirs: Scrivx): MergedScrivx {
  const values: ValueConflict[] = [];
  const conflicts: BinderConflict[] = [];
  const keyed = <T extends { id: string }>(
    a: readonly T[] = [],
    b: readonly T[] = [],
    c: readonly T[] = [],
    ...path: string[]
  ) => mergeKeyed(a, b, c, path, values);
  const field = <K extends keyof Scrivx>(key: K) =>
    pick(base[key], ours[key], theirs[key], [key], values);
  const newest = stampTime(theirs.modified) > stampTime(ours.modified) ? theirs : ours;
  const merged: Scrivx = {
    ...withoutOptional(ours),
    modified: newest.modified,
    modId: newest.modId,
    creator: newest.creator,
    device: newest.device,
    binder: mergeBinder(base.binder, ours.binder, theirs.binder, conflicts, values),
    collections: mergeCollections(base.collections, ours.collections, theirs.collections, values),
    sectionTypes: {
      definitions: keyed(
        base.sectionTypes.definitions,
        ours.sectionTypes.definitions,
        theirs.sectionTypes.definitions,
        'sectionTypes',
      ),
      levels: pick(
        base.sectionTypes.levels,
        ours.sectionTypes.levels,
        theirs.sectionTypes.levels,
        ['sectionTypes', 'levels'],
        values,
      ),
    },
    labelSettings: {
      ...mergeFields(
        base.labelSettings,
        ours.labelSettings,
        theirs.labelSettings,
        ['title', 'defaultId'],
        ['labelSettings'],
        values,
      ),
      labels: keyed(
        base.labelSettings.labels,
        ours.labelSettings.labels,
        theirs.labelSettings.labels,
        'labelSettings',
      ),
    },
    statusSettings: {
      ...mergeFields(
        base.statusSettings,
        ours.statusSettings,
        theirs.statusSettings,
        ['title', 'defaultId'],
        ['statusSettings'],
        values,
      ),
      statuses: keyed(
        base.statusSettings.statuses,
        ours.statusSettings.statuses,
        theirs.statusSettings.statuses,
        'statusSettings',
      ),
    },
    customFields: keyed(base.customFields, ours.customFields, theirs.customFields, 'customFields'),
    targets: mergeTargets(base.targets, ours.targets, theirs.targets, values),
    printSettings: field('printSettings'),
    ...Object.fromEntries(
      OPTIONAL_SETTINGS.flatMap((key) => {
        const value = field(key);
        return value === undefined ? [] : [[key, value]];
      }),
    ),
  };
  const keywords = keyed(base.keywords, ours.keywords, theirs.keywords, 'keywords');
  if (ours.keywords || theirs.keywords) {
    merged.keywords = keywords;
  }
  return { merged, conflicts: [...conflicts, ...values] };
}

/** Whether a person chose the same of two targets for a session. */
const sameSession = (a: SessionTarget, b: SessionTarget) =>
  same(chosenSession(a), chosenSession(b));

/**
 * The writing targets merged: whether Scrivener notifies, the draft's target and the session's, each
 * on its own. What Scrivener records of the sessions stays as ours has it.
 */
function mergeTargets(
  base: ProjectTargets,
  ours: ProjectTargets,
  theirs: ProjectTargets,
  values: ValueConflict[],
): ProjectTargets {
  const [was, mine, other] = [base.session, ours.session, theirs.session];
  const merged = mergeFields(base, ours, theirs, ['notify', 'draft'], ['targets'], values);
  const session = pick(was, mine, other, ['targets', 'session'], values, sameSession);
  return withRecordsOf(ours, { ...merged, session });
}

/** Whether two collections are the same, whatever colour Scrivener gives them. */
const sameCollection = (a: Collection, b: Collection) => same(ownCollection(a), ownCollection(b));

/**
 * The collections merged one by one, each that Scrivener colours in the colour ours has: Scrivener
 * writes it from its own settings, so no other side's colour is a change to the project.
 */
function mergeCollections(
  base: Collection[],
  ours: Collection[],
  theirs: Collection[],
  values: ValueConflict[],
): Collection[] {
  const merged = mergeKeyed(
    withOurIds(base, ours, SCRIVENER_COLLECTIONS),
    ours,
    withOurIds(theirs, ours, SCRIVENER_COLLECTIONS),
    ['collections'],
    values,
    sameCollection,
  );
  const colours = new Map(ours.map(({ id, color }) => [id, color]));
  return merged.map((collection) => {
    const color = colours.get(collection.id);
    return takesScrivenerColour(collection) && color ? { ...collection, color } : collection;
  });
}

/**
 * The settings a project may not have. A merge leaves out each one that a side removed and the
 * other left as it was.
 */
export const OPTIONAL_SETTINGS = [
  'projectBookmarks',
  'templateFolderId',
  'bookmarksFolderId',
  'autoComplete',
  'externalSyncMap',
] as const satisfies readonly (keyof Scrivx)[];

/** A project file without the settings it may not have, which the merge decides one by one. */
function withoutOptional(scrivx: Scrivx): Scrivx {
  const kept = { ...scrivx };
  for (const key of OPTIONAL_SETTINGS) {
    delete kept[key];
  }
  return kept;
}

/**
 * Reads a `.scrivx` file's text. It stops on one that is not whole, such as one cut off part-way or
 * one with conflict marks: read as far as it goes, it would pass for a smaller project.
 */
export function readScrivx(text: string): Scrivx {
  const { name } = scrivxFile;
  if (!wellFormed(text, name)) {
    throw new XmlFormatError('This file holds no project, or a project that is not whole.');
  }
  return scrivxFile.read(parseXml(text, name)!, newUnread());
}

/**
 * Merges three `.scrivx` files' text, as a merge driver gets them, into the file to write.
 *
 * @param base - The text of the version both sides came from.
 * @param ours - The text of our version.
 * @param theirs - The text of their version.
 * @returns The merged file's text, and the conflicts left.
 * @throws Error When one of the texts holds no `<ScrivenerProject>` element.
 */
export function mergeScrivxText(base: string, ours: string, theirs: string) {
  const { merged, conflicts } = mergeScrivx(readScrivx(base), readScrivx(ours), readScrivx(theirs));
  return {
    /** The merged `.scrivx` file's text. */
    text: writeScrivx(merged),
    /** What could not merge, as `mergeScrivx` gives it. */
    conflicts,
  };
}
