/** Which items of a changed form an import refuses, before it reads what they say. */
import { z } from 'zod';
import { compiledChange, sealOf } from '../compile/item-compile.ts';
import type { CompiledText } from '../compile/item-compile.ts';
import type { ReadItem, Refusal } from './item-forms.ts';

const NO_SEAL =
  'It has no seal of its words as exported: export writes one for every item, and import needs it as written.';
const CHANGED =
  'It changed after the export, so the file would undo that change. Export it again and make the edit there.';
/** The schema of how an import takes a form back. */
export const importOptionsSchema = z.object({
  /**
   * Takes the words of a whole item even when its form has no seal or the item changed after the
   * export, and writes over that change. Some refusals stay: of an item whose compiled text or block
   * is not as export writes it, of one that the file holds more than once, and of a part of an item
   * that is not as the export read it, since its place is then not known.
   */
  force: z.boolean().optional(),
});

/** How an import takes a form back. See `importOptionsSchema`. */
export type ImportOptions = z.infer<typeof importOptionsSchema>;

const NO_PLACE =
  'The selector names no text in it, so the import does not know where the words of the file go. Export the item by its ID and make the edit there.';
const OTHER_PLACE =
  'The selector does not name the same text in it as at the export, so the import does not know where the words of the file go. Export the item by its ID and make the edit there.';

/** An item as a form holds it, with its own words as paragraphs or as blocks. */
type FormItem = { item: string; seal?: string; compiled?: CompiledText; broken?: string } & (
  | { paragraphs: readonly unknown[] }
  | { blocks: readonly unknown[] }
);

const wordsOf = (form: FormItem) => ('blocks' in form ? form.blocks : form.paragraphs);

/** Whether a form holds an item's words as its seal says that export wrote them. */
const isSealed = (form: FormItem) => form.seal === sealOf(wordsOf(form));

/**
 * Why a form's words cannot go over an item as it is now. Words for a part of an item need the part as
 * the export read it, also when forced, since only then is it the part that the file shows.
 */
function overNow(
  { seal }: FormItem,
  { placeCount }: ReadItem,
  nowSeal: string,
  force: boolean | undefined,
): string | undefined {
  const isPart = placeCount !== undefined;
  if (force && !isPart) {
    return undefined;
  }
  if (seal === undefined) {
    return NO_SEAL;
  }
  if (seal !== nowSeal) {
    return isPart ? OTHER_PLACE : CHANGED;
  }
  return placeCount === 0 ? NO_PLACE : undefined;
}

/** What `sortedForms` goes by. */
interface Sorting<T> extends ImportOptions {
  /** The items as they are now. */
  items: ReadItem[];
  /** What the form shows of an item, which its seal is of. */
  shown: (each: ReadItem) => unknown;
  /** Whether the file as a whole is as an export wrote it. */
  isAsExported: boolean;
  /** Whether the project has the words that a form holds, so that they come to no edit. */
  isHeld: (form: T, now: ReadItem) => Promise<boolean>;
}

/** Whether a form holds no edit: its words are as an export wrote them, or the project has them. */
async function hasNoEdit<T extends FormItem>(
  form: T,
  now: ReadItem | undefined,
  { isAsExported, isHeld }: Sorting<T>,
): Promise<boolean> {
  return isAsExported || isSealed(form) || (now !== undefined && (await isHeld(form, now)));
}

/**
 * The items of a form that an import takes, and the ones that it refuses. It refuses an item when its
 * compiled block or text is not as written, and when the file holds it more than once with an edit.
 * For a part of an item, it refuses words whose place is not known. For a whole item, unless forced,
 * it refuses one that has no seal or changed after the export. It passes over an item that has
 * nothing to take in: one that the export showed nothing of, copies with no edit, and sealed words
 * that the project has already.
 */
export async function sortedForms<T extends FormItem>(
  read: readonly T[],
  sorting: Sorting<T>,
): Promise<{ toTake: T[]; refused: Refusal[] }> {
  const { items, shown, force, isHeld } = sorting;
  const toTake: T[] = [];
  const refused: Refusal[] = [];
  for (const [item, copies] of Map.groupBy(read, (form) => form.item)) {
    const [form] = copies;
    const now = items.find((each) => each.item === item);
    const broken = copies
      .map((copy) => copy.broken ?? compiledChange(copy.compiled))
      .find((reason) => reason !== undefined);
    if (copies.length > 1) {
      const edits = await Promise.all(copies.map((copy) => hasNoEdit(copy, now, sorting)));
      if (broken !== undefined || edits.includes(false)) {
        const reason = `The file holds it ${copies.length} times. Keep one copy of it, with your changes, and import the file again.`;
        refused.push({ item, reason });
      }
      continue;
    }
    if (broken !== undefined) {
      refused.push({ item, reason: broken });
      continue;
    }
    if (now && wordsOf(form!).length === 0 && isSealed(form!)) {
      continue;
    }
    const reason = now && overNow(form!, now, sealOf(shown(now)), force);
    // The text that a part's selector names can be as at the export after an import added text beside it.
    const canBeHeld = form!.seal !== undefined && (reason ?? now?.placeCount) !== undefined;
    if (canBeHeld && (await isHeld(form!, now!))) {
      continue;
    }
    if (reason === undefined) {
      toTake.push(form!);
    } else {
      refused.push({ item, reason });
    }
  }
  return { toTake, refused };
}

/** What a form holds for the items it does not refuse. */
export function taken<T extends { item: string }>(read: T[], refused: Refusal[]): T[] {
  const ids = new Set(refused.map(({ item }) => item));
  return read.filter(({ item }) => !ids.has(item));
}
