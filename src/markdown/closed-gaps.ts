/**
 * The empty lines between two lines of a compiled file that the file no longer has. Such a line is an
 * empty paragraph of an item, or text of a layout or of the format.
 */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { Form } from './block-forms.ts';

/** What stands between two blocks where the compiled file has no such place. */
export const GAP = '\n\n';

/** The blocks of the compiled file and of the file, and which are the same. */
export interface Pieces {
  was: readonly Form[];
  now: readonly Form[];
  /** The places of each block that both have. */
  pairs: readonly [number, number][];
  /** The blocks of the file that an item holds which the compile leaves out. */
  dropped: ReadonlySet<Form>;
  /** Whether an empty line between two paragraphs is one of its own. */
  keepsReturns: boolean;
}

/** Whether an empty line of the compiled file between two lines is not in the file. */
export const isClosed = (own: string, between: string) =>
  own.includes(GAP) && !between.includes(GAP);

/** Whether an empty line went between two lines that the file has as they were. */
export function closesGap(
  { compiled, file }: { compiled: string; file: string },
  { was, now, pairs }: Pick<Pieces, 'was' | 'now' | 'pairs'>,
): boolean {
  return pairs.slice(1).some(([i, j], at) => {
    const [above, over] = pairs[at]!;
    const [one, next] = [was[above]!, was[i]!];
    const [first, second] = [now[over]!, now[j]!];
    return (
      i === above + 1 &&
      j === over + 1 &&
      first.isLine &&
      second.isLine &&
      isClosed(compiled.slice(one.end, next.start), file.slice(first.end, second.start))
    );
  });
}

/**
 * The first line of the file that stands right beside text of a layout or of the format, where the
 * compile sets the two apart. The project would take that text in as an item's, and write it twice.
 */
export function besideLayout(
  { compiled, file }: { compiled: string; file: string },
  { was, now, pairs }: Pick<Pieces, 'was' | 'now' | 'pairs'>,
  isLayouts: (place: BlockPlace) => boolean,
): Form | undefined {
  const closes = (i: number, j: number) =>
    i > 0 &&
    j > 0 &&
    i < was.length &&
    j < now.length &&
    now[j - 1]!.isLine &&
    now[j]!.isLine &&
    isClosed(
      compiled.slice(was[i - 1]!.end, was[i]!.start),
      file.slice(now[j - 1]!.end, now[j]!.start),
    );
  const found = pairs.find(
    ([i, j]) => isLayouts(was[i]!) && (closes(i, j) || closes(i + 1, j + 1)),
  );
  return found && now[found[1]];
}
