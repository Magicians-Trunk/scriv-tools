/**
 * Project Replace: what a replace across the project changes, and the change itself, in the items
 * it looks through. It covers their titles, text, notes, synopses, text custom fields and
 * snapshots. The words match as Scrivener's replace matches them: as one phrase, as whole words, or
 * as a regular expression. The replacement names the groups of one as `$1`, `$2`. The replace
 * changes the text, notes and snapshots by typed edits, the same edits as a person who types. So
 * what the replaced words were in, their styles, links and notes, stays. Research media hold no
 * text it changes.
 */
import { keepsText } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { bytesIfThere } from './file-reads.ts';
import { projectFont } from './project-fonts.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import type { ImageSource } from '../document/image-source.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { DocumentEdit, Editing } from '../edit/editable.ts';
import { markupText } from '../rtf/markup.ts';
import type { Project } from './project.ts';
import { lookingThrough } from './looking-through.ts';
import type { LookedThrough } from './looking-through.ts';
import { matchingSnapshots } from './matching-snapshots.ts';
import { searchedItems } from './project-search.ts';
import type { ItemDocumentsChange } from './save-types.ts';
import type { PlannedItem, Replaced } from './project-replace-plan.ts';
import { editedItem } from './replaced-documents.ts';
import type { MadeEdits } from './replaced-documents.ts';
import { IndexedTexts } from './indexed-text.ts';
import type { SearchSettings } from './scrivx.ts';
import { matcher } from './replace-matches.ts';
import type { Match } from './replace-matches.ts';

/**
 * What Project Replace can change of each item, by Project Search's names for them: titles, text,
 * notes, synopses, the text custom fields and the snapshots.
 */
export const REPLACE_FIELDS = [
  'Title',
  'Text',
  'Notes',
  'Synopsis',
  'CustomMetaData',
  'Snapshots',
] as const;

/** What Project Replace can change of an item. */
export type ReplaceField = (typeof REPLACE_FIELDS)[number];

/** Where a replace finds images, and what hears how far it got. */
export interface ReplaceOptions extends LookedThrough {
  /**
   * Where the project's image files are, for a project whose folder is not its real place, so that
   * a text names a linked image only where its file is not there. By default, beside the project.
   */
  imageSource?: ImageSource | undefined;
}

/** A replace across the project. */
export interface ProjectReplace {
  /**
   * What to find, and where: its words, how they match, letter case, accents, and the Draft and
   * Trash limits. `Any`, `All` and `Exact` all take the words as one phrase, as Scrivener's
   * Contains does. `WholeWord` takes it as whole words, and `RegEx` as a pattern.
   */
  settings: SearchSettings;
  /** What goes in place of each match. `''` takes the matches out. */
  with: string;
  /** What it changes of each item. */
  affect: readonly ReplaceField[];
  /**
   * The custom fields it changes, by ID, with `CustomMetaData` in `affect`: every one by default.
   * It changes only those that hold text, as Scrivener's does.
   */
  customIds?: readonly string[];
  /** Only these items, by ID, and none under them, as Scrivener's Selected Documents scope. */
  only?: readonly string[];
}

/** A text with its matches replaced, a line at a time, and how many there were. */
function replacedIn(text: string, find: (text: string) => Match[]): Replaced {
  let count = 0;
  const lines = text.split('\n').map((line) => {
    const matches = find(line);
    count += matches.length;
    return matches.reduceRight(
      (made, { from, to, text: put }) => `${made.slice(0, from)}${put}${made.slice(to)}`,
      line,
    );
  });
  return { text: lines.join('\n'), count };
}

/** The edits that replace each match in a document's paragraphs. */
function editsIn(document: DocumentText, find: (text: string) => Match[]): DocumentEdit[] {
  return document.paragraphs.flatMap(({ content }, paragraph) =>
    find(markupText(content)).map(({ from, to, text }): DocumentEdit => ({
      kind: 'replace',
      paragraph,
      start: from,
      end: to,
      text,
    })),
  );
}

/** Why a replace cannot start, if it cannot. */
function refusal({ settings, with: by, affect }: ProjectReplace): string | undefined {
  if (settings.search === '') {
    return 'Type what to replace first.';
  }
  if (settings.invert) {
    return 'A replace changes what matches, so it cannot run with Invert Results.';
  }
  if (/[\n\r\u2029]/u.test(by)) {
    return 'A paragraph break cannot go in what replaces the words.';
  }
  if (affect.length === 0) {
    return 'Choose what to replace in: titles, text, notes, synopses, custom fields or snapshots.';
  }
  return undefined;
}

/**
 * The text custom fields that a replace changes, by ID: those it names, or every one when it names
 * none. It changes no list, checkbox or date field.
 *
 * @param project - The project.
 * @param replace - What the replace changes, and in which custom fields.
 * @returns The fields' IDs. None when `affect` leaves custom fields out.
 */
export function replacedFields(
  project: Pick<Project, 'customFields'>,
  { affect, customIds }: Pick<ProjectReplace, 'affect' | 'customIds'>,
): Set<string> {
  if (!affect.includes('CustomMetaData')) {
    return new Set();
  }
  const text = project.customFields.filter(({ type }) => type === 'Text').map(({ id }) => id);
  return new Set(text.filter((id) => customIds?.includes(id) ?? true));
}

/** What a replace changes in an item's text custom fields. */
function customReplaced(item: BinderItem, fields: Set<string>, find: (text: string) => Match[]) {
  return Object.entries(item.metadata?.custom ?? {})
    .filter(([id]) => fields.has(id))
    .map(([id, value]) => ({ id, ...replacedIn(value, find) }))
    .filter(({ count }) => count > 0);
}

/**
 * The edits a replace makes in each of an item's snapshots that a search for its words finds, so
 * the list a search shows is what the replace changes. Each takes the text that the search parsed.
 */
async function snapshotEdits(
  project: Project,
  item: BinderItem,
  find: (text: string) => Match[],
  indexed: IndexedTexts,
) {
  const holds = (texts: { text: string }[]) =>
    texts.some(({ text }) => replacedIn(text, find).count > 0);
  const found = await matchingSnapshots(project, item, holds, indexed);
  return found.map(({ snapshot: { date }, document, held }) => ({
    date,
    edits: editsIn(document, find),
    document,
    held,
  }));
}

/**
 * What a replace changes, item by item, in binder order. It changes nothing yet. The replace
 * leaves a title as it is where it would leave the title blank, as no typed title is blank.
 *
 * @param project - The project.
 * @param documents - Its documents as promises, to read. It reads those that the replace changes
 *   alone, one item after another.
 * @param replace - The replace.
 * @param options - Where the images are, and what hears how far it got: of the items that the
 *   replace names, or of every one that its settings look through.
 * @returns Each item it changes, with what changes.
 * @throws {@link EditError} When the replace cannot run as it is, such as with nothing to find,
 *   with Invert Results, with a paragraph break to put in, or with a pattern that does not read.
 * @throws Error What stopped a read of a document or a snapshot.
 */
export async function planReplace(
  project: Project,
  documents: DocumentReads,
  replace: ProjectReplace,
  { onLooked, imageSource }: ReplaceOptions = {},
): Promise<PlannedItem[]> {
  const refused = refusal(replace);
  if (refused !== undefined) {
    throw new EditError(refused);
  }
  const find = matcher(replace);
  const affects = new Set(replace.affect);
  const fields = replacedFields(project, replace);
  const only = replace.only && new Set(replace.only);
  const items = searchedItems(project, replace.settings).filter(
    ({ item }) => only?.has(item.id) ?? true,
  );
  const plan: PlannedItem[] = [];
  const indexed = new IndexedTexts({ project, imageSource });
  for (const { item } of lookingThrough(items, onLooked)) {
    const planned: PlannedItem = { item, count: 0 };
    let titled = 0;
    if (affects.has('Title') && item.title !== undefined) {
      const title = replacedIn(item.title, find);
      titled = title.count;
      if (title.count > 0 && title.text.trim() !== '') {
        planned.title = title;
      }
    }
    if (affects.has('Text') && keepsText(item.type)) {
      planned.content = editsIn(await documents.text(item.id), find);
    }
    if (affects.has('Notes')) {
      planned.notes = editsIn(await documents.text(item.id, 'notes'), find);
    }
    if (affects.has('Synopsis')) {
      const synopsis = replacedIn(await documents.synopsis(item.id), find);
      if (synopsis.count > 0) {
        planned.synopsis = synopsis;
      }
    }
    const custom = customReplaced(item, fields, find);
    if (custom.length > 0) {
      planned.custom = custom;
    }
    if (affects.has('Snapshots')) {
      const snapshots = await snapshotEdits(project, item, find, indexed);
      if (snapshots.length > 0) {
        planned.snapshots = snapshots;
      }
    }
    planned.count =
      titled +
      (planned.content?.length ?? 0) +
      (planned.notes?.length ?? 0) +
      (planned.synopsis?.count ?? 0) +
      (planned.custom?.reduce((sum, { count }) => sum + count, 0) ?? 0) +
      (planned.snapshots?.reduce((sum, { edits }) => sum + edits.length, 0) ?? 0);
    if (planned.count > 0) {
      plan.push(planned);
    }
  }
  return plan;
}

/** What a replace changed. */
export interface ReplaceDone {
  /** Each item's documents to save, as `saveProject` takes them. */
  changes: Map<string, ItemDocumentsChange>;
  /** Each title it changed, and what it was, to put back should the save stop. */
  titles: {
    /** The item, with its new title. */
    item: BinderItem;
    /** The title it had. */
    was: string;
  }[];
  /** Each text custom field it changed, and what it held, to put back should the save stop. */
  custom: {
    /** The item, with its field's new text. */
    item: BinderItem;
    /** The field's ID. */
    id: string;
    /** The text it held. */
    was: string;
  }[];
  /** How many matches it replaced. */
  replaced: number;
  /**
   * How many it left as they were: a title it would leave blank, and a match a typed edit would
   * stop at, as one that runs into a footnote or comment, or ends partway through a link.
   */
  left: number;
  /** The items whose text it changed, by ID. */
  texts: string[];
}

/**
 * Makes what a replace planned: the titles and custom fields in the binder, and the text, notes,
 * synopses and snapshots as the documents to save. Each match in the text, notes and snapshots is a
 * typed edit, the same edit as a person who types over the words. So the replacement takes their
 * formatting, and what is around them stays. A snapshot's entry in Scrivener's index of the
 * snapshots takes its new text, so the Snapshots Manager's search finds the new words. It reads and
 * edits one document after another, and changes the project in one step once every read ends. So a
 * read that fails leaves the project as it was.
 *
 * @param project - The project, its titles changed in place.
 * @param documents - Its documents as promises, each read afresh for this change and changed in
 *   place.
 * @param plan - What `planReplace` gave.
 * @param options - Where the images are, and what hears how far it got, of the items of the plan.
 * @returns What it changed, to save.
 * @throws Error What stopped a read of a document. It changes nothing in the project then.
 */
export async function makeReplace(
  project: Editing,
  documents: Pick<DocumentReads, 'text'>,
  plan: readonly PlannedItem[],
  { onLooked, imageSource }: ReplaceOptions = {},
): Promise<ReplaceDone> {
  const edits: MadeEdits[] = [];
  const texts = new IndexedTexts({ project, imageSource });
  const settings = await bytesIfThere(project.files.promises, preferencesPath(project.dir));
  const fontOf = projectFont(project.dir, settings);
  for (const planned of lookingThrough(plan, onLooked)) {
    edits.push(await editedItem(project, documents, planned, texts, fontOf));
  }
  const done: ReplaceDone = {
    changes: new Map(),
    titles: [],
    custom: [],
    replaced: 0,
    left: 0,
    texts: [],
  };
  for (const [at, { item, count, title, synopsis, custom }] of plan.entries()) {
    const { change } = edits[at]!;
    let made = edits[at]!.made + (title?.count ?? 0) + (synopsis?.count ?? 0);
    for (const { id, text, count: matched } of custom ?? []) {
      const values = item.metadata!.custom;
      done.custom.push({ item, id, was: values[id]! });
      values[id] = text;
      made += matched;
    }
    if (change.content) {
      done.texts.push(item.id);
    }
    if (title) {
      done.titles.push({ item, was: item.title! });
      item.title = title.text;
    }
    if (synopsis) {
      change.synopsis = synopsis.text;
    }
    done.replaced += made;
    done.left += count - made;
    if (Object.keys(change).length > 0) {
      done.changes.set(item.id, change);
    }
  }
  return done;
}
