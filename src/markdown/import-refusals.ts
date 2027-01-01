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

/**
 * Each item's refusal, when its compiled block or text is not as written or, unless forced, the
 * item has no seal or changed after the export.
 */
export const refusals = (
  read: { item: string; seal?: string; compiled?: CompiledText; broken?: string }[],
  items: ReadItem[],
  shown: (each: ReadItem) => unknown,
  { force }: ImportOptions,
) =>
  read.flatMap(({ item, seal, compiled, broken }): Refusal[] => {
    const now = items.find((each) => each.item === item);
    const reason =
      broken ??
      compiledChange(compiled) ??
      (force ? undefined : sinceExport(seal, now && sealOf(shown(now))));
    return reason === undefined ? [] : [{ item, reason }];
  });

/** What a form holds for the items it does not refuse. */
export function taken<T extends { item: string }>(read: T[], refused: Refusal[]): T[] {
  const ids = new Set(refused.map(({ item }) => item));
  return read.filter(({ item }) => !ids.has(item));
}
