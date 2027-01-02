/**
 * How the blocks of a compiled text and of a changed copy of it pair, where the copy's blocks
 * don't read as the compiled ones did: by their kind, and a heading by the title it holds.
 */
import type { RootContent } from 'mdast';
import type { AlignedLine } from '../compare/align.ts';

/** What a block must match to pair with one of its kind: its type, and a heading's level. */
function kindOf(node: RootContent): string {
  return node.type === 'heading' ? `${node.type}${node.depth}` : node.type;
}

/**
 * The blocks of both texts, and whether a block that came holds the title that the compile wrote
 * in a block that was, as the compile writes that title at the place of the block that came.
 */
export interface Blocks {
  was: readonly RootContent[];
  now: readonly RootContent[];
  /** The blocks that were whose title the compile wrote, by their indexes. */
  titled: ReadonlySet<number>;
  /** The title that the compile wrote in a block that was. */
  titleOf: (was: number) => string;
  holdsTitle: (was: number, now: number) => boolean;
  /** The blocks that went and came whose pairing can't be told, by their indexes. */
  unsure: { was: Set<number>; now: Set<number> };
  /** Whether a heading pairs only with one that holds its title: the first pass. */
  first: boolean;
}

/** Marks a heading that went and the headings that came, whose pairing can't be told. */
function markUnsure({ unsure }: Blocks, was: readonly number[], now: readonly number[]): void {
  was.forEach((index) => unsure.was.add(index));
  now.forEach((index) => unsure.now.add(index));
}

/**
 * A run of blocks that went or came, between two that read the same, with each block that went
 * paired with a block of its kind and level that came. A heading with a title pairs with the next
 * one that holds the title the compile wrote in it, so one that a new section before it renumbers
 * keeps its title. Where more than one heading that came holds its
 * title, or where a heading that came holds the titles of more than one, the pairing can't be
 * told. A heading with a title that no heading that came holds goes, in the first pass, after the
 * blocks that came. In the second, it pairs with a heading of its kind that came and that holds no
 * title, such as a renamed title, only where that is the one pairing the run allows. Any other
 * block pairs with the next block of its kind.
 */
function pairedRun(run: readonly AlignedLine[], blocks: Blocks): AlignedLine[] {
  const { was, now, titled, holdsTitle, first } = blocks;
  const lines: AlignedLine[] = [];
  const gone: AlignedLine[] = [];
  const went = run.flatMap((line) => (line.was === undefined ? [] : [line.was]));
  let came = run.flatMap((line) => (line.was === undefined ? [line.now!] : []));
  const sameKind = (old: number, index: number) => kindOf(now[index]!) === kindOf(was[old]!);
  const holdersOf = (old: number, among: readonly number[]) =>
    titled.has(old) ? among.filter((index) => sameKind(old, index) && holdsTitle(old, index)) : [];
  const heldBy = new Map(
    came.map((index) => [index, went.filter((old) => holdersOf(old, [index]).length > 0)]),
  );
  for (const [index, olds] of heldBy) {
    if (olds.length > 1) {
      markUnsure(blocks, olds, [index]);
    }
  }
  const unheld = went.filter((old) => titled.has(old) && holdersOf(old, came).length === 0);
  for (const old of went) {
    const holders = holdersOf(old, came);
    if (holders.length > 1) {
      markUnsure(blocks, [old], holders);
    }
    let match: number;
    if (unheld.includes(old)) {
      if (first) {
        gone.push({ was: old });
        continue;
      }
      const open = came.filter((index) => sameKind(old, index) && heldBy.get(index)!.length === 0);
      const rivals = unheld.filter((other) => kindOf(was[other]!) === kindOf(was[old]!));
      if (open.length > 1 || (open.length === 1 && rivals.length > 1)) {
        markUnsure(blocks, [old], open);
        lines.push({ was: old });
        continue;
      }
      match = open.length === 0 ? -1 : came.indexOf(open[0]!);
    } else {
      match =
        holders.length === 0
          ? came.findIndex((index) => sameKind(old, index))
          : came.indexOf(holders[0]!);
    }
    if (match === -1) {
      lines.push({ was: old });
      continue;
    }
    lines.push(...came.slice(0, match).map((index) => ({ now: index })), {
      was: old,
      now: came[match]!,
    });
    came = came.slice(match + 1);
  }
  return [...lines, ...came.map((index) => ({ now: index })), ...gone];
}

/**
 * Marks as unsure each heading with a title that stays, paired with a heading of its kind, where a
 * heading of its kind with the same title went beside it, with only blocks that went between them.
 * The heading that stays can be either item's, as the compile writes the same text for both.
 */
function sameTitles(lines: readonly AlignedLine[], blocks: Blocks): void {
  const { was, now, titled, titleOf } = blocks;
  const kept = new Map(
    lines.flatMap(({ was: old, now: index }) =>
      old === undefined || index === undefined ? [] : [[old, index] as const],
    ),
  );
  for (const [old, index] of kept) {
    if (!titled.has(old) || kindOf(was[old]!) !== kindOf(now[index]!)) {
      continue;
    }
    const between = (other: number) =>
      Array.from({ length: Math.abs(other - old) - 1 }, (_, at) => Math.min(old, other) + at + 1);
    const twins = [...titled].filter(
      (other) =>
        !kept.has(other) &&
        kindOf(was[other]!) === kindOf(was[old]!) &&
        titleOf(other) === titleOf(old) &&
        between(other).every((at) => !kept.has(at)),
    );
    if (twins.length > 0) {
      markUnsure(blocks, [old, ...twins], [index]);
    }
  }
}

/**
 * The lined-up blocks, with the blocks of each run that went or came paired by their kind. A
 * heading lined up with one of its level that doesn't hold the title the compile wrote in it joins
 * the run, so that it pairs with the heading that holds its title, if one came. One lined up with
 * a heading of another level stays, as a change to the layout's hashes. A heading that stays where
 * one with its title went beside it can't be told from that one.
 *
 * @param parts - The lined-up blocks, in the parts of the text that a break between two sections ends.
 *   No block of one part pairs with one of another.
 * @returns The blocks of each part.
 */
export function pairedByKind(
  parts: readonly (readonly AlignedLine[])[],
  blocks: Blocks,
): AlignedLine[][] {
  const paired = parts.map((lines) => pairedPart(lines, blocks));
  sameTitles(paired.flat(), blocks);
  return paired;
}

/** The lined-up blocks of one part of the text, as `pairedByKind` pairs them. */
function pairedPart(lines: readonly AlignedLine[], blocks: Blocks): AlignedLine[] {
  const { was, now, titled, holdsTitle } = blocks;
  const paired: AlignedLine[] = [];
  let run: AlignedLine[] = [];
  for (const line of lines) {
    if (line.was === undefined || line.now === undefined) {
      run.push(line);
      continue;
    }
    const level = kindOf(was[line.was]!) === kindOf(now[line.now]!);
    if (titled.has(line.was) && level && !holdsTitle(line.was, line.now)) {
      run.push({ was: line.was }, { now: line.now });
      continue;
    }
    paired.push(...pairedRun(run, blocks), line);
    run = [];
  }
  return [...paired, ...pairedRun(run, blocks)];
}

/** For each lined-up pair of blocks, the old block of the first pair from it on that has one. */
export function oldFrom(lines: readonly AlignedLine[]): (number | undefined)[] {
  const found: (number | undefined)[] = [];
  let next: number | undefined;
  for (const { was } of lines.toReversed()) {
    next = was ?? next;
    found.push(next);
  }
  return found.toReversed();
}
