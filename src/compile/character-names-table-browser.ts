/**
 * Unicode's character names in a bundle, which cannot load the package's Names table: the table
 * decodes with Node's zlib. The build writes the names into the bundle as text, and the package's
 * own decoder reads that text when a pattern first names a character.
 */
import decodeNames from '@unicode/unicode-17.0.0/decode-names.mjs';
import type * as Local from './character-names-table.ts';
import frontCodedNames from 'virtual:scriv-tools/character-names';

/** Each code point that has a name, with its name, as Node's table holds them. */
export const characterNamesTable: typeof Local.characterNamesTable = () =>
  decodeNames(frontCodedNames);
