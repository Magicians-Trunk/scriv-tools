/** Which items of a changed form an import refuses, before it reads what they say. */
import { z } from 'zod';
import { compiledChange, sealOf } from '../compile/item-compile.ts';
import type { CompiledText } from '../compile/item-compile.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ReadItem, Refusal } from './item-forms.ts';
import { selectorLine, sidesKept } from './item-part.ts';
import type { ItemPart } from './item-part.ts';
import type { TextBlock } from './markdown-tree.ts';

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

const BY_ID = 'Export the item by its ID and make the edit there.';
const NO_PLACE = `The selector names no text in it, so the import does not know where the words of the file go. ${BY_ID}`;
const OTHER_PLACE = `The selector does not name the same text in it as at the export, so the import does not know where the words of the file go. ${BY_ID}`;
const BESIDE = `The text beside the part that the file shows changed after the export, so the import cannot tell whether the new words of the file are in the item already. ${BY_ID}`;
const NO_MARK =
  'The file does not say where its part is in the item, so the import cannot tell whether the new words at the edge of the part are in the item already. Export it again and make the edit there.';

/** Why an import by another selector refuses a part of an item, with the selector that fits. */
const partOnly = ({ selector }: ItemPart): string =>
  `The file holds only a part of it. Import the file with the selector of its export${selector ? `: ${selectorLine(selector)}` : ''}.`;

/** A paragraph of an item as a form holds it. */
type Unit = WrittenParagraph | TextBlock;

/** An item as a form holds it, with its own words as paragraphs or as blocks. */
type FormItem = {
  item: string;
  seal?: string;
  part?: ItemPart;
  compiled?: CompiledText;
  broken?: string;
} & ({ paragraphs: readonly WrittenParagraph[] } | { blocks: readonly TextBlock[] });

const wordsOf = (form: FormItem): readonly Unit[] =>
  'blocks' in form ? form.blocks : form.paragraphs;

/** Whether a form holds an item's words as its seal says that export wrote them. */
const isSealed = (form: FormItem) => form.seal === sealOf(wordsOf(form));

/** What `sortedForms` goes by. */
interface Sorting<T> extends ImportOptions {
  /** The items as they are now. */
  items: ReadItem[];
  /** What the form shows of an item, which its seal is of. */
  shown: (each: ReadItem) => readonly Unit[];
  /** All the paragraphs of an item. */
  whole: (each: ReadItem) => readonly WrittenParagraph[];
  /** Whether the file as a whole is as an export wrote it. */
  isAsExported: boolean;
  /** Whether the project has the words that a form holds, so that they come to no edit. */
  isHeld: (form: T, now: ReadItem) => Promise<boolean>;
}

/**
 * What an import does with an item's words: it takes them, or passes over them since the project has
 * them, or refuses them for a reason.
 */
type Standing = { kind: 'take' } | { kind: 'pass' } | { kind: 'refuse'; reason: string };

const TAKE: Standing = { kind: 'take' };
const PASS: Standing = { kind: 'pass' };
const refuse = (reason: string): Standing => ({ kind: 'refuse', reason });

/** How the words of a whole item stand to the item as it is now. */
async function wholeStanding<T extends FormItem>(
  form: T,
  now: ReadItem,
  { shown, force, isHeld }: Sorting<T>,
): Promise<Standing> {
  if (form.part) {
    return refuse(partOnly(form.part));
  }
  if (force) {
    return TAKE;
  }
  if (form.seal === undefined) {
    return refuse(NO_SEAL);
  }
  if (form.seal === sealOf(shown(now))) {
    return TAKE;
  }
  return (await isHeld(form, now)) ? PASS : refuse(CHANGED);
}

/** The words of each paragraph that has some. */
const linesOf = (units: readonly Unit[]): string[] =>
  units
    .map((unit) =>
      'atoms' in unit
        ? unit.atoms.map(({ value }) => value).join('')
        : unit.text.map(({ text }) => text).join(''),
    )
    .filter((line) => line !== '');

/** On which sides of a part a form can have new paragraphs, which the selector need not name. */
function edgesAdded(words: readonly Unit[], now: readonly Unit[]) {
  const [ours, theirs] = [linesOf(words), linesOf(now)];
  const isLonger = ours.length > theirs.length;
  return {
    before: isLonger && ours[0] !== theirs[0],
    after: isLonger && ours.at(-1) !== theirs.at(-1),
  };
}

/**
 * How the words of a part stand to the item as it is now, forced or not. The mark of the part says
 * what stood around it, so the paragraphs between are the part, with any edit that the project has.
 * Where the text around changed too, the part is in place while it is as the export read it. New
 * paragraphs at its edge can then be in the item already, so they need the text beside them as it was.
 */
async function partStanding<T extends FormItem>(
  form: T,
  now: ReadItem,
  { shown, whole, isHeld }: Sorting<T>,
): Promise<Standing> {
  const { seal, part } = form;
  if (seal === undefined) {
    return refuse(NO_SEAL);
  }
  const words = wordsOf(form);
  const isSame = seal === sealOf(shown(now));
  const selector = now.part?.selector;
  const isOther = part?.selector && selector && part.selector.join('\n') !== selector.join('\n');
  const elsewhere = refuse(isOther ? partOnly(part) : OTHER_PLACE);
  if (now.part?.places === 0) {
    return isSame ? refuse(NO_PLACE) : elsewhere;
  }
  if (await isHeld(form, now)) {
    return PASS;
  }
  const all = whole(now);
  const kept = part ? sidesKept(part, all) : { before: false, after: false };
  if (part && kept.before && kept.after) {
    const first = part.before.paragraphs;
    const between = { ...now, first, count: all.length - first - part.after.paragraphs };
    if (seal === sealOf(shown(between))) {
      return first === now.first && between.count === now.count ? TAKE : elsewhere;
    }
    if (await isHeld(form, between)) {
      return PASS;
    }
    kept.before = false;
    kept.after = false;
  }
  if (!isSame) {
    return elsewhere;
  }
  const added = edgesAdded(words, shown(now));
  if ((added.before && !kept.before) || (added.after && !kept.after)) {
    return refuse(part ? BESIDE : NO_MARK);
  }
  return TAKE;
}

const standingOf = <T extends FormItem>(form: T, now: ReadItem, sorting: Sorting<T>) =>
  now.part ? partStanding(form, now, sorting) : wholeStanding(form, now, sorting);

/** Whether a form holds no edit: its words are as an export wrote them, or the project has them. */
async function hasNoEdit<T extends FormItem>(
  form: T,
  now: ReadItem,
  sorting: Sorting<T>,
): Promise<boolean> {
  if (sorting.isAsExported || isSealed(form)) {
    return true;
  }
  const { kind } = await standingOf(form, now, sorting);
  return kind === 'pass' || (kind === 'take' && (await sorting.isHeld(form, now)));
}

/**
 * The items of a form that an import takes, and the ones that it refuses. It refuses an item when its
 * compiled block or text is not as written, and when the file holds it more than once with an edit.
 * For a part of an item, it refuses words whose place is not known, and a file of another selector.
 * For a whole item, unless forced, it refuses one that has no seal or changed after the export. It
 * passes over an item that has nothing to take in: one that the export showed nothing of, copies with
 * no edit, and sealed words that the project has already.
 */
export async function sortedForms<T extends FormItem>(
  read: readonly T[],
  sorting: Sorting<T>,
): Promise<{ toTake: T[]; refused: Refusal[] }> {
  const toTake: T[] = [];
  const refused: Refusal[] = [];
  for (const [item, copies] of Map.groupBy(read, (form) => form.item)) {
    const [form] = copies;
    const now = sorting.items.find((each) => each.item === item);
    if (now === undefined) {
      // The edits stop on an item that was not read, and name it.
      toTake.push(form!);
      continue;
    }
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
    if (wordsOf(form!).length === 0 && isSealed(form!)) {
      continue;
    }
    const standing = await standingOf(form!, now, sorting);
    if (standing.kind === 'take') {
      toTake.push(form!);
    } else if (standing.kind === 'refuse') {
      refused.push({ item, reason: standing.reason });
    }
  }
  return { toTake, refused };
}

/** What a form holds for the items it does not refuse. */
export function taken<T extends { item: string }>(read: T[], refused: Refusal[]): T[] {
  const ids = new Set(refused.map(({ item }) => item));
  return read.filter(({ item }) => !ids.has(item));
}
