/**
 * The title and the text that changes to a compiled file give an item, each checked by a compile
 * with it. Where they cannot map back, the reasons name the setting of the layout that loses a
 * part of them.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentText } from '../document/document.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { styledText } from './tried-styles.ts';
import { changedModel } from './changed-model.ts';
import { ofItem } from './compiled-changes.ts';
import { touchedParagraphs } from './read-back.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { binderIndex } from '../project/held-index.ts';
import { textBack, titleBack } from './item-back.ts';
import type { TitleChange } from './item-back.ts';
import { notBack } from './item-fields.ts';
import { separatorLoss, textKept, textLosses, titleKept } from './lossy-layout.ts';
import { holdsHalf } from './moved-notes.ts';
import { layoutReasons, orNoMapBack } from './no-map-back.ts';
import type { NoMapBack } from './no-map-back.ts';
import { itemKey } from './other-halves.ts';
import { layoutOf } from './recompile.ts';
import type { Committed, ReadFile } from './recompile.ts';

/** The title that a change to an item's heading gives, or why it cannot map back. */
export async function titleOf(
  committed: Committed,
  ours: BinderItem,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  change: TitleChange,
): Promise<string | NoMapBack[]> {
  if (change.now === undefined) {
    return [{ reason: 'title-gone' }];
  }
  const given = titleBack(committed, item, file.marked, markdown, change);
  if (given === undefined) {
    return layoutReasons();
  }
  if (file.notes.holdsNew(given)) {
    return [{ reason: 'footnote-in-words' }];
  }
  // A layout wrote the title, so the item has one.
  const layout = layoutOf(committed.model, item)!;
  const title = titleKept(layout, item.title ?? '', ours.title ?? '', given);
  if (Array.isArray(title)) {
    return title;
  }
  const model = changedModel(committed.model, item.id, { title });
  return (await notBack(committed, file, markdown, model, item.id, [change])) ?? title;
}

/** What the new documents of a file leave for the items that their blocks come from. */
export interface Fresh {
  /** The blocks that move into the new documents, each as a change that takes it out. */
  split: ReadonlySet<CompiledChange>;
  /** The project as committed with the new documents, where there are any. */
  model: ScrivenerModel | undefined;
  /** All the file's changes, which that project may make. */
  changes: readonly CompiledChange[];
}

/** The changes that an item's text and footnotes have among some changes. */
const textChanges = (all: readonly CompiledChange[], id: string) =>
  all.filter((change) => ofItem(change, id) && change.part.kind !== 'title');

/**
 * The other items that a paragraph or a note with placeholders moved between, and this one: those
 * whose text took one from this item, and those that this item's text took one from.
 */
async function partnersOf(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  from: readonly string[],
  all: readonly CompiledChange[],
): Promise<string[]> {
  const touched = await touchedParagraphs(committed, file.marked, file.blocks);
  const gave = touched.some(({ item: id, went }) => id === item.id && went);
  if (!gave) {
    return [...from];
  }
  const others = [
    ...new Set(all.flatMap(({ part }) => (part.kind === 'text' ? [part.item] : []))),
  ].filter((id) => id !== item.id && !from.includes(id));
  const { byId } = binderIndex(committed.model.project.binder);
  const took = await Promise.all(
    others.map(async (id) => {
      const back = await textBack(
        committed,
        byId.get(id)!,
        file.marked,
        markdown,
        textChanges(all, id),
        file,
      );
      return back.from.includes(item.id) ? [id] : [];
    }),
  );
  return [...from, ...took.flat()];
}

/** The text that the changes give each of some other items, with those changes. */
async function partnerTexts(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  ids: readonly string[],
  all: readonly CompiledChange[],
  takes = true,
) {
  const { byId } = binderIndex(committed.model.project.binder);
  return await Promise.all(
    ids.map(async (id) => {
      const changes = textChanges(all, id);
      const { document } = await textBack(
        committed,
        byId.get(id)!,
        file.marked,
        markdown,
        changes,
        file,
        takes,
      );
      return { id, text: document, changes };
    }),
  );
}

/** What an item's text check reads. */
interface TextCheck {
  committed: Committed;
  file: ReadFile;
  markdown: string;
  item: BinderItem;
  changes: CompiledChange[];
  /** The project that the item's text goes into, and the changes that it may make. */
  base: ScrivenerModel;
  allowed: readonly CompiledChange[];
  /** The item's own changes, and all of the file's. */
  own: CompiledChange[];
  all: readonly CompiledChange[];
}

/**
 * Why an item's text, with a paragraph or a note with placeholders that moved between it and other
 * items, cannot map back. Where the items compile to the file with the moved placeholders as the
 * words that they printed, a placeholder prints other words in its new item. Where this item
 * compiles to the file on its own, the other item is the one that can't map back. Else the item
 * has its own reasons.
 */
async function movedReasons(
  { committed, file, markdown, item, changes, base, allowed, own, all }: TextCheck,
  { ids, why }: { ids: readonly string[]; why: NoMapBack[] },
): Promise<NoMapBack[]> {
  const frozen = await textBack(committed, item, file.marked, markdown, changes, file, false);
  const alone = changedModel(base, item.id, { text: frozen.document });
  const partners = await partnerTexts(committed, file, markdown, ids, all, false);
  const together = partners.reduce(
    (each, partner) => changedModel(each, partner.id, { text: partner.text }),
    alone,
  );
  const everyone = [...allowed, ...partners.flatMap((partner) => partner.changes)];
  if ((await notBack(committed, file, markdown, together, item.id, own, everyone)) === undefined) {
    return [{ reason: 'placeholder-words' }, ...why];
  }
  const mine = await notBack(committed, file, markdown, alone, item.id, own, allowed);
  return mine ?? [{ reason: 'paragraph-half' }];
}

/** The text that changes to an item's text give, or why they cannot map back. */
export async function textOf(
  last: Committed,
  project: ScrivenerModel,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  changes: CompiledChange[],
  fresh: Fresh,
): Promise<DocumentText | NoMapBack[]> {
  return await orNoMapBack(
    async () => {
      const half: NoMapBack[] = [];
      if (holdsHalf(file.marked, markdown, changes, file.halves)) {
        half.push({ reason: 'footnote-half' });
      } else {
        half.push(...(file.apart.get(item.id) ?? []));
      }
      const held = file.held.get(itemKey('text', item.id));
      if (half.length === 0 && held !== undefined) {
        return held;
      }
      if (half.length > 0) {
        return file.placeheld.has(item.id) ? [{ reason: 'placeholder-words' }, ...half] : half;
      }
      const layout = layoutOf(last.model, item);
      const brought = separatorLoss(layout, file.marked, markdown, changes);
      if (brought.length > 0) {
        return brought;
      }
      const styles = last.model.project;
      // Where blocks moved into new documents, the project with both compiles to the file.
      const { split, model: whole, changes: all } = fresh;
      const own = changes.filter((change) => !split.has(change));
      const moves = own.length < changes.length;
      const into = moves ? whole! : last.model;
      const { made, committed } = await styledText(last, file, markdown, {
        make: (by) => textBack(by, item, file.marked, markdown, changes, file),
        modelOf: ({ document }) => changedModel(into, item.id, { text: document }),
        itemsOf: () => new Set([item.id]),
        own,
      });
      const { document: theirs, from } = made;
      if (from.length > 0) {
        file.takes.set(item.id, new Set(from));
      }
      const base = await committed.model.documents.promises.text(item.id);
      const ours = await project.documents.promises.text(item.id);
      const text = await textKept(styles, layout, { base, ours, theirs });
      if (Array.isArray(text)) {
        return text;
      }
      // A paragraph that came from another item compiles to the file with that item's text too.
      const ids = await partnersOf(committed, file, markdown, item, from, all);
      const partners = await partnerTexts(committed, file, markdown, ids, all);
      const model = partners.reduce(
        (each, partner) => changedModel(each, partner.id, { text: partner.text }),
        changedModel(into, item.id, { text }),
      );
      const mine = moves ? all : own;
      const allowed = [...mine, ...partners.flatMap((partner) => partner.changes)];
      const why = await notBack(committed, file, markdown, model, item.id, own, allowed);
      if (why === undefined) {
        return text;
      }
      const losses = textLosses(styles, layout, base, theirs);
      const taken = separatorLoss(layout, file.marked, markdown, changes, true);
      const named = losses.some(({ reason }) => reason === 'blank-line-separator');
      const moved =
        ids.length === 0
          ? why
          : await movedReasons(
              { committed, file, markdown, item, changes, base: into, allowed: mine, own, all },
              { ids, why },
            );
      return [...moved, ...losses, ...(named ? [] : taken)];
    },
    (noMapBack) => [
      ...noMapBack,
      ...separatorLoss(layoutOf(last.model, item), file.marked, markdown, changes, true),
    ],
  );
}
