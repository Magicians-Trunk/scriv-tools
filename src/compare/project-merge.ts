/**
 * A three-way merge of a project, on the model: base, ours and theirs, each as read. A document
 * only one side changed comes out as that side saved it, and only a document both changed merges
 * by its edits. Nothing here reads git. It can make a change on a project that has changed since,
 * and it can take a change back: to take back a commit, merge its parent over the project with the
 * commit itself as the base.
 */
import { z } from 'zod';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { formatIn, listFormats } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { mergeDocument } from './document-merge.ts';
import type { Choose } from './document-merge.ts';
import { readsSame } from './document-compare.ts';
import { DOCUMENT_PARTS } from '../document/document.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { mergeStyles, sharedNames, withStylesUsed } from './styles-merge.ts';
import type { StyleNameConflict } from './styles-merge.ts';
import { usedStyleIds } from '../edit/used-styles.ts';
import { newId } from '../project/files.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { writeScrivx } from '../project/scrivx.ts';
import { mergeScrivx, OPTIONAL_SETTINGS } from './scrivx-merge.ts';
import { dateStamp } from '../xml/dates.ts';
import { same } from '../rtf/rich-text.ts';
import type { ItemDocumentsChange, ProjectChanges } from '../project/save-types.ts';
import { heldSynopsis } from '../project/synopsis-bytes.ts';
import type { ScrivxConflict } from './scrivx-merge.ts';
import { mergeKeyed, pick } from './value-compare.ts';
import type { ValueConflict } from './value-compare.ts';

/** A place where two changes could not merge, each kind with what a person needs to choose. */
export type MergeConflict =
  | ScrivxConflict
  | StyleNameConflict
  | {
      /** Always `document`: both sides changed the same part of a document. */
      kind: 'document';
      /** The item's ID. */
      item: string;
      /** Which of its documents: its text or its notes. */
      part: DocumentPart;
      /** What both sides changed. */
      conflict: EditConflict;
    }
  /** The edits could move, and the document would not take them. */
  | {
      /** Always `refused`: theirs could move over ours, and the document would not take it. */
      kind: 'refused';
      /** The item's ID. */
      item: string;
      /** Which of its documents: its text or its notes. */
      part: DocumentPart;
      /** Why the document would not take it. */
      reason: string;
    }
  /** A synopsis that a merge can write in neither version, since one of them is not UTF-8. */
  | {
      /** Always `synopsis bytes`: theirs changed the synopsis, and ours stays as it is. */
      kind: 'synopsis bytes';
      /** The item's ID. */
      item: string;
      /** The synopsis file that holds bytes that are not UTF-8, by its path inside the project. */
      file: string;
      /** The version whose file that is. */
      side: 'ours' | 'theirs';
    };

/** A project merged: the merged project, what to save of it, and what stays in conflict. */
export interface MergedProject {
  /** What to pass `saveProject`, with `project` as the merged project. */
  project: Project;
  /** The documents, synopses and compile formats that differ from ours, for `saveProject`. */
  changes: ProjectChanges;
  /**
   * What could not merge: the binder's, then the styles', compile settings' and formats', then
   * each item's documents and synopsis, in the merged binder's order.
   */
  conflicts: MergeConflict[];
}

/** Whether two versions of a document read as written the same. */
const sameFile = (a: DocumentText, b: DocumentText) =>
  a.source === b.source && same(a.styleIds, b.styleIds) && same(a.comments, b.comments);

const keyedFormats = (list: FoundFormat[]) => list.map((format) => ({ id: format.name, format }));

const sameFormat = (a: { format: FoundFormat }, b: { format: FoundFormat }) =>
  same(a.format.model, b.format.model);

function mergeFormats(
  base: FoundFormat[],
  ours: FoundFormat[],
  theirs: FoundFormat[],
  conflicts: ValueConflict[],
) {
  const merged = mergeKeyed(
    keyedFormats(base),
    keyedFormats(ours),
    keyedFormats(theirs),
    ['formats'],
    conflicts,
    sameFormat,
  );
  return merged.map(({ format }) => format);
}

/**
 * What of a project two sides changed, on ours, a document at a time, and the items whose
 * documents both sides changed. `ids` are the merged binder's items, and `shared` the styles of every
 * side.
 */
async function mergeItems(
  { base, ours, theirs }: Sides,
  ids: ReadonlySet<string>,
  shared: Styles,
  choose: Choose | undefined,
  conflicts: MergeConflict[],
) {
  const documents = new Map<string, ItemDocumentsChange>();
  const both = new Set<string>();
  const held = (id: string) => documents.get(id) ?? {};
  for (const id of ids) {
    for (const part of DOCUMENT_PARTS) {
      const was = await base.documents.promises.text(id, part);
      const mine = await ours.documents.promises.text(id, part);
      const other = await theirs.documents.promises.text(id, part);
      if (sameFile(was, other) || sameFile(mine, other)) {
        continue;
      }
      // A document only theirs changed is theirs, as they saved it.
      if (sameFile(was, mine)) {
        documents.set(id, { ...held(id), [part]: other });
        continue;
      }
      if (readsSame(shared, was, other)) {
        continue;
      }
      const result = await mergeDocument(shared, was, mine, other, choose);
      both.add(id);
      for (const conflict of result.conflicts) {
        conflicts.push({ kind: 'document', item: id, part, conflict });
      }
      if (result.refused !== undefined) {
        conflicts.push({ kind: 'refused', item: id, part, reason: result.refused });
      }
      documents.set(id, { ...held(id), [part]: result.document });
    }
    const was = await heldSynopsis(base, id);
    const mine = await heldSynopsis(ours, id);
    const other = await heldSynopsis(theirs, id);
    if (same(was, other) || same(mine, other)) {
      continue;
    }
    const unread = other.notUtf8 ?? mine.notUtf8;
    if (unread) {
      const side = other.notUtf8 ? 'theirs' : 'ours';
      conflicts.push({ kind: 'synopsis bytes', item: id, file: unread.file, side });
      continue;
    }
    const values: ValueConflict[] = [];
    const synopsis = pick(was.text, mine.text, other.text, ['synopsis', id], values);
    conflicts.push(...values);
    if (synopsis !== mine.text) {
      documents.set(id, { ...held(id), synopsis });
    }
  }
  return { documents, both };
}

/** The IDs of the styles that the merged items use: each document as merged, or else as ours has it. */
async function stylesUsed(
  { documents: read }: ProjectVersion,
  ids: ReadonlySet<string>,
  merged: ReadonlyMap<string, ItemDocumentsChange>,
): Promise<Set<string>> {
  const used = new Set<string>();
  for (const id of ids) {
    for (const part of DOCUMENT_PARTS) {
      const document = merged.get(id)?.[part] ?? (await read.promises.text(id, part));
      usedStyleIds(document).forEach((style) => used.add(style));
    }
  }
  return used;
}

/** The schema of how a merge settles what both sides changed, and when. */
export const mergeOptionsSchema = z.object({
  /**
   * The side to take in each document's conflicts. By default none, which leaves each a
   * conflict.
   */
  choose: z.custom<Choose>().optional(),
  /**
   * The time of the merge, which it stamps on each item whose documents both sides changed, and
   * on a project file that is neither side's. The current time by default.
   */
  now: z.date().optional(),
});

/** How a merge settles what both sides changed, and when. See `mergeOptionsSchema`. */
export type MergeOptions = z.infer<typeof mergeOptionsSchema>;

interface Sides {
  base: ProjectVersion;
  ours: ProjectVersion;
  theirs: ProjectVersion;
}

/**
 * Merges two versions of a project made from `base`, into ours, whose project takes the merged
 * binder and settings. What conflicts stays as ours has it, unless `choose` says otherwise. It waits
 * for each file as it comes to it, and changes ours only once it has them all. So a read that fails
 * leaves ours as it was.
 *
 * @param base - The version both sides came from.
 * @param ours - Our version. The merge changes its project in place, and it is the merged project.
 * @param theirs - Their version.
 * @param options - The side to take in each document's conflicts, and the time of the merge.
 * @returns The merged project, the changes to save with it, and the conflicts left.
 * @throws {@link EditError} When a choice settled a document's conflict for theirs, and our other
 *   edits to it could not go in again on the base.
 *
 * @example
 * ```ts
 * const { project, changes, conflicts } = await mergeProjects(base, ours, theirs);
 * if (conflicts.length === 0) await saveProject(project, changes);
 * ```
 */
export async function mergeProjects(
  base: ProjectVersion,
  ours: ProjectVersion,
  theirs: ProjectVersion,
  { choose, now = new Date() }: MergeOptions = {},
): Promise<MergedProject> {
  const { project } = ours;
  const read = {
    base: await listFormats(base.project),
    ours: await listFormats(project),
    theirs: await listFormats(theirs.project),
  };
  const { merged, conflicts: scrivx } = mergeScrivx(base.project, project, theirs.project);
  const values: ValueConflict[] = [];
  const conflicts: MergeConflict[] = [...scrivx];
  const lists = {
    base: base.project.styles,
    ours: project.styles,
    theirs: theirs.project.styles,
  };
  const mergedStyles = mergeStyles(lists, project.files);
  values.push(...mergedStyles.conflicts);
  const compile = pick(
    base.project.compileSettings,
    project.compileSettings,
    theirs.project.compileSettings,
    ['compile'],
    values,
  );
  const written = { ours: writeScrivx(project), theirs: writeScrivx(theirs.project) };
  const was = read.ours;
  const formats = mergeFormats(read.base, was, read.theirs, values);
  conflicts.push(...values);
  const ids = new Set(flatten(merged.binder).map(({ id }) => id));
  // A page can use a style that a side removed, so the pages merge with every style.
  const { styles: keptStyles, removed } = mergedStyles;
  const shared: Styles = { styles: [...keptStyles, ...removed.values()], files: project.files };
  const sides = { base, ours, theirs };
  const { documents, both } = await mergeItems(sides, ids, shared, choose, conflicts);
  const used = removed.size > 0 ? await stylesUsed(ours, ids, documents) : new Set<string>();
  const sideLists = [lists.ours, lists.theirs, lists.base];
  const styles = withStylesUsed(mergedStyles, sideLists, used);
  conflicts.push(...sharedNames(styles, sideLists));
  // Our project changes from here on, with no read left that can fail.
  for (const key of OPTIONAL_SETTINGS.filter((each) => !(each in merged))) {
    delete project[key];
  }
  Object.assign(project, merged, { styles });
  if (compile) {
    project.compileSettings = compile;
  }
  const stamp = dateStamp(now);
  for (const item of flatten(project.binder)) {
    if (both.has(item.id)) {
      item.modified = stamp;
    }
  }
  // A project file that is neither side's is a new version of the project.
  const file = writeScrivx(project);
  if (file !== written.ours && file !== written.theirs) {
    project.modified = stamp;
    project.modId = newId();
  }
  const kept = new Set(formats.map(({ name }) => name));
  const changed = formats
    .filter((format) => !same(was.find(({ name }) => name === format.name)?.model, format.model))
    .map((format) => formatIn(project, format));
  return {
    project,
    changes: {
      documents,
      formats: changed,
      removedFormats: was.filter(({ name }) => !kept.has(name)),
      keepStamps: true,
      repairChecksums: true,
    },
    conflicts,
  };
}
