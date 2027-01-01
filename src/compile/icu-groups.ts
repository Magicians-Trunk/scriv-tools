/**
 * Which groups of an ICU pattern hold text at each place, for the two things JavaScript does another
 * way. A back reference to a group that holds no text fails in ICU, and matches nothing in
 * JavaScript. A group that repeats keeps its text in ICU until it matches again, and JavaScript
 * clears it at the start of each repeat, and takes no repeat that matches nothing (ICU, `rematch.cpp`,
 * `URX_BACKREF`, `URX_CTR_LOOP` and `URX_JMP_SAV_X`; ECMAScript, `RepeatMatcher`).
 */
import { UnreadablePattern } from './icu-cursor.ts';
import type { BackReference } from './icu-tokens.ts';

/** What the pattern reads as one thing, such as a character or a group: what it can do. */
interface Part {
  /** The groups in it, by ICU's numbers. */
  holds: ReadonlySet<number>;
  /** The groups in it that hold text each time it matches. */
  sets: ReadonlySet<number>;
  /** Whether it can match no text. */
  canBeEmpty: boolean;
  /** Whether it can match no text before it tries each way to match text. */
  emptyFirst: boolean;
  /** Whether it has more than one way to match: an alternative or a quantifier. */
  hasChoices: boolean;
  /** Whether it can match text of any length. */
  unbounded: boolean;
  /** What a look-behind of JavaScript cannot match as ICU does, in it. */
  notBehind?: string;
  /** Whether it is a look-ahead or a look-behind itself, which JavaScript takes no quantifier on. */
  isLook?: boolean;
  /** What it starts with: a `^` with the flag `m`, only tests that match no text, or more. */
  start: 'line' | 'tests' | 'more';
}

/** What a group of the pattern does with what it holds. */
export type GroupKind =
  | 'capture'
  | 'plain'
  | 'atomic'
  | 'ahead'
  | 'not-ahead'
  | 'behind'
  | 'not-behind';

/** A group while the reader is in it. */
interface OpenGroup {
  kind: GroupKind;
  /** The number of a capture. */
  number: number;
  /** The alternatives read, the last one still open. */
  alternatives: Part[][];
}

/** How often a quantifier repeats its part. */
export interface Repeat {
  /** The quantifier, as an error names it, such as `*`. */
  sign: string;
  least: number;
  most: number;
  /** `lazy` for `*?`, `possessive` for `*+`. */
  mode?: 'lazy' | 'possessive';
}

/** The groups that start `(?` and hold no number, by what follows the `(`. */
export const KINDS: Record<string, GroupKind | undefined> = {
  '?:': 'plain',
  '?=': 'ahead',
  '?!': 'not-ahead',
  '?<=': 'behind',
  '?<!': 'not-behind',
};

/** What each quantifier of one character repeats, from the least times to the most. */
const REPEATS: Record<string, [least: number, most: number]> = {
  '*': [0, Infinity],
  '+': [1, Infinity],
  '?': [0, 1],
};

/** How often a quantifier repeats, from its text and the character after it. */
export function repeatOf(sign: string, after: string | undefined): Repeat {
  const [least, most] = REPEATS[sign] ?? boundsOf(sign);
  const mode = after === '?' ? 'lazy' : after === '+' ? 'possessive' : undefined;
  return { sign, least, most, mode };
}

/** The bounds of `{n}`, `{n,}` or `{n,m}`. */
function boundsOf(sign: string): [least: number, most: number] {
  const [first, last = first] = sign.slice(1, -1).split(',');
  const [least, most] = [Number(first), last === '' ? Infinity : Number(last)];
  if (most < least) {
    throw new UnreadablePattern(`the bounds ${sign}, which end before they start`);
  }
  return [least, most];
}

const NONE: ReadonlySet<number> = new Set();

/** A test that matches no text, such as `\b`. */
const TEST: Part = {
  holds: NONE,
  sets: NONE,
  canBeEmpty: true,
  emptyFirst: false,
  hasChoices: false,
  unbounded: false,
  start: 'tests',
};

/** One character. */
const TEXT: Part = { ...TEST, canBeEmpty: false, start: 'more' };

const LOOKS_BEHIND: readonly GroupKind[] = ['behind', 'not-behind'];
const LOOKS: readonly GroupKind[] = ['ahead', 'not-ahead', ...LOOKS_BEHIND];
const ATOMIC_BEHIND = 'an atomic group in a look-behind';

const union = (sets: readonly ReadonlySet<number>[]): ReadonlySet<number> =>
  new Set(sets.flatMap((set) => [...set]));

/** Parts one after the other, as one part. */
const sequence = (parts: readonly Part[]): Part => ({
  ...joined(parts),
  start: parts.find(({ start }) => start !== 'tests')?.start ?? 'tests',
});

/** What parts hold together, in any order. */
const joined = (parts: readonly Part[]) => ({
  holds: union(parts.map(({ holds }) => holds)),
  sets: union(parts.map(({ sets }) => sets)),
  canBeEmpty: parts.every(({ canBeEmpty }) => canBeEmpty),
  emptyFirst: parts.some(({ emptyFirst }) => emptyFirst),
  hasChoices: parts.some(({ hasChoices }) => hasChoices),
  unbounded: parts.some(({ unbounded }) => unbounded),
  notBehind: parts.find(({ notBehind }) => notBehind)?.notBehind,
});

/** Alternatives, as one part. */
function choice(alternatives: readonly Part[]): Part {
  const both = joined(alternatives);
  return {
    ...both,
    sets: new Set(
      [...both.sets].filter((group) => alternatives.every(({ sets }) => sets.has(group))),
    ),
    canBeEmpty: alternatives.some(({ canBeEmpty }) => canBeEmpty),
    emptyFirst: both.emptyFirst || alternatives.slice(0, -1).some(({ canBeEmpty }) => canBeEmpty),
    hasChoices: both.hasChoices || alternatives.length > 1,
    start: alternatives.length > 1 ? 'more' : alternatives[0]!.start,
  };
}

/** Follows a pattern as its reader reads it, and tells which of its groups hold text. */
export class IcuGroups {
  /** The groups whose text JavaScript does not keep as ICU does, by ICU's numbers. */
  readonly lost = new Set<number>();
  private readonly open: OpenGroup[] = [{ kind: 'plain', number: 0, alternatives: [[]] }];
  private captures = 0;
  private readonly names = new Set<string>();

  /** Takes the name of a group. ICU takes each name once. */
  name(name: string): void {
    if (this.names.has(name)) {
      throw new UnreadablePattern(`a second group with the name ${name}`);
    }
    this.names.add(name);
  }

  /** Whether the reader is in a look-behind. */
  get looksBehind(): boolean {
    return this.open.some(({ kind }) => LOOKS_BEHIND.includes(kind));
  }

  /** The alternative that the reader is in. */
  private get here(): Part[] {
    return this.open.at(-1)!.alternatives.at(-1)!;
  }

  /** A test that matches no text. */
  test(): void {
    this.here.push(TEST);
  }

  /** One character, or a sequence such as `\X`, which is `unbounded`. */
  text(unbounded = false): void {
    this.here.push({ ...TEXT, unbounded });
  }

  /** A `^` with the flag `m`. */
  lineStart(): void {
    this.here.push({ ...TEST, start: 'line' });
  }

  /** Whether the whole pattern starts with a `^` with the flag `m`. */
  get startsLine(): boolean {
    return choice(this.open[0]!.alternatives.map(sequence)).start === 'line';
  }

  /**
   * A back reference.
   *
   * @returns How many groups start before it, and those that surely hold text there, as ICU keeps it.
   */
  reference(): Pick<BackReference, 'groups' | 'sure'> {
    const sure = this.open.map(({ alternatives }) => sequence(alternatives.at(-1)!).sets);
    this.here.push({ ...TEXT, canBeEmpty: true, notBehind: 'a back reference in a look-behind' });
    return {
      groups: this.captures,
      sure: new Set([...union(sure)].filter((group) => !this.lost.has(group))),
    };
  }

  /** The start of a group. */
  start(kind: GroupKind): void {
    this.captures += kind === 'capture' ? 1 : 0;
    this.open.push({ kind, number: this.captures, alternatives: [[]] });
  }

  /** The `|` before one more alternative. */
  alternative(): void {
    this.open.at(-1)!.alternatives.push([]);
  }

  /** The end of a group. */
  end(): void {
    const { kind, number, alternatives } = this.open.pop()!;
    const held = choice(alternatives.map(sequence));
    this.here.push(LOOKS.includes(kind) ? this.look(kind, held) : grouped(kind, number, held));
  }

  /** A look-ahead or a look-behind, which matches no text itself. */
  private look(kind: GroupKind, held: Part): Part {
    if (LOOKS_BEHIND.includes(kind)) {
      if (held.unbounded) {
        throw new UnreadablePattern('a look-behind with no longest match');
      }
      if (held.notBehind) {
        throw new UnreadablePattern(held.notBehind);
      }
      // ICU tries the shortest text first, and JavaScript matches from the end back.
      this.lose(held.hasChoices ? held.holds : NONE);
    }
    const sets = kind.startsWith('not-') ? NONE : held.sets;
    return { ...held, sets, canBeEmpty: true, emptyFirst: false, start: 'tests', isLook: true };
  }

  private lose(groups: ReadonlySet<number>): void {
    for (const group of groups) {
      this.lost.add(group);
    }
  }

  /** A quantifier, on the part before it. */
  repeat({ sign, least, most, mode }: Repeat): void {
    const part = this.here.pop()!;
    if (part.isLook) {
      throw new UnreadablePattern(`a ${sign} on a look-ahead or a look-behind`);
    }
    const loops = most > 1;
    // JavaScript takes no repeat that matches nothing, and looks for one that matches text.
    if (part.canBeEmpty && (part.emptyFirst || (loops && mode !== undefined)) && least !== most) {
      throw new UnreadablePattern(`a ${sign} on a group that can match nothing`);
    }
    if (loops) {
      const { holds, sets, canBeEmpty } = part;
      this.lose(canBeEmpty ? holds : new Set([...holds].filter((group) => !sets.has(group))));
    }
    this.here.push({
      ...part,
      start: least === 0 ? 'more' : part.start,
      sets: least === 0 ? NONE : part.sets,
      canBeEmpty: part.canBeEmpty || least === 0,
      emptyFirst: part.emptyFirst || (least === 0 && mode === 'lazy'),
      hasChoices: true,
      // ICU finds no longest match for `a??` in a look-behind either.
      unbounded: part.unbounded || most === Infinity || (sign === '?' && mode === 'lazy'),
      ...(mode === 'possessive' ? { notBehind: ATOMIC_BEHIND } : {}),
    });
  }
}

/** A group that matches what it holds. */
function grouped(kind: GroupKind, number: number, held: Part): Part {
  if (kind === 'atomic') {
    return { ...held, notBehind: ATOMIC_BEHIND };
  }
  const own = new Set(kind === 'capture' ? [number] : []);
  return { ...held, holds: union([held.holds, own]), sets: union([held.sets, own]) };
}
