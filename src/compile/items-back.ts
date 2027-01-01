/**
 * What the changes to a compiled file give each item: its title, its text, its synopsis and its
 * notes, merged with the project now, or the two fixes of a tie.
 */
import { mergeDocument } from '../compare/document-merge.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { plainLinks } from '../markdown/numbered-links.ts';
import { binderIndex } from '../project/held-index.ts';
import { ofItem, ownerOf } from './compiled-changes.ts';
import type { ChangeSet, ItemBack, RenameTie, TitleBack } from './change-set.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { isTitle } from './item-back.ts';
import { textOf, titleOf } from './title-text-back.ts';
import type { Fresh } from './title-text-back.ts';
import { fieldsBack } from './item-fields.ts';
import { anchored, replacement } from './replaced-item.ts';
import type { Replacing } from './replaced-item.ts';
import type { NewDocument } from './new-documents.ts';
import type { NoMapBack } from './no-map-back.ts';
import { itemKey } from './other-halves.ts';
import type { Committed, ReadFile } from './recompile.ts';

/** What one item's changes in a file come to, as the change set holds them. */
interface ItemChanges {
  /** The item's edit, when a part of it maps back. */
  back?: ItemBack;
  /** The fixes of a heading changed in place with its text, whose changes the tie takes. */
  tie?: Omit<RenameTie, 'replace'> & { replace: Replacing };
  /** Why each change that cannot map back cannot. */
  noMapBack: Map<CompiledChange, NoMapBack[]>;
}

/**
 * What one item's changes come to. Its title and its text each map back on their own, so a change
 * to one that cannot map back leaves the other's. A heading changed in place with the item's text
 * changed too, not by a split, renames the item or replaces it. Where the item moved to the Trash
 * and a new document in its place compile to the file too, the changes are a tie with both fixes.
 * Where the text cannot map back, neither fix can be offered. A title that may hold the other half
 * of a move keeps the text out too, since the two may be one change.
 */
async function itemBack(
  committed: Committed,
  project: ScrivenerModel,
  file: ReadFile,
  { now, markdown }: { now: string; markdown: string },
  id: string,
  changes: CompiledChange[],
  fresh: Fresh,
): Promise<ItemChanges> {
  const noMapBack = new Map<CompiledChange, NoMapBack[]>();
  const item = binderIndex(committed.model.project.binder).byId.get(id)!;
  const ours = binderIndex(project.project.binder).byId.get(id);
  if (ours === undefined) {
    return {
      noMapBack: new Map(changes.map((change) => [change, [{ reason: 'not-in-project' }]])),
    };
  }
  const titled = changes.find(isTitle);
  const texts = changes.filter(({ part }) => part.kind === 'text' || part.kind === 'footnote');
  const held = file.held.get(itemKey('title', id));
  const named = titled && (held ?? (await titleOf(committed, ours, file, markdown, item, titled)));
  const text =
    texts.length === 0
      ? undefined
      : (held ?? (await textOf(committed, project, file, markdown, item, texts, fresh)));
  const back: ItemBack = { item: id, file: now };
  const edited = typeof named === 'string' && texts.some((change) => !fresh.split.has(change));
  const title = edited && Array.isArray(text) ? undefined : named;
  if (edited && Array.isArray(text)) {
    noMapBack.set(titled!, [{ reason: 'renamed-or-new' }]);
  }
  const replace =
    edited && typeof named === 'string' && text !== undefined && !Array.isArray(text)
      ? await replacement(committed, file, now, markdown, id, named, text, changes)
      : undefined;
  if (Array.isArray(title)) {
    noMapBack.set(titled!, title);
  } else if (title !== undefined) {
    back.title = mergedTitle(item.title, ours.title, title);
  }
  if (Array.isArray(text)) {
    for (const change of texts) {
      noMapBack.set(change, text);
    }
  } else if (text !== undefined) {
    const base = await committed.model.documents.promises.text(id);
    const [was, theirs] = committed.isNumbered
      ? [plainLinks(base), plainLinks(text)]
      : [base, text];
    const heldNow = await project.documents.promises.text(id);
    back.text = await mergeDocument(committed.model.project, was, heldNow, theirs);
    if (committed.isNumbered) {
      back.theirs = text;
    }
  }
  await fieldsBack(committed, project, file, markdown, item, changes, back, noMapBack);
  if (replace !== undefined) {
    return { tie: { rename: back, replace }, noMapBack };
  }
  const { title: retitled, text: retexted, synopsis, notes } = back;
  return [retitled, retexted, synopsis, notes].every((part) => part === undefined)
    ? { noMapBack }
    : { back, noMapBack };
}

/** A title merged three ways: the changes' title, unless the project changed it to another. */
function mergedTitle(
  base: string | undefined,
  ours: string | undefined,
  theirs: string,
): TitleBack {
  if (ours === base || ours === theirs) {
    return { title: theirs };
  }
  return { title: ours, conflict: theirs };
}

/** One compiled file that changed, in the project that it comes back to. */
interface ChangedFile {
  committed: Committed;
  project: ScrivenerModel;
  file: ReadFile;
  /** The file's path now. */
  now: string;
  /** The file's Markdown now. */
  markdown: string;
}

/** What a file's new documents and the change set hold before the file's items. */
interface MadeBefore {
  /** The file's new documents. */
  documents: NewDocument[];
  /** The place of the first of them in the change set's `documents`. */
  first: number;
  /** How many ties the change set has. */
  ties: number;
}

/**
 * The edits and the ties that a file's changes give its items. Each reason of a change that cannot
 * map back goes into `noMapBack`.
 */
export async function itemsBack(
  { committed, project, file, now, markdown }: ChangedFile,
  rest: CompiledChange[],
  left: Fresh,
  noMapBack: Map<CompiledChange, NoMapBack[]>,
  made: MadeBefore,
): Promise<Pick<ChangeSet, 'items' | 'ties'>> {
  const ids = [...new Set(rest.flatMap(({ part }) => ownerOf(part) ?? []))];
  const items: ItemBack[] = [];
  const ties: ChangeSet['ties'] = [];
  for (const id of ids) {
    const own = rest.filter((change) => ofItem(change, id));
    const found = await itemBack(committed, project, file, { now, markdown }, id, own, left);
    if (found.back !== undefined) {
      items.push(found.back);
    }
    for (const [change, why] of found.noMapBack) {
      noMapBack.set(change, why);
    }
    if (found.tie !== undefined) {
      for (const change of own) {
        noMapBack.set(change, [{ reason: 'renamed-or-new', tie: made.ties + ties.length }]);
      }
      const { rename, replace } = found.tie;
      ties.push({ rename, replace: anchored(replace, made.documents, made.first) });
    }
  }
  return { items, ties };
}
