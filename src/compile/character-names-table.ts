/**
 * Unicode's character names, from the Names table of `@unicode/unicode-17.0.0`. Node loads the
 * table when a pattern first names a character, since it decodes all 159,801 names as it loads.
 * A bundle takes `character-names-table-browser.ts` in its place, which holds the names as text.
 */
import { createRequire } from 'node:module';
import type * as NamesTable from '@unicode/unicode-17.0.0/Names/index.mjs';

/** The package's Names table, which only Node can load: it decodes with Node's zlib. */
const NAMES_TABLE = '@unicode/unicode-17.0.0/Names/index.mjs';

/**
 * Each code point that has a name, with its name: no aliases, and no names for controls or
 * private use.
 */
export function characterNamesTable(): ReadonlyMap<number, string> {
  const table: typeof NamesTable = createRequire(import.meta.url)(NAMES_TABLE);
  return table.default;
}
