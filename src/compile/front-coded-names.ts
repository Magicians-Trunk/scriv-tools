/**
 * Unicode's character names as text, in the front-coded form the Names table of
 * `@unicode/unicode-17.0.0` holds and its `decode-names.mjs` reads. The first line is a JSON
 * array of `[gap, length]` pairs, one for each run of code points that share a name: `gap` counts
 * the code points with no name before the run. No two code points share a name, so each run is one
 * code point long. Each other line is one name: a base64 digit for how many characters it shares
 * with the name before it, then the rest of it.
 */

/** The digits of the count of shared characters, as the package's decoder reads them. */
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** The most characters one digit can count. */
const MOST_SHARED = DIGITS.length - 1;

/** How many characters two names share at their start, up to what one digit counts. */
function sharedStart(previous: string, name: string): number {
  let shared = 0;
  while (shared < MOST_SHARED && shared < name.length && previous[shared] === name[shared]) {
    shared += 1;
  }
  return shared;
}

/**
 * The names as front-coded text.
 *
 * @param table - Each code point that has a name, with its name, in the order of the code points.
 *   No two share a name.
 * @returns The text, which the package's `decode-names.mjs` reads back into the same table.
 */
export function frontCodedNames(table: ReadonlyMap<number, string>): string {
  const runs: number[] = [];
  const lines: string[] = [];
  let previous = '';
  let next = 0;
  for (const [codePoint, name] of table) {
    const shared = sharedStart(previous, name);
    runs.push(codePoint - next, 1);
    lines.push(`${DIGITS[shared]}${name.slice(shared)}`);
    previous = name;
    next = codePoint + 1;
  }
  return [JSON.stringify(runs), ...lines].join('\n');
}
