/**
 * Where each change of a compiled file stands in its lines, beside the lines that the last commit's
 * compile wrote. So a caller can put the lines from before in the place of some changes, and keep the
 * others. Changes that share a line can't part, and neither can those of a file whose places are not sure.
 */
import { matches } from '../compare/diff.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { plainFile } from '../compile/plain-file.ts';
import type { NamedChange } from './changed-files.ts';
import { meet } from './setting-choices.ts';
import type { WaitingChanges } from './uncompile-changes.ts';

/** Some lines of a file that differ from those of the last commit's compile. */
interface Stretch {
  was: BlockPlace;
  now: BlockPlace;
  /** The key of each change that is in it. */
  keys: string[];
}

/** The lines of a file, on both sides. */
export interface FilePlaces {
  was: readonly string[];
  now: readonly string[];
  /** The stretches, in order. None where the places of the changes are not sure. */
  stretches?: Stretch[];
  /** Whether a tool after the compile wrote the file at the last commit too. */
  byTool?: boolean;
}

const linesOf = (text: string) => plainFile(text).split('\n');

/** The line that a character of a text is in, from 0. */
const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length - 1;

/** The lines of a text that a block of it stands in. A block can end in the line end of its last line. */
function linesIn(text: string, { start, end }: BlockPlace): BlockPlace {
  const words = text.slice(start, end).trimEnd().length;
  return { start: lineAt(text, start), end: lineAt(text, start + words) + 1 };
}

/** The lines of a text that the changes to it stand in, each with the key of its change. */
const linesByKey = (text: string, named: readonly NamedChange[], side: 'was' | 'now') =>
  named.flatMap(({ key, blocks }) =>
    blocks.flatMap((block) => {
      const place = block[side];
      return place === undefined ? [] : [{ key, lines: linesIn(text, place) }];
    }),
  );

/** Some lines of a text. */
type Lines = readonly string[];

/** Lines of a changed file that a change holds, by the change. */
type LinesByKey = ReturnType<typeof linesByKey>;

/** The lines with words that no change holds, by their places. */
const keptLines = (lines: Lines, changed: LinesByKey) =>
  lines.flatMap((line, at) =>
    line.trim() === '' || changed.some((each) => meet(each.lines, { start: at, end: at + 1 }))
      ? []
      : [at],
  );

/** The stretches between the lines that some lines of two texts share. */
function stretchesOf(was: Lines, now: Lines, from: { was: number; now: number }) {
  const found: Omit<Stretch, 'keys'>[] = [];
  let [a, b] = [0, 0];
  for (const match of [...matches(was, now), { a: was.length, b: now.length, length: 0 }]) {
    if (match.a > a || match.b > b) {
      found.push({
        was: { start: from.was + a, end: from.was + match.a },
        now: { start: from.now + b, end: from.now + match.b },
      });
    }
    [a, b] = [match.a + match.length, match.b + match.length];
  }
  return found;
}

/**
 * The stretches of a file. A line that no change holds is the same line on both sides, so the lines
 * between two of those only compare with each other. None where those lines differ.
 */
function stretchesBetween(was: Lines, now: Lines, before: LinesByKey, after: LinesByKey) {
  const [kept, stays] = [keptLines(was, before), keptLines(now, after)];
  const isSame = kept.length === stays.length && kept.every((at, n) => was[at] === now[stays[n]!]);
  if (!isSame) {
    return undefined;
  }
  let from = { was: 0, now: 0 };
  return [...kept, was.length].flatMap((at, n) => {
    const to = stays[n] ?? now.length;
    const between = stretchesOf(was.slice(from.was, at), now.slice(from.now, to), from);
    from = { was: at + 1, now: to + 1 };
    return between;
  });
}

/** The keys of the changes that have lines at a place. */
const keysAt = (all: LinesByKey, place: BlockPlace) =>
  all.filter(({ lines }) => meet(lines, place)).map(({ key }) => key);

/**
 * The places of the changes of a file.
 *
 * @param found - What the uncompile found.
 * @param file - The file's path now.
 * @param named - The changes of the file.
 */
export async function filePlaces(
  { from, set }: Pick<WaitingChanges, 'from' | 'set'>,
  file: string,
  named: readonly NamedChange[],
): Promise<FilePlaces> {
  const { input, models } = from;
  const first = set.moved.find(({ to }) => to === file)?.from ?? file;
  const committed = input.base?.(first);
  const now = linesOf((await input.read(file))!);
  const text = set.now.texts.get(file)!;
  // The changes stand in Write's text, which a tool can have changed after it.
  const wrote = models.written.get(first)!;
  if (committed !== undefined) {
    const isRewritten = plainFile(committed) !== plainFile(wrote);
    if (isRewritten || linesOf(text).length !== now.length) {
      return { was: linesOf(committed), now, byTool: isRewritten };
    }
  }
  const written = set.was.find(({ name }) => name === first)!.marked.text;
  const was = linesOf(written);
  const before = linesByKey(written, named, 'was');
  const after = linesByKey(text, named, 'now');
  const stretches = stretchesBetween(was, now, before, after)?.map((each) => ({
    ...each,
    keys: [...new Set([...keysAt(before, each.was), ...keysAt(after, each.now)])],
  }));
  const placed = new Set(stretches?.flatMap(({ keys }) => keys));
  return named.every(({ key }) => placed.has(key))
    ? { was, now, stretches }
    : { was: linesOf(committed ?? written), now };
}

/** The text of a file with the lines from before in the place of some changes, by their keys. */
export function textWithout(
  { was, now, stretches }: FilePlaces,
  leave: ReadonlySet<string>,
): string {
  if (stretches === undefined) {
    return was.join('\n');
  }
  const lines: string[] = [];
  let at = 0;
  for (const { was: before, now: after, keys } of stretches) {
    const isOut = keys.some((key) => leave.has(key));
    lines.push(
      ...now.slice(at, after.start),
      ...(isOut ? was.slice(before.start, before.end) : now.slice(after.start, after.end)),
    );
    at = after.end;
  }
  return [...lines, ...now.slice(at)].join('\n');
}
