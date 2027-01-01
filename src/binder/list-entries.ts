/**
 * What every list of a project shares when a change adds, moves, renames or takes out an entry.
 */
import { z } from 'zod';
import { refuseTaken } from '../compile/format-names.ts';
import type { ListOption } from '../project/scrivx.ts';

/** The schema of what a change gives an entry of a list: a new name, and its place, from 0. */
export const entryChangeSchema = z.object({
  /** Its new name. */
  name: z.string().optional(),
  /** Its new place in the list, from 0. */
  at: z.number().optional(),
});

/** What a change gives an entry of a list. See `entryChangeSchema`. */
export type EntryChange = z.infer<typeof entryChangeSchema>;

/** A list with an entry at a place: where it was when the change gives none, or last if new. */
export function withEntry<Entry extends { id: string }>(
  list: readonly Entry[],
  entry: Entry,
  at: number | undefined,
): Entry[] {
  const rest = list.filter(({ id }) => id !== entry.id);
  const held = list.findIndex(({ id }) => id === entry.id);
  return rest.toSpliced(at ?? (held < 0 ? rest.length : held), 0, entry);
}

export const without = <Entry extends { id: string }>(
  list: readonly Entry[],
  gone: { id: string },
) => list.filter(({ id }) => id !== gone.id);

/** An entry under a new name, when the change gives one. A name another of the list has stops. */
export function renamed<Entry extends ListOption>(
  list: Entry[],
  entry: Entry,
  name: string | undefined,
  what: string,
): Entry {
  if (name === undefined || name === entry.name) {
    return entry;
  }
  refuseTaken(list, name, what);
  return { ...entry, name };
}
