/**
 * A three-way merge of `Files/Data/docs.checksum` by each file's key. A save changes only the lines
 * of the files it wrote, so sides that wrote different documents never conflict. Where both sides
 * changed a page's RTF, git merges the page with `version merge-page`, so neither side's checksum
 * is the merged page's: the line takes the merged page's checksum.
 */
import { PAGE_FILES } from '../project/document-checksums.ts';
import { layChecksums, readChecksums } from '../project/search-index.ts';
import type { Checksums } from '../project/search-index.ts';
import { pick } from './value-compare.ts';
import type { ValueConflict } from './value-compare.ts';

/** Whether a checksum's key, `<id>/<file>`, names a page's RTF. */
const isPage = (key: string) => PAGE_FILES.some((file) => key.endsWith(`/${file}`));

/** Whether both sides changed a checksum, each its own way. */
const bothChanged = (was?: string, mine?: string, other?: string) =>
  mine !== undefined && other !== undefined && mine !== other && was !== mine && was !== other;

/**
 * The key of each page's RTF whose checksum both sides changed, each its own way: the pages that
 * the page merge driver merges.
 *
 * @param base - The text of the version both sides came from.
 * @param ours - The text of our version.
 * @param theirs - The text of their version.
 * @returns The keys, as ours lists them, then theirs.
 */
export function pagesBothChanged(base: string, ours: string, theirs: string): string[] {
  const [was, mine, other] = [readChecksums(base), readChecksums(ours), readChecksums(theirs)];
  return [...new Set([...mine.keys(), ...other.keys()])].filter(
    (key) => isPage(key) && bothChanged(was.get(key), mine.get(key), other.get(key)),
  );
}

/**
 * Merges three `Files/Data/docs.checksum` files' text, as a merge driver gets them, into the file
 * to write: each file's checksum from the side that changed it, laid over ours. A line that both
 * sides changed, each its own way, stays as ours has it, and conflicts, but for a page's RTF whose
 * merged checksum `pages` gives.
 *
 * @param base - The text of the version both sides came from.
 * @param ours - The text of our version.
 * @param theirs - The text of their version.
 * @param pages - The checksum of each merged page's RTF, by its key. None by default.
 * @returns The merged file's text, and the checksums both sides changed, each its own way, which
 *   stay as ours has them.
 */
export function mergeChecksumsText(
  base: string,
  ours: string,
  theirs: string,
  pages: ReadonlyMap<string, string> = new Map(),
) {
  const [was, mine, other] = [readChecksums(base), readChecksums(ours), readChecksums(theirs)];
  const conflicts: ValueConflict[] = [];
  const merged: Checksums = new Map();
  for (const key of new Set([...mine.keys(), ...other.keys(), ...was.keys()])) {
    const sides = [was.get(key), mine.get(key), other.get(key)] as const;
    const sum = pages.get(key) ?? pick(...sides, ['checksums', key], conflicts);
    if (sum !== undefined) {
      merged.set(key, sum);
    }
  }
  return {
    /** The merged file's text. */
    text: layChecksums(ours, merged),
    /** The checksums both sides changed, each its own way. */
    conflicts,
  };
}
