/**
 * Items copied out of another project, taken into this one as Scrivener takes items dragged in from
 * another project's binder. Each gets a new ID. Its label, status, keywords and the choices of its
 * list fields match by name, and this project adds those it lacks to its lists. A custom field's
 * value goes over only to a field of the same name, and a section type only to one of the same
 * name. Its text, notes and snapshots keep their formatting and their styles. A style matches by
 * name, and this project adds one it lacks with the other's definition, as it does a label.
 * Scrivener leaves that text in no style. Links and bookmarks between the items copied point at the
 * copies. The paste drops bookmarks to items left behind. Links to items left behind stay as they
 * are, as Scrivener leaves them, or go, with their words kept, as asked. Its folder's default
 * section type and template for its subdocuments stay behind.
 */
import * as path from 'pathe';
import { placeItems } from '../binder/binder-place.ts';
import type { BinderPlace } from '../binder/binder-place.ts';
import type { BinderItem, ItemMetadata } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import { DOCUMENT_PARTS, projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { copiedFileOf } from './copy-items.ts';
import type { CopiedItems } from './copy-items.ts';
import { COPIED_DIR, copiedFiles, snapshotRewrites } from './copied-snapshots.ts';
import { isThere } from './file-reads.ts';
import { newId } from './files.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import type { ProjectStyle } from './project-styles.ts';
import type { ItemDocumentsChange } from './save-types.ts';
import { mappedDocument, relinked } from './relink.ts';
import type { Rename } from './relink.ts';
import { listMatchers, matcher, metadataIn } from './paste-metadata.ts';
import type { Dropped } from './paste-metadata.ts';
import { leftBehind, withoutLinksOut } from './links-left-behind.ts';
import type { LinksOut } from './links-left-behind.ts';

/** Items taken in: the copies, what to save of their documents, and what still points back. */
export interface PastedItems {
  /** The IDs of the copies at the top, in order. */
  ids: string[];
  /** Each copy's text, notes and synopsis, for `saveProject`, which indexes them. */
  documents: Map<string, ItemDocumentsChange>;
  /**
   * How many links in their text and notes pointed at items in the other project: left as they
   * are, or taken out with their words kept.
   */
  linksOut: number;
  /** How many of their bookmarks pointed at items in the other project, which the paste dropped. */
  bookmarksDropped: number;
  /**
   * The names of the custom fields that the copies had a value in, and that this project has none
   * of, by name and type: the paste dropped the values.
   */
  fieldsDropped: string[];
  /** The names of the copies' section types that this project has none of: the paste dropped them. */
  sectionTypesDropped: string[];
  /** The names of the styles this project lacked, added to it for the copies, in that order. */
  stylesAdded: string[];
  /** Each copied item's ID in the other project, with its copy's ID here. */
  copyIds: Map<string, string>;
  /** The path of each of the copies' files written. */
  written: string[];
}

/** How a paste goes past Scrivener's drag: the IDs the copies take, and the styles they name. */
export interface PasteOptions {
  /**
   * `new` gives every copy a new ID, as Scrivener does. `kept` keeps each ID this project does
   * not use, and gives a new one only where it does.
   */
  ids?: 'new' | 'kept';
  /**
   * This project's style for each of the other's, by ID, in place of a match by name that adds
   * those it lacks.
   */
  styleOf?: (id: string) => string;
}

/**
 * A copy of their style for this project, with a new ID if its own is taken, and its shortcut if
 * that is free.
 */
function pastedEntry(ours: ProjectStyle[], from: ProjectStyle) {
  const { shortcut, ...made } = structuredClone(from);
  const taken = ours.some(({ id }) => id === from.id);
  const free = shortcut !== undefined && !ours.some((other) => other.shortcut === shortcut);
  return { ...made, id: taken ? newId() : from.id, ...(free ? { shortcut } : {}) };
}

/**
 * This project's style for each of the other's, matched by name. The function adds one it lacks
 * with the other's definition: under the other's ID, unless one of its styles has that ID, and
 * without a keyboard shortcut one of its styles has. It matches the style that its next paragraph
 * takes the same way. An ID the other's stylesheet does not have stays as it is.
 */
function styleMatcher(project: Project, theirs: ProjectStyle[]) {
  const style = matcher(theirs, project.styles, pastedEntry);
  const styleOf = (id: string): string => {
    const had = project.styles.length;
    const found = style(id);
    const added = project.styles[had];
    if (added?.next !== undefined) {
      added.next = styleOf(added.next);
    }
    return found ?? id;
  };
  return styleOf;
}

/** Changes a copy, in place, to name the copies by their new IDs, and this project's lists. */
function renameCopy(
  item: BinderItem,
  rename: Rename,
  copied: Set<string>,
  change: (metadata: ItemMetadata) => ItemMetadata,
  keyword: (id: string) => string | undefined,
) {
  const within = (id: string) => copied.has(id);
  const bookmarks = item.bookmarks.filter(
    ({ binderId }) => binderId === undefined || within(binderId),
  );
  const dropped = item.bookmarks.length - bookmarks.length;
  item.id = rename(item.id);
  item.bookmarks = bookmarks.map((mark) =>
    mark.binderId === undefined ? mark : { ...mark, binderId: rename(mark.binderId) },
  );
  delete item.defaultChildTemplateId;
  if (item.metadata) {
    setItemMetadata(item, change(item.metadata));
  }
  item.keywords = item.keywords.flatMap((id) => keyword(id) ?? []);
  const shown = item.corkboardAndOutliner;
  const kept = (ids: string[] | undefined) => ids?.filter(within).map(rename);
  if (shown?.selectedSubdocumentIds) {
    shown.selectedSubdocumentIds = kept(shown.selectedSubdocumentIds);
  }
  if (shown?.expandedIds) {
    shown.expandedIds = kept(shown.expandedIds);
  }
  const cards = shown?.corkboard?.freeformDocuments;
  if (cards) {
    shown.corkboard!.freeformDocuments = cards
      .filter(({ binderId }) => within(binderId))
      .map((card) => ({ ...card, binderId: rename(card.binderId) }));
  }
  return dropped;
}

/** How to take in a copy's text or notes: its links, and the project's styles. */
interface TakenIn {
  /** What becomes of links to items left behind. */
  links: LinksOut;
  /** The IDs of the items copied, as the other project has them. */
  copied: Set<string>;
  /** What each of them becomes. */
  rename: Rename;
  /** Counts a link to an item left behind, kept or taken out. */
  out: () => void;
  /** This project's style for each of the other's. */
  styleOf: (id: string) => string;
}

/**
 * A copy's text or notes, with links to the copies, its links to items left behind kept or taken
 * out, and the names of this project's styles.
 */
function documentIn(
  document: DocumentText,
  { links, copied, rename, out, styleOf }: TakenIn,
): DocumentText {
  const kept = links === 'remove' ? withoutLinksOut(document, copied, out) : document;
  const relink = (node: MarkupNode) => {
    const link = relinked(node, rename);
    if (!link && leftBehind(node, copied)) {
      out();
    }
    return link;
  };
  return {
    ...(mappedDocument(kept, relink) ?? kept),
    styleIds: document.styleIds.map(styleOf),
  };
}

/** The parts of a project's model, beside its binder, that a paste adds to. */
type Lists = Pick<
  Project,
  'labelSettings' | 'statusSettings' | 'keywords' | 'customFields' | 'styles'
>;

/** A copy of the project's lists as they are now. */
const listsNow = ({
  labelSettings,
  statusSettings,
  keywords,
  customFields,
  styles,
}: Project): Lists =>
  structuredClone({ labelSettings, statusSettings, keywords, customFields, styles });

/** Takes a paste back out of the project's model: its items, and what it added to the lists. */
function takeBack(project: Project, items: BinderItem[], { parent }: BinderPlace, lists: Lists) {
  const siblings = parent?.children ?? project.binder;
  siblings.splice(siblings.indexOf(items[0]!), items.length);
  Object.assign(project, lists);
}

/** What a copied item's files hold: its text, notes and synopsis, each where it has the file. */
type CopiedDocuments = Partial<Record<DocumentPart, DocumentText>> & {
  synopsis?: string;
};

/** Each copied item's documents, by its ID in the other project, read one after another. */
async function copiedDocuments(
  copied: CopiedItems,
  ids: ReadonlySet<string>,
): Promise<Map<string, CopiedDocuments>> {
  const files = copiedFiles(copied);
  const reading = projectDocuments(COPIED_DIR, files).promises;
  const has = (id: string, file: string) =>
    isThere(files.promises, path.join(COPIED_DIR, `Files/Data/${id}/${file}`));
  const read = new Map<string, CopiedDocuments>();
  for (const id of ids) {
    const held: CopiedDocuments = {};
    for (const part of DOCUMENT_PARTS) {
      if (await has(id, `${part}.rtf`)) {
        held[part] = await reading.text(id, part);
      }
    }
    if (await has(id, 'synopsis.txt')) {
      held.synopsis = await reading.synopsis(id);
    }
    read.set(id, held);
  }
  return read;
}

/**
 * Takes items copied out of another project into this one, at a place, as Scrivener does with items
 * dragged in from another project. Each copy gets a new ID, and its files go in its own folder and
 * snapshots. Its metadata matches this project's lists by name, and the lists gain the entries
 * they lack. Its text, notes and snapshots name this project's styles, matched by name, and the
 * project gains the styles it lacks. Its links and bookmarks between the copies point at them,
 * and its links to items left behind stay or go as `links` says. What it changes in the binder
 * and the lists is in the project's model, and it writes its files to the project's files. It
 * reads every copied document first, then changes the model and the files in one step, with no wait
 * in it. It gives back its documents for the save that follows.
 *
 * @param project - The project the copies go in, changed in place.
 * @param copied - The items, from `copyItems` on the other project.
 * @param where - Where the copies go.
 * @param links - What becomes of links to items left in the other project: kept, as Scrivener
 *   keeps them, unless the call asks to remove them.
 * @param options - The IDs the copies take, and the styles they name, where they go past
 *   Scrivener's drag.
 * @returns The copies, their documents, and what still points at the other project.
 * @throws {@link EditError} When a copied file is not one of the copied items' own, or the place is
 *   not there. It changes nothing then.
 * @throws {@link UnsupportedError} When a copied snapshot index, or Scrivener's search index of the
 *   snapshots, holds what the library does not know, which a write of it for the copy would drop.
 *   It changes nothing then.
 * @throws Error When a copied document does not read, or the project's files do not take one of the
 *   copies' files. It changes nothing then.
 */
export async function pasteItems(
  project: Project,
  copied: CopiedItems,
  where: BinderPlace,
  links: LinksOut = 'keep',
  { ids = 'new', styleOf: givenStyles }: PasteOptions = {},
): Promise<PastedItems> {
  const { names } = copied;
  const items = structuredClone(copied.items);
  const copiedIds = new Set(flatten(items).map(({ id }) => id));
  const placed = copied.files.map(([held, bytes]) => ({ held, file: copiedFileOf(held), bytes }));
  if (placed.some(({ file }) => !copiedIds.has(file?.id ?? ''))) {
    throw new EditError('The items copied hold a file that is not one of their own.');
  }
  const rewrites = await snapshotRewrites(copied);
  const read = await copiedDocuments(copied, copiedIds);
  const used = new Set(flatten(project.binder).map(({ id }) => id));
  const fresh = new Map(
    [...copiedIds].map((id) => [id, ids === 'kept' && !used.has(id) ? id : newId()]),
  );
  const rename: Rename = (id) => fresh.get(id) ?? id;
  const before = listsNow(project);
  placeItems(project, items, where);
  const lists = listMatchers(project, names);
  const dropped: Dropped = { fields: new Set(), sectionTypes: new Set() };
  const change = (metadata: ItemMetadata) => metadataIn(project, names, lists, metadata, dropped);
  let bookmarksDropped = 0;
  for (const item of flatten(items)) {
    bookmarksDropped += renameCopy(item, rename, copiedIds, change, lists.keyword);
  }
  const styled = project.styles.length;
  const styleOf = givenStyles ?? styleMatcher(project, names.styles);
  const written = placed.map(({ held, file, bytes }): [string, Uint8Array] => {
    const id = rename(file!.id);
    const into = path.join(project.dir, file!.under(id));
    return [into, rewrites.get(held)?.(bytes, id, styleOf) ?? bytes];
  });
  let linksOut = 0;
  const taking: TakenIn = {
    links,
    copied: copiedIds,
    rename,
    out: () => (linksOut += 1),
    styleOf,
  };
  const documents = new Map<string, ItemDocumentsChange>();
  for (const [was, id] of fresh) {
    const { content, notes, synopsis } = read.get(was)!;
    documents.set(id, {
      ...(content ? { content: documentIn(content, taking) } : {}),
      ...(notes ? { notes: documentIn(notes, taking) } : {}),
      ...(synopsis === undefined ? {} : { synopsis }),
      placed: true,
    });
  }
  const stylesAdded = project.styles.slice(styled).map(({ name }) => name);
  try {
    await project.files.writeAll(written);
  } catch (failed) {
    takeBack(project, items, where, before);
    throw failed;
  }
  return {
    ids: items.map(({ id }) => id),
    documents,
    linksOut,
    bookmarksDropped,
    fieldsDropped: [...dropped.fields],
    sectionTypesDropped: [...dropped.sectionTypes],
    stylesAdded,
    copyIds: fresh,
    written: written.map(([file]) => file),
  };
}
