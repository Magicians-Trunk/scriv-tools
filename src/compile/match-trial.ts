/**
 * A trial of a regular expression that counts its steps and stops at a limit. JavaScript cannot stop a
 * match that it started, so the trial goes the way that JavaScript goes: it tries each choice of the
 * pattern in order, keeps what each group matched, and goes back to the last choice where a part fails.
 */
import type { RegExpNode } from './regexp-tree.ts';

/** No match, as the end of one, and the place of a group that matched nothing so far. */
const NONE = -1;

/** The most UTF-16 units that one part of a pattern matches, looked for behind a place. */
const MOST_UNITS = 3;

/** A part of the pattern, and the part after it. */
type Op =
  | { kind: 'match' }
  | { kind: 'atom'; pattern: RegExp; looksBack: boolean; next: Op }
  | { kind: 'reference'; group: number; isBackward: boolean; next: Op }
  | { kind: 'choice'; options: Op[] }
  /** Keeps the place in a register: a side of a group. */
  | { kind: 'keep'; register: number; next: Op }
  /** Starts the turns of a repeat, whose count and last place are in two registers. */
  | { kind: 'start'; register: number; next: Op }
  | Repeat
  /** One more turn of a repeat, which a lazy one goes back to. */
  | { kind: 'turn'; of: Repeat }
  | { kind: 'look'; body: Op; isNegative: boolean; next: Op }
  | { kind: 'atomic'; body: Op; next: Op };

/** The place between two turns of a repeat. */
interface Repeat {
  kind: 'repeat';
  register: number;
  min: number;
  max: number;
  isLazy: boolean;
  /** The registers of the groups in the body, which each turn empties: the first, and past the last. */
  inside: [from: number, to: number];
  body: Op;
  next: Op;
}

/** A choice to go back to. */
interface Choice {
  op: Op;
  at: number;
  /** How many changes of the registers came before it. */
  changes: number;
}

/** The low half of a character of two units. */
const LOW_HALF = /[\uDC00-\uDFFF]/;

/**
 * Where the match of one part of a pattern starts that ends at a place, for a pattern that looks back.
 *
 * @param pattern - The part, as a sticky regular expression.
 * @param text - The text.
 * @param end - The place.
 * @returns The start. None where the part does not match there.
 */
export function startBehind(pattern: RegExp, text: string, end: number): number | undefined {
  for (let start = end - 1; start >= Math.max(0, end - MOST_UNITS); start -= 1) {
    // JavaScript moves a start in the middle of a character back to the start of the character.
    if (start === 0 || !LOW_HALF.test(text[start]!)) {
      pattern.lastIndex = start;
      if (pattern.test(text) && pattern.lastIndex === end) {
        return start;
      }
    }
  }
  return undefined;
}

/** The numbers of the groups in a part of a pattern. */
function groupsIn(node: RegExpNode): number[] {
  switch (node.kind) {
    case 'atom': {
      return [];
    }
    case 'sequence': {
      return node.parts.flatMap(groupsIn);
    }
    case 'choice': {
      return node.options.flatMap(groupsIn);
    }
    case 'group': {
      return [node.number, ...groupsIn(node.body)];
    }
    default: {
      return groupsIn(node.body);
    }
  }
}

/** The register of the start of a group. The one of its end comes after it. */
const registerOf = (group: number) => 2 * group;

/** One spelling of the letter cases of a character. */
const folded = (text: string) => text.toLowerCase().toUpperCase().toLowerCase();

/** Whether two texts are the same but for letter case, character by character. */
function isSameButCase(one: string, other: string): boolean {
  const others = Array.from(other);
  return Array.from(one).every((char, at) => folded(char) === folded(others[at] ?? ''));
}

/** Tries a regular expression on texts, and counts the steps. */
export class MatchTrial {
  private readonly start: Op;
  private readonly flags: string;
  private readonly registers: Int32Array;
  /** The first register that no part of the pattern has yet. */
  private free: number;
  /** Each change of a register, as the register and what it held before, to take back. */
  private readonly changes: number[] = [];
  private readonly choices: Choice[] = [];
  private text = '';
  /** The place of the text that the trial is at. */
  private at = 0;
  private steps = 0;
  private limit = 0;

  /**
   * @param tree - The pattern, as `regExpTree` gives it.
   * @param flags - Its flags, with none that moves its start.
   */
  constructor(tree: RegExpNode, flags: string) {
    this.flags = flags;
    this.free = registerOf(Math.max(0, ...groupsIn(tree)) + 1);
    this.start = this.write(tree, { kind: 'match' }, false);
    this.registers = new Int32Array(this.free);
  }

  /**
   * How many steps the search for every match in a text takes.
   *
   * @param text - The text.
   * @param limit - The most steps to take.
   * @returns The steps, or none where they are over the limit.
   */
  count(text: string, limit: number): number | undefined {
    this.text = text;
    this.steps = 0;
    this.limit = limit;
    for (let at = 0; at <= text.length && !this.isOver();) {
      this.registers.fill(NONE);
      this.changes.length = 0;
      this.choices.length = 0;
      this.at = at;
      at = Math.max(this.run(this.start), at + 1);
    }
    return this.isOver() ? undefined : this.steps;
  }

  /** Makes the parts of the pattern, from its end to its start. */
  private write(node: RegExpNode, next: Op, isBackward: boolean): Op {
    switch (node.kind) {
      case 'atom': {
        const { source, isAssertion, refersTo } = node;
        if (refersTo !== undefined) {
          return { kind: 'reference', group: refersTo, isBackward, next };
        }
        const pattern = new RegExp(source, `${this.flags}y`);
        return { kind: 'atom', pattern, looksBack: isBackward && !isAssertion, next };
      }
      case 'sequence': {
        const parts = isBackward ? node.parts.toReversed() : node.parts;
        return parts.reduceRight((after, part) => this.write(part, after, isBackward), next);
      }
      case 'choice': {
        const options = node.options.map((option) => this.write(option, next, isBackward));
        return { kind: 'choice', options };
      }
      case 'group': {
        const [first, last] = isBackward ? [1, 0] : [0, 1];
        const register = registerOf(node.number);
        const end: Op = { kind: 'keep', register: register + last, next };
        const body = this.write(node.body, end, isBackward);
        return { kind: 'keep', register: register + first, next: body };
      }
      case 'repeat': {
        return this.repeat(node, next, isBackward);
      }
      case 'atomic': {
        return {
          kind: 'atomic',
          body: this.write(node.body, { kind: 'match' }, isBackward),
          next,
        };
      }
      default: {
        const { isBehind, isNegative } = node;
        const body = this.write(node.body, { kind: 'match' }, isBehind);
        return { kind: 'look', body, isNegative, next };
      }
    }
  }

  /** A part that repeats, with two registers of its own: its count of turns, and where the last began. */
  private repeat(
    { body, min, max, isLazy }: Extract<RegExpNode, { kind: 'repeat' }>,
    next: Op,
    isBackward: boolean,
  ): Op {
    const register = this.free;
    this.free += 2;
    const groups = groupsIn(body);
    const inside: Repeat['inside'] =
      groups.length > 0 ? [registerOf(groups[0]!), registerOf(groups.at(-1)! + 1)] : [0, 0];
    const turns: Repeat = {
      kind: 'repeat',
      register,
      min,
      max,
      isLazy,
      inside,
      body: next,
      next,
    };
    turns.body = this.write(body, turns, isBackward);
    return { kind: 'start', register, next: turns };
  }

  /** Changes a register, so that a way back can take the change back. */
  private keep(register: number, value: number): void {
    this.changes.push(register, this.registers[register]!);
    this.registers[register] = value;
  }

  /** Takes back each change of a register but the first `kept` entries. */
  private takeBack(kept: number): void {
    while (this.changes.length > kept) {
      const held = this.changes.pop()!;
      this.registers[this.changes.pop()!] = held;
    }
  }

  /** Whether the trial took more steps than it may. Each part of the pattern then ends with no match. */
  private isOver(): boolean {
    return this.steps > this.limit;
  }

  private choose(op: Op): void {
    this.choices.push({ op, at: this.at, changes: this.changes.length });
  }

  /** Starts one more turn of a repeat, and gives its body. */
  private turn({ register, inside: [from, to], body }: Repeat): Op {
    this.keep(register, this.registers[register]! + 1);
    this.keep(register + 1, this.at);
    for (let side = from; side < to; side += 1) {
      this.keep(side, NONE);
    }
    return body;
  }

  /** The part after a turn of a repeat, or before its first one. None where the turn matched nothing. */
  private between(repeat: Repeat): Op | undefined {
    const { register, min, max, isLazy, next } = repeat;
    const turns = this.registers[register]!;
    if (turns > min && this.registers[register + 1] === this.at) {
      return undefined;
    }
    if (turns < min) {
      return this.turn(repeat);
    }
    if (turns >= max) {
      return next;
    }
    if (isLazy) {
      this.choose({ kind: 'turn', of: repeat });
      return next;
    }
    this.choose(next);
    return this.turn(repeat);
  }

  /** Goes past what an atom matches at the place. */
  private isPastAtom({ pattern, looksBack }: Extract<Op, { kind: 'atom' }>): boolean {
    const { text, at } = this;
    if (!looksBack) {
      pattern.lastIndex = at;
      const isMatch = pattern.test(text);
      this.at = isMatch ? pattern.lastIndex : at;
      return isMatch;
    }
    const start = startBehind(pattern, text, at);
    this.at = start ?? at;
    return start !== undefined;
  }

  /** Goes past the text of a group again. A group that matched nothing so far is no text. */
  private isPastReference({ group, isBackward }: Extract<Op, { kind: 'reference' }>): boolean {
    const start = this.registers[registerOf(group)]!;
    const end = this.registers[registerOf(group) + 1]!;
    if (start === NONE || end === NONE) {
      return true;
    }
    const { text, at } = this;
    const from = isBackward ? at - (end - start) : at;
    this.steps += end - start;
    const held = text.slice(start, end);
    const isMatch =
      from >= 0 &&
      (text.startsWith(held, from) ||
        (this.flags.includes('i') && isSameButCase(held, text.slice(from, from + end - start))));
    if (isMatch) {
      this.at = isBackward ? from : from + end - start;
    }
    return isMatch;
  }

  /** Tries one part at the place, and gives the part after it. None where the part does not match. */
  private past(op: Exclude<Op, { kind: 'match' }>): Op | undefined {
    switch (op.kind) {
      case 'atom': {
        return this.isPastAtom(op) ? op.next : undefined;
      }
      case 'reference': {
        return this.isPastReference(op) ? op.next : undefined;
      }
      case 'choice': {
        for (const option of op.options.slice(1).toReversed()) {
          this.choose(option);
        }
        return op.options[0];
      }
      case 'keep': {
        this.keep(op.register, this.at);
        return op.next;
      }
      case 'start': {
        this.keep(op.register, 0);
        this.keep(op.register + 1, NONE);
        return op.next;
      }
      case 'repeat': {
        return this.between(op);
      }
      case 'turn': {
        return this.turn(op.of);
      }
      case 'look': {
        const [from, kept] = [this.at, this.changes.length];
        const isMet = (this.run(op.body) === NONE) === op.isNegative;
        this.at = from;
        if (op.isNegative) {
          this.takeBack(kept);
        }
        return isMet ? op.next : undefined;
      }
      default: {
        const from = this.at;
        const end = this.run(op.body);
        // JavaScript has no such group, so its pattern matches the text of the group a second time.
        this.steps += Math.abs(end - from);
        return end === NONE ? undefined : op.next;
      }
    }
  }

  /**
   * Matches a part of the pattern from the place, up to its end.
   *
   * @returns Where the match ends, or `NONE`.
   */
  private run(start: Op): number {
    const base = this.choices.length;
    let op = start;
    while (!this.isOver()) {
      this.steps += 1;
      if (op.kind === 'match') {
        this.choices.length = base;
        return this.at;
      }
      const next = this.past(op);
      if (next !== undefined) {
        op = next;
      } else {
        if (this.choices.length === base) {
          return NONE;
        }
        const choice = this.choices.pop()!;
        this.takeBack(choice.changes);
        this.at = choice.at;
        op = choice.op;
      }
    }
    return NONE;
  }
}
