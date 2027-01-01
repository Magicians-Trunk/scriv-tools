/**
 * How git pairs a file that went with a file that came as one renamed: by the same bytes first,
 * then by how alike their bytes are. This follows git's own rule, in `diffcore-rename.c` and
 * `diffcore-delta.c`: a file is renamed when enough of it came from the old one, which is at least
 * half by git's default.
 */
import { FULL_LIKENESS, LIKENESS, RENAME_LIMIT } from './moved-files-settings.ts';
import type { MovedFilesSettings } from './moved-files-settings.ts';

/** A file that only one side of a diff holds: its path, its bytes, their id and its git mode. */
export interface DiffSide {
  path: string;
  bytes: Uint8Array;
  oid: string;
  mode: number;
}

/**
 * A file that went and the file that came in its place. `renamePairs` gives paths from the top
 * of the repository, and `movedFiles` gives them under the folder it was asked about.
 */
export interface FileMove {
  /** The path of the file that went. */
  from: string;
  /** The path of the file that came in its place. */
  to: string;
}

/**
 * Files that went and files that came, all with the same bytes, where more than one went or came.
 * So the bytes don't tell which file moved where. The paths start where those of a `FileMove` do.
 */
export interface FileCopies {
  /** The ID that git gives their bytes. */
  oid: string;
  /** The paths of the files that went. */
  from: string[];
  /** The paths of the files that came. */
  to: string[];
}

/** A file that came and can be one of several files that went, where nothing tells which. */
export interface UnsureFile {
  /** The path of the file that came. */
  to: string;
  /** The paths of the files that went. */
  from: string[];
}

/** The modes git gives the entries of a tree. */
export const GIT_MODES = {
  file: 0o100_644,
  executable: 0o100_755,
  symlink: 0o120_000,
  gitlink: 0o160_000,
} as const;

/** The bits of a git mode that tell its kind, and the kind of a file, as `S_ISREG` reads them. */
const KIND_BITS = 0o170_000;
const FILE_KIND = 0o100_000;

/** Whether a mode is a file's, executable or not, as git's `S_ISREG` tells it. */
const isFile = (mode: number) => (mode & KIND_BITS) === FILE_KIND;

/** Git's full likeness score, which stands for 100%. */
export const MAX_SCORE = 60_000;
/** The likeness score of a percentage, as git's `parse_rename_score` reads one. */
const scoreOf = (percent: number) => (percent * MAX_SCORE) / FULL_LIKENESS;
/** Git's least likeness for two files of the same name: halfway from the threshold to 100%. */
const sameNameScore = (least: number) => least + Math.trunc((MAX_SCORE - least) / 2);
/** How many sources git keeps for each destination, the most alike first. */
const CANDIDATES = 4;
/** The prime git takes each span's hash modulo. */
const HASH_BASE = 107_927;
/** The longest span git hashes: a span ends at a line feed or at this many bytes. */
const SPAN = 64;
/** How far git looks for a NUL byte, which makes a file binary. */
const FIRST_FEW_BYTES = 8000;
/** How far git's span hash shifts each byte in, and how far the bits carry to the other half. */
const SHIFT = 7;
const CARRY = 25;
/** What git multiplies the second half of a span's hash by. */
const MIX = 0x61;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;

/** How many bytes of each span hash a file holds, as git's `hash_chars` counts them. */
function spanCounts(bytes: Uint8Array): Map<number, number> {
  const text = !bytes.subarray(0, FIRST_FEW_BYTES).includes(0);
  const counts = new Map<number, number>();
  let length = 0;
  let accum1 = 0;
  let accum2 = 0;
  const add = () => {
    const hash = ((accum1 + Math.imul(accum2, MIX)) >>> 0) % HASH_BASE;
    counts.set(hash, (counts.get(hash) ?? 0) + length);
    length = 0;
    accum1 = 0;
    accum2 = 0;
  };
  for (const [at, byte] of bytes.entries()) {
    // A text file's CR before an LF counts for nothing.
    if (text && byte === CARRIAGE_RETURN && bytes[at + 1] === LINE_FEED) {
      continue;
    }
    const old1 = accum1;
    accum1 = (((accum1 << SHIFT) ^ (accum2 >>> CARRY)) + byte) >>> 0;
    accum2 = ((accum2 << SHIFT) ^ (old1 >>> CARRY)) >>> 0;
    length += 1;
    if (length === SPAN || byte === LINE_FEED) {
      add();
    }
  }
  if (length > 0) {
    add();
  }
  return counts;
}

/**
 * How alike two files are, from 0 to `MAX_SCORE`, as git's `estimate_similarity` scores them: the
 * bytes of the new file that came from the old one, out of the larger file's size. Files whose
 * sizes differ too much for the threshold score 0, and so does any entry that is not a file, such
 * as a symbolic link.
 *
 * @param old - The old file.
 * @param file - The new file.
 * @param least - The threshold, as a score. Git's default without it.
 */
export function likeness(old: DiffSide, file: DiffSide, least = scoreOf(LIKENESS)): number {
  if (!isFile(old.mode) || !isFile(file.mode)) {
    return 0;
  }
  const { bytes: from } = old;
  const { bytes: to } = file;
  const max = Math.max(from.length, to.length);
  const delta = max - Math.min(from.length, to.length);
  if (max * (MAX_SCORE - least) < delta * MAX_SCORE || to.length === 0) {
    return 0;
  }
  const came = spanCounts(to);
  let copied = 0;
  for (const [hash, count] of spanCounts(from)) {
    copied += Math.min(count, came.get(hash) ?? 0);
  }
  return Math.trunc((copied * MAX_SCORE) / max);
}

/** A path's last part. */
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** One source scored for one destination, as git's `diff_score` holds it. */
interface Score {
  from: number;
  to: number;
  score: number;
  sameName: boolean;
}

/** Git's `score_compare`: the most alike first, then a pair of the same name. */
const better = (a: Score, b: Score) => b.score - a.score || Number(b.sameName) - Number(a.sameName);

/** What the pairing keeps track of: the sides and which of them have paired. */
interface Pairing {
  gone: readonly DiffSide[];
  came: readonly DiffSide[];
  /** The least likeness of a pair, as a score. */
  least: number;
  usedFrom: Set<number>;
  usedTo: Set<number>;
  pairs: { from: number; to: number }[];
}

/** Records a pair. */
function pair(state: Pairing, from: number, to: number): void {
  state.usedFrom.add(from);
  state.usedTo.add(to);
  state.pairs.push({ from, to });
}

/**
 * Git's `find_exact_renames`: each new file takes the first old one of its bytes, its name first.
 * Entries that are not both files pair only where their modes agree.
 */
function exactPairs(state: Pairing): void {
  for (const [to, file] of state.came.entries()) {
    const same = [...state.gone.entries()].filter(
      ([from, old]) =>
        !state.usedFrom.has(from) &&
        old.oid === file.oid &&
        ((isFile(old.mode) && isFile(file.mode)) || old.mode === file.mode),
    );
    const best = same.find(([, old]) => baseName(old.path) === baseName(file.path)) ?? same[0];
    if (best !== undefined) {
      pair(state, best[0], to);
    }
  }
}

/** The index of each side whose name no other side that is left shares. */
function uniqueNames(files: readonly DiffSide[], used: Set<number>): Map<string, number> {
  const names = new Map<string, number>();
  for (const [at, file] of files.entries()) {
    if (!used.has(at)) {
      const name = baseName(file.path);
      names.set(name, names.has(name) ? -1 : at);
    }
  }
  return names;
}

/** Git's `find_basename_matches`: an old and a new file of one name that no other has. */
function sameNamePairs(state: Pairing): void {
  const from = uniqueNames(state.gone, state.usedFrom);
  const to = uniqueNames(state.came, state.usedTo);
  for (const [name, old] of from) {
    const found = to.get(name);
    if (old === -1 || found === undefined || found === -1) {
      continue;
    }
    if (likeness(state.gone[old]!, state.came[found]!, state.least) >= sameNameScore(state.least)) {
      pair(state, old, found);
    }
  }
}

/**
 * Git's matrix of likeness: each new file keeps its four most alike old files, and the pairs go
 * in from the most alike down, each file once, while they reach the threshold.
 */
function likenessPairs(state: Pairing, limit: number): void {
  const from = [...state.gone.keys()].filter((at) => !state.usedFrom.has(at));
  const to = [...state.came.keys()].filter((at) => !state.usedTo.has(at));
  if (limit > 0 && from.length * to.length > limit * limit) {
    return;
  }
  const scores = to.flatMap((dst) => {
    const kept: Score[] = [];
    for (const src of from) {
      const old = state.gone[src]!;
      const file = state.came[dst]!;
      const score: Score = {
        from: src,
        to: dst,
        score: likeness(old, file, state.least),
        sameName: baseName(old.path) === baseName(file.path),
      };
      if (kept.length < CANDIDATES) {
        kept.push(score);
        continue;
      }
      const worst = kept.reduce((most, each, at) => (better(each, kept[most]!) > 0 ? at : most), 0);
      if (better(kept[worst]!, score) > 0) {
        kept[worst] = score;
      }
    }
    return kept;
  });
  for (const score of scores.toSorted(better)) {
    if (score.score < state.least) {
      break;
    }
    if (!state.usedTo.has(score.to) && !state.usedFrom.has(score.from)) {
      pair(state, score.from, score.to);
    }
  }
}

/**
 * The files that went and came with the same bytes, where more than one went or came. Entries that
 * are not both files are the same only where their modes agree.
 */
export function copiesIn(gone: readonly DiffSide[], came: readonly DiffSide[]): FileCopies[] {
  const byBytes = new Map<string, FileCopies>();
  const sameAs = ({ oid, mode }: DiffSide) => {
    const key = `${isFile(mode) ? GIT_MODES.file : mode} ${oid}`;
    const same = byBytes.get(key) ?? { oid, from: [], to: [] };
    byBytes.set(key, same);
    return same;
  };
  for (const side of gone) {
    sameAs(side).from.push(side.path);
  }
  for (const side of came) {
    sameAs(side).to.push(side.path);
  }
  return [...byBytes.values()].filter(
    ({ from, to }) => from.length > 0 && to.length > 0 && from.length + to.length > 2,
  );
}

/**
 * The renames that git finds among files that went and files that came: those with the same
 * bytes, then those of one name that are alike by the threshold and half of the rest, then the most
 * alike pairs that reach the threshold. Each file pairs once. A threshold of 100% pairs only files
 * with the same bytes, as git's `-M100%` does.
 *
 * @param gone - The files that went, in path order.
 * @param came - The files that came, in path order.
 * @param settings - The threshold in percent, and the rename limit. Git's defaults without them.
 * @returns Each rename, in the order of the files that went.
 */
export function renamePairs(
  gone: readonly DiffSide[],
  came: readonly DiffSide[],
  {
    likeness: percent = LIKENESS,
    limit = RENAME_LIMIT,
  }: Pick<MovedFilesSettings, 'likeness' | 'limit'> = {},
): FileMove[] {
  const least = scoreOf(percent);
  const state: Pairing = {
    gone,
    came,
    least,
    usedFrom: new Set(),
    usedTo: new Set(),
    pairs: [],
  };
  exactPairs(state);
  if (percent < FULL_LIKENESS) {
    sameNamePairs(state);
    likenessPairs(state, limit);
  }
  return state.pairs
    .toSorted((a, b) => a.from - b.from)
    .map(({ from, to }) => ({ from: gone[from]!.path, to: came[to]!.path }));
}
