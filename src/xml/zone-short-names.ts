/**
 * Unicode's short names of the time zones, from the file of `cldr-bcp47`. A bundle takes
 * `zone-short-names-browser.ts` in place of this file, and holds the names itself.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { z } from 'zod';

/** What the file gives of the time zones, by their short names. */
const zoneFileSchema = z.object({
  keyword: z.object({ u: z.object({ tz: z.record(z.string(), z.unknown()) }) }),
});

/** The full names of one time zone, which the file gives with a space between them. */
const zoneSchema = z
  .object({ _alias: z.string() })
  .transform(({ _alias: names }) => names.split(' '));

/** The file of the time zones. */
export const zoneFile = (): string =>
  createRequire(import.meta.url).resolve('cldr-bcp47/bcp47/timezone.json');

/** Each full name that a short name stands for. */
function namedShort([short, zone]: [string, unknown]): [string, string][] {
  return (zoneSchema.safeParse(zone).data ?? []).map((name) => [name, short]);
}

/** The short name of each time zone, by each of its full names, such as `usnyc` by `US/Eastern`. */
export function zoneShortNames(): Readonly<Record<string, string>> {
  const { keyword } = zoneFileSchema.parse(JSON.parse(readFileSync(zoneFile(), 'utf8')));
  return Object.fromEntries(Object.entries(keyword.u.tz).flatMap(namedShort));
}
