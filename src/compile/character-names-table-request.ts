/**
 * Unicode's character names in a worker's bundle that holds them in a file of their own. The table
 * asks for the file with a synchronous request when a pattern first names a character, so every
 * caller of the table stays synchronous. `character-names.ts` keeps what it reads, so it asks once.
 * A worker may make a synchronous request, where a page should not.
 */
import decodeNames from '@unicode/unicode-17.0.0/decode-names.mjs';
import type * as Local from './character-names-table.ts';
import namesUrl from 'virtual:scriv-tools/character-names-url';

/** The part of a browser's request that the table uses. The package's types are Node's, which has none. */
interface SyncRequest {
  open(method: 'GET', url: string, async: false): void;
  send(): void;
  readonly status: number;
  readonly responseText: string;
}
declare const XMLHttpRequest: new () => SyncRequest;

/** Each code point that has a name, with its name, as Node's table holds them. */
export const characterNamesTable: typeof Local.characterNamesTable = () => {
  const request = new XMLHttpRequest();
  request.open('GET', namesUrl, false);
  request.send();
  if (request.status !== 200) {
    throw new Error(`Unicode's character names did not load: ${request.status}.`);
  }
  return decodeNames(request.responseText);
};
