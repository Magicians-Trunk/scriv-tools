/** Which items of a changed form an import refuses, before it reads what they say. */
import { z } from 'zod';
import { compiledChange, sealOf } from '../compile/item-compile.ts';
import type { CompiledText } from '../compile/item-compile.ts';
import type { ReadItem, Refusal } from './item-forms.ts';

/**
 * Why the CLI cannot take an item's words in a form back over the item as it is now: it has no
 * seal, or the item changed after export read it, so the form would undo that change.
 */
function sinceExport(seal: string | undefined, now: string | undefined): string | undefined {
  if (now === undefined) {
    return undefined;
  }
  if (seal === undefined) {
    return 'It has no seal of its words as exported: export writes one for every item, and import needs it as written.';
  }
  if (seal === now) {
    return undefined;
  }
  return 'It changed after the export, so the file would undo that change. Export it again and make the edit there.';
}

/** The schema of how an import takes a form back. */
export const importOptionsSchema = z.object({
  /**
   * Takes each item's words even when its form has no seal or the item changed after the export,
   * and writes over that change. The CLI still refuses an item whose compiled text changed, or
   * whose compiled block is not as export writes it.
   */
  force: z.boolean().optional(),
});

/** How an import takes a form back. See `importOptionsSchema`. */
export type ImportOptions = z.infer<typeof importOptionsSchema>;

const NO_PLACE =
  'The selector names no text in it, so the import does not know where the words of the file go. Export the item by its ID and make the edit there.';

/** An item as a form holds it, with its own words as paragraphs or as blocks. */
type FormItem = { item: string; seal?: string; compiled?: CompiledText; broken?: string } & (
  | { paragraphs: readonly unknown[] }
  | { blocks: readonly unknown[] }
);

/**
 * Each item's refusal, when its compiled block or text is not as written, when the form has words
 * for an item that its places are not in or, unless forced, when the item has no seal or changed
 * after the export. An item that the form holds more than once has one refusal, also where its
 * copies are alike.
 */
export function refusals(
  read: readonly FormItem[],
  items: ReadItem[],
  shown: (each: ReadItem) => unknown,
  { force }: ImportOptions,
): Refusal[] {
  const copies = Map.groupBy(read, ({ item }) => item);
  return [...copies].flatMap(([item, [first, ...others]]): Refusal[] => {
    if (others.length > 0) {
      const times = others.length + 1;
      return [
        {
          item,
          reason: `The file holds it ${times} times. Keep one copy of it, with your changes, and import the file again.`,
        },
      ];
    }
    const { seal, compiled, broken, ...own } = first!;
    const now = items.find((each) => each.item === item);
    const words = 'blocks' in own ? own.blocks : own.paragraphs;
    const reason =
      broken ??
      compiledChange(compiled) ??
      (force ? undefined : sinceExport(seal, now && sealOf(shown(now)))) ??
      (now?.isPassedOver && words.length > 0 ? NO_PLACE : undefined);
    return reason === undefined ? [] : [{ item, reason }];
  });
}

/** What a form holds for the items it does not refuse. */
export function taken<T extends { item: string }>(read: T[], refused: Refusal[]): T[] {
  const ids = new Set(refused.map(({ item }) => item));
  return read.filter(({ item }) => !ids.has(item));
}
