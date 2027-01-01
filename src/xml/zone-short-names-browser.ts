/**
 * Unicode's short names of the time zones in a bundle, which has no installed package to read. The
 * build plugin of `zone-names-plugin.ts` writes them into the bundle.
 */
import names from 'virtual:scriv-tools/zone-short-names';
import type * as Local from './zone-short-names.ts';

/** The short name of each time zone, as Node's module gives them. */
export const zoneShortNames: typeof Local.zoneShortNames = () => names;
