/**
 * What an uncompile reads where the person leaves some changes out: each file with the text of the last
 * commit in the place of those changes. So the project keeps what it has there, and the change still
 * shows as a difference after.
 */
import * as path from 'pathe';
import { filePlaces, textWithout } from './file-places.ts';
import { namedChanges } from './changed-files.ts';
import type { UncompileRead } from './read-uncompile.ts';
import type { WaitingChanges } from './uncompile-changes.ts';

/** The key of what a file does as a whole: it moved, it is new, or it went. */
export const fileKey = (output: string, file: string): string =>
  JSON.stringify([path.relative(output, file)]);

/**
 * What the uncompile reads without some changes.
 *
 * @param read - What `readUncompile` read.
 * @param found - The changes of it, with the picked fixes.
 * @param leave - The keys of the changes to leave out. A file that moved and is left out leaves its
 *   changes out too.
 */
export async function readLeaving(
  read: UncompileRead,
  found: Pick<WaitingChanges, 'from' | 'set' | 'fixes' | 'report'>,
  leave: ReadonlySet<string>,
): Promise<UncompileRead> {
  const { input, given, models } = read;
  const isLeft = (file: string) => leave.has(fileKey(given.output, file));
  const last = (file: string) => input.base?.(file) ?? models.written.get(file);
  const texts = new Map<string, string | undefined>();
  const leftTexts = new Map<string, string>();
  const { moved, newFiles, gone } = found.report;
  const hidden: string[] = [];
  for (const { file, from } of moved.filter((each) => isLeft(each.file))) {
    texts.set(from!, last(from!));
    leftTexts.set(from!, (await input.read(file))!);
    hidden.push(file);
  }
  for (const { file } of gone.filter((each) => isLeft(each.file))) {
    texts.set(file, last(file));
  }
  hidden.push(...newFiles.filter((each) => isLeft(each.file)).map(({ file }) => file));
  const named = namedChanges(found).filter(({ change }) => !hidden.includes(change.file));
  for (const [file, changes] of Map.groupBy(named, ({ change }) => change.file)) {
    if (changes.some(({ key }) => leave.has(key))) {
      texts.set(file, textWithout(await filePlaces(found, file, changes), leave));
      leftTexts.set(file, (await input.read(file))!);
    }
  }
  return {
    ...read,
    input: {
      ...input,
      read: async (file) => (texts.has(file) ? texts.get(file) : await input.read(file)),
      moved: input.moved.filter(({ to }) => !hidden.includes(to)),
      made: [...input.made, ...hidden],
      leftTexts,
    },
  };
}
