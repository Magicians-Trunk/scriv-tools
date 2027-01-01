/**
 * Items' text in the forms a file holds it: each item's paragraphs as typed data, or as Markdown
 * through the Markdown form. Both read the documents themselves, never a compile, and both come
 * back through `paragraphEdits`, so a change touches only what differs. Beside its own words,
 * each item shows its compiled text, which is reference only. The read of a form back refuses an
 * item whose compiled text changed, and never takes it as the item's text.
 */
import { z } from 'zod';
import { fileTypeSchema } from '../compile/file-type.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { ReadParagraph } from '../edit/edit-pieces.ts';
import type { ProjectDocuments } from '../document/document.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { compiledText, sealOf, itemCompiles } from '../compile/item-compile.ts';
import type { CompiledText, ItemCompiles, OrderedModel } from '../compile/item-compile.ts';
import { compileOptionsSchema } from '../compile/compile.ts';
import { refuseLeavingLinks } from '../compile/outside-files.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { sealedMarkdown, writeItemsMarkdown } from './items-markdown.ts';
import { paragraphBlocks } from './paragraph-blocks.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { shownPiece } from '../edit/paragraph-cells.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { bodyLook, withLooks } from '../edit/paragraph-look.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { LookedParagraph } from '../edit/paragraph-look.ts';
import { adaptiveTitleAsync, flatten } from '../project/project.ts';
import type { TextPlace } from '../binder/selector.ts';
import type { IsUsed } from './fence-languages.ts';
import type { StyleRoles } from './style-mapping.ts';

/** What a form reads its items from: the project, and its documents as promises. */
export interface ItemsModel extends Pick<EditingModel, 'project'> {
  /** Where its documents come from. */
  documents: ProjectDocuments;
  /**
   * Whether a format of the project is the one that it compiles with: the last one used, by default.
   * A style for a code language stops only where that format cannot take it. Each other format keeps
   * what it has.
   */
  isUsed?: IsUsed;
}

/** One item's paragraphs as a form holds them, and its compiled text, which is read only. */
export interface ItemParagraphs {
  /** The item's binder ID. */
  item: string;
  /** Its title, as the binder shows it. */
  title: string;
  /** The seal of the item's paragraphs as export read them, to see it has not changed since. */
  seal: string;
  /** The paragraphs the form shows, as a form writes them. */
  paragraphs: WrittenParagraph[];
  /** What the compile writes for it, which a changed form must leave as it was. */
  compiled: CompiledText;
  /** The seal of all the rest, so that any edit of the form shows, also one that no import takes. */
  exported: string;
}

/** An item read to change: all its paragraphs, and the stretch of them a form shows. */
export interface ReadItem {
  /** The item's binder ID. */
  item: string;
  /** Its title, as the binder shows it. */
  title: string;
  /** All its paragraphs, as typed data, each with its direct look. */
  read: LookedParagraph[];
  /** The index of the first paragraph the form shows. */
  first: number;
  /** How many paragraphs the form shows. */
  count: number;
  /** Whether the form has places, and none of them is in this item. */
  isPassedOver?: boolean;
}

/** The edits a changed form comes to, and what stops it. With any problem, it makes none. */
export interface FormEdits {
  /** The edits, item by item. */
  edits: ItemEdit[];
  /** What stops the edits, each said in words. */
  problems: string[];
  /** The project's own compile formats the edits change, to save with them. */
  formats?: FoundFormat[];
  /**
   * What to know of each compile format that keeps what it has, since it cannot take the style that
   * the edits make for a code language, in words.
   */
  passedOver?: string[];
}

/** An item a form refuses to take back, and why. */
export interface Refusal {
  /** The item's binder ID. */
  item: string;
  /** Why the form refuses it, in words. */
  reason: string;
}

/** The edits a form exported with compiled text comes to, and the items it refuses. */
export interface ImportEdits extends FormEdits {
  /** Items whose compiled text is not as written: the CLI makes none of their edits. */
  refused: Refusal[];
  /** Each list that takes other numbers in the compile of a `.scriv`, in words, where there is one. */
  renumbered?: string[];
}

/** Paragraphs as a form shows them: bold and italic as looks, and no place in the document. */
export const shownParagraphs = (read: LookedParagraph[], roles: StyleRoles): WrittenParagraph[] =>
  read.map(({ paragraph: _place, ...paragraph }) => ({
    ...paragraph,
    text: paragraph.text.map((piece) => shownPiece(piece, roles)),
  }));

/** The stretch of an item's paragraphs from the first that a place holds to the last. */
function stretchOf(read: ReadParagraph[], item: string, places: TextPlace[] | undefined) {
  if (!places) {
    return { first: 0, count: read.length };
  }
  const own = places.filter((place) => place.item.id === item);
  const held = (each: ReadParagraph) =>
    own.some(
      (place) => place.first <= each.paragraph && each.paragraph < place.first + place.count,
    );
  const tables = new Set(read.filter(held).flatMap(({ cell }) => (cell ? [cell.table] : [])));
  const shown = (each: ReadParagraph) => held(each) || (each.cell && tables.has(each.cell.table));
  const isPassedOver = own.length === 0;
  const first = read.findIndex(shown);
  return first === -1
    ? { first: 0, count: 0, isPassedOver }
    : { first, count: read.findLastIndex(shown) + 1 - first, isPassedOver };
}

/**
 * Reads items, with the items under them, to change, each paragraph with its direct look. It reads
 * an item once, also where one of the others holds it. Given
 * places, it reads only the stretch from the first paragraph they hold to the last, and all of any
 * table they reach into, so that what it does not read does not change. It reads one item after
 * another.
 */
export async function readItems(
  { project, documents }: ItemsModel,
  items: BinderItem[],
  places?: TextPlace[],
): Promise<ReadItem[]> {
  const { promises } = documents;
  const looks = new PlainLooks(project, promises);
  const found: ReadItem[] = [];
  for (const item of new Set(flatten(items))) {
    const document = await promises.text(item.id);
    const body = await bodyLook(looks, item.id);
    const paragraphs = readParagraphs(project, document, { placeholders: true });
    const read = withLooks(project, document, paragraphs, body);
    found.push({
      item: item.id,
      title: await adaptiveTitleAsync(item, promises),
      read,
      ...stretchOf(read, item.id, places),
    });
  }
  return found;
}

/** The paragraphs of an item a form shows. */
export const shownOf = ({ read, first, count }: ReadItem, roles: StyleRoles) =>
  shownParagraphs(read.slice(first, first + count), roles);

/** An item's own words as the Markdown form shows them. */
export const blocksOf = (each: ReadItem, roles: StyleRoles) =>
  paragraphBlocks(shownOf(each, roles), roles);

/** Items as the structured form holds them, each with its compiled text. */
export const structuredItems = (
  items: ReadItem[],
  roles: StyleRoles,
  compiles: ItemCompiles,
): ItemParagraphs[] =>
  items.map((each) => {
    const form = {
      item: each.item,
      title: each.title,
      seal: sealOf(shownOf(each, roles)),
      paragraphs: shownOf(each, roles),
      compiled: compiledText(compiles, each.item),
    };
    return { ...form, exported: sealOf(form) };
  });

/**
 * Items as Markdown, each after the comment that says whose text follows, and before its
 * compiled block.
 */
export const markdownItems = (
  items: ReadItem[],
  roles: StyleRoles,
  compiles: ItemCompiles,
): string =>
  writeItemsMarkdown(
    items.map((each) => {
      const blocks = blocksOf(each, roles);
      return {
        item: each.item,
        seal: sealOf(blocks),
        blocks,
        compiled: compiledText(compiles, each.item),
      };
    }),
  );

/**
 * Items, with the items under them, in both forms to edit, each once, with its compiled text from
 * the format named or the one last used. Given places, it leaves out each item that they are not in.
 * `stopped` says why none has it, when the compile could not
 * run. `ordered` gives the model the order that its compile runs in, in place of Scrivener's.
 */
export async function exportItems(
  model: ItemsModel,
  items: BinderItem[],
  { places, roles, format, fileType, options }: ItemsExport,
  ordered?: OrderedModel,
) {
  // The form shows the text itself, also where the compile stops and gives no compiled text.
  refuseLeavingLinks(model.project, options ?? {});
  const read = (await readItems(model, items, places)).filter(({ isPassedOver }) => !isPassedOver);
  const ids = new Set(read.map(({ item }) => item));
  const compiles = await itemCompiles(model.project, { format, fileType }, options, ids, ordered);
  return {
    /** The items as Markdown, which its last comment seals. */
    markdown: sealedMarkdown(markdownItems(read, roles, compiles)),
    /** The items as the structured form holds them. */
    structured: structuredItems(read, roles, compiles),
    ...('stopped' in compiles
      ? {
          /** Why the compile could not run, when it could not. */
          stopped: compiles.stopped,
        }
      : {}),
  };
}

/** The schema of which of the items' paragraphs a form holds, and which style means what. */
export const itemsFormSchema = z.object({
  /** The places whose paragraphs the form holds. With none, all of each item's. */
  places: z.custom<TextPlace[]>().optional(),
  /** Which style means what in Markdown. */
  roles: z.custom<StyleRoles>(),
});

/** Which paragraphs a form holds, and which style means what. See `itemsFormSchema`. */
export type ItemsForm = z.infer<typeof itemsFormSchema>;

/**
 * The schema of what an export of items takes: its form, and the format and compile options that
 * its compiled text comes from.
 */
export const itemsExportSchema = itemsFormSchema.extend({
  /** The format the compiled text comes from. The one last used if left out. */
  format: z.string().optional(),
  /** The file type that the compile writes for. By default, the one that `usualFileType` gives. */
  fileType: fileTypeSchema.optional(),
  /** What the compile of the compiled text takes besides its model. */
  options: compileOptionsSchema.optional(),
});

/** What an export of items takes. See `itemsExportSchema`. */
export type ItemsExport = z.infer<typeof itemsExportSchema>;
