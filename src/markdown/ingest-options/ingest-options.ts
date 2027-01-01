/**
 * Every option that changes an ingest: Scrivener's options of a file import and of a sync with an
 * external folder, and the ingest's own. Each says whether the ingest of scriv-tools takes it.
 */
import { ingestOwn } from './ingest-own.ts';
import { scrivenerImport } from './scrivener-import.ts';
import { scrivenerSync } from './scrivener-sync.ts';
import type { IngestOption } from './ingest-option.ts';
import type { IngestOptionId } from './ingest-option-id.ts';

/**
 * The options of one file of the list, each by its ID: the file's name, a slash, and the option's
 * name in the file.
 *
 * @param list - The file's name in the ID, such as `scrivener`.
 * @param options - The file's options.
 * @returns Each option, with its ID, in the file's order.
 */
function withIds<
  List extends string,
  Options extends { readonly [Key in keyof Options]: IngestOption },
>(list: List, options: Options): [`${List}/${Extract<keyof Options, string>}`, IngestOption][] {
  const found: [`${List}/${Extract<keyof Options, string>}`, IngestOption][] = [];
  for (const key in options) {
    found.push([`${list}/${key}`, options[key]]);
  }
  return found;
}

/** Every option that changes an ingest, by its ID: Scrivener's first, then the ingest's own. */
export const INGEST_OPTIONS: ReadonlyMap<IngestOptionId, IngestOption> = new Map([
  ...withIds('scrivener', scrivenerImport),
  ...withIds('scrivener-sync', scrivenerSync),
  ...withIds('ingest', ingestOwn),
]);
