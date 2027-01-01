/**
 * How many steps a regular expression takes to find each of its matches in a text. JavaScript cannot
 * stop a match that it started, so a pattern such as `(a+)+$` can hold a program up for ever. This
 * counts the steps first. JavaScript goes back over each choice of a pattern, but what comes after one
 * place of the pattern at one place of the text is always the same. So the count keeps it, and takes
 * time by the length of the text alone. What comes after a reference to a group depends on what the
 * group matched too, so a trial counts such a pattern (see: `MatchTrial`).
 */
import { mostOf, startsOf } from './match-bound.ts';
import type { Runs, Starts } from './match-bound.ts';
import { MatchTrial, startBehind } from './match-trial.ts';
import { regExpTree } from './regexp-tree.ts';
import type { RegExpNode } from './regexp-tree.ts';

/** The most times that the count writes a part out that can repeat. A part that can repeat more has no end. */
const MOST_COPIES = 8;

/** The most states of a pattern that the count takes. */
const MOST_STATES = 4000;

/** The most outcomes that the count keeps: one for each state at each place of a text. */
const MOST_OUTCOMES = 20_000_000;

/** The most steps that a trial takes for each place of a text, before the count of every outcome. */
const TRIES_FIRST = 32;

/** The most steps that a trial takes where the count cannot keep every outcome, about a second. */
const MOST_TRIES = 50_000_000;

/** How long a step of a trial takes, in steps of a search. */
const TRY_COST = 15;

/** How long the count of one outcome takes, in steps of a search. */
const OUTCOME_COST = 60;

/** No match, as the end of one. */
const NONE = -1;

/** The states of a pattern, and which way each reads the text. */
interface Program {
  states: State[];
  start: State;
  isBackward: boolean;
}

/** A place of a pattern: what it tries there, and the place after it. */
type State = { index: number } & (
  | { kind: 'match' }
  | { kind: 'atom'; pattern: RegExp; isAssertion: boolean; next: State }
  | { kind: 'split'; first: State; second: State; isLoop: boolean }
  | { kind: 'look'; body: Program; isNegative: boolean; next: State }
  | { kind: 'atomic'; body: Program; next: State }
);

/** A place where the pattern tries one way, and then another. */
type Split = Extract<State, { kind: 'split' }>;

/** A state with no number yet. */
type NewState = State extends infer Each
  ? Each extends State
    ? Omit<Each, 'index'>
    : never
  : never;

/** How many states a part of a pattern takes, as `ProgramWriter` writes it. */
function statesOf(node: RegExpNode): number {
  switch (node.kind) {
    case 'atom': {
      return 1;
    }
    case 'group': {
      return statesOf(node.body);
    }
    case 'sequence': {
      return node.parts.reduce((count, part) => count + statesOf(part), 0);
    }
    case 'choice': {
      return node.options.reduce((count, option) => count + statesOf(option) + 1, 0);
    }
    case 'repeat': {
      const { min, max } = node;
      const copies = max - min > MOST_COPIES ? min + 1 : max;
      return copies * (statesOf(node.body) + 1);
    }
    default: {
      return statesOf(node.body) + 2;
    }
  }
}

/** Makes the states of a pattern, from its end to its start. */
class ProgramWriter {
  private readonly flags: string;

  constructor(flags: string) {
    this.flags = flags;
  }

  program(node: RegExpNode, isBackward: boolean): Program {
    const states: State[] = [];
    const start = this.write(node, this.add(states, { kind: 'match' }), states, isBackward);
    return { states, start, isBackward };
  }

  private add(states: State[], state: NewState): State {
    const added: State = { ...state, index: states.length };
    states.push(added);
    return added;
  }

  private write(node: RegExpNode, next: State, states: State[], isBackward: boolean): State {
    switch (node.kind) {
      case 'atom': {
        const { source, isAssertion } = node;
        const pattern = new RegExp(source, `${this.flags}y`);
        return this.add(states, { kind: 'atom', pattern, isAssertion, next });
      }
      case 'group': {
        return this.write(node.body, next, states, isBackward);
      }
      case 'sequence': {
        const parts = isBackward ? node.parts.toReversed() : node.parts;
        return parts.reduceRight(
          (after: State, part) => this.write(part, after, states, isBackward),
          next,
        );
      }
      case 'choice': {
        const options = node.options.map((option) => this.write(option, next, states, isBackward));
        return options.reduceRight((second, first) =>
          this.add(states, { kind: 'split', first, second, isLoop: false }),
        );
      }
      case 'repeat': {
        return this.repeat(node, next, states, isBackward);
      }
      case 'atomic': {
        const body = this.program(node.body, isBackward);
        return this.add(states, { kind: 'atomic', body, next });
      }
      default: {
        const body = this.program(node.body, node.isBehind);
        return this.add(states, { kind: 'look', body, isNegative: node.isNegative, next });
      }
    }
  }

  /** A part that repeats: each time that it must, then each time that it can. */
  private repeat(
    { body, min, max, isLazy }: Extract<RegExpNode, { kind: 'repeat' }>,
    next: State,
    states: State[],
    isBackward: boolean,
  ): State {
    const order = (again: State, leave: State) =>
      isLazy ? { first: leave, second: again } : { first: again, second: leave };
    let start = next;
    if (max - min > MOST_COPIES) {
      const { length: index } = states;
      const loop: Split = { index, kind: 'split', first: next, second: next, isLoop: true };
      states.push(loop);
      Object.assign(loop, order(this.write(body, loop, states, isBackward), next));
      start = loop;
    } else {
      for (let copy = min; copy < max; copy += 1) {
        const again = this.write(body, start, states, isBackward);
        start = this.add(states, { kind: 'split', ...order(again, next), isLoop: false });
      }
    }
    for (let copy = 0; copy < min; copy += 1) {
      start = this.write(body, start, states, isBackward);
    }
    return start;
  }
}

/** What the search from each place of the text comes to, for one state. */
interface Column {
  /** How many steps it takes. */
  steps: Float64Array;
  /** Where its match ends, or `NONE`. */
  ends: Int32Array;
}

/** What a search comes to. */
interface Outcome {
  steps: number;
  end: number;
}

/** The outcomes of each state of a program, at each place of a text. */
class ProgramSteps {
  private readonly columns: Column[];
  private readonly bodies = new Map<Program, ProgramSteps>();
  /** The loops that the search is in at this place, which a turn with no character ends. */
  private readonly open: State[] = [];
  /** The outermost open loop that the search came back to, by its place in `open`. */
  private reached = Infinity;
  private readonly done: Uint8Array;

  private readonly program: Program;
  private readonly text: string;

  constructor(program: Program, text: string) {
    this.program = program;
    this.text = text;
    const { states, isBackward } = program;
    const places = text.length + 1;
    this.columns = states.map(() => ({
      steps: new Float64Array(places),
      ends: new Int32Array(places),
    }));
    this.done = new Uint8Array(states.length);
    for (const state of states) {
      if (state.kind === 'look' || state.kind === 'atomic') {
        this.bodies.set(state.body, new ProgramSteps(state.body, text));
      }
    }
    for (let place = 0; place < places; place += 1) {
      this.done.fill(0);
      const at = isBackward ? place : text.length - place;
      for (const state of states) {
        this.search(state, at);
      }
    }
  }

  /** What the search from a place comes to, for the whole program. */
  from(at: number): Outcome {
    return this.held(this.program.start, at);
  }

  private held({ index }: State, at: number): Outcome {
    const { steps, ends } = this.columns[index]!;
    return { steps: steps[at]!, end: ends[at]! };
  }

  /** The outcome of a state at the place that the search is at. */
  private search(state: State, at: number): Outcome {
    if (this.done[state.index]) {
      return this.held(state, at);
    }
    const loop = this.open.indexOf(state);
    if (loop !== NONE) {
      this.reached = Math.min(this.reached, loop);
      return { steps: 1, end: NONE };
    }
    const outer = this.reached;
    this.reached = Infinity;
    const isLoop = state.kind === 'split' && state.isLoop;
    const depth = this.open.length;
    if (isLoop) {
      this.open.push(state);
    }
    const { steps, end } = this.outcome(state, at);
    if (isLoop) {
      this.open.pop();
    }
    // An outcome that a loop outside this state cut short holds only inside that loop.
    if (this.reached >= depth) {
      this.done[state.index] = 1;
      const column = this.columns[state.index]!;
      column.steps[at] = steps;
      column.ends[at] = end;
      this.reached = outer;
    } else {
      this.reached = Math.min(outer, this.reached);
    }
    return { steps, end };
  }

  private outcome(state: State, at: number): Outcome {
    switch (state.kind) {
      case 'match': {
        return { steps: 1, end: at };
      }
      case 'split': {
        const first = this.search(state.first, at);
        if (first.end !== NONE) {
          return { steps: first.steps + 1, end: first.end };
        }
        const second = this.search(state.second, at);
        return { steps: first.steps + second.steps + 1, end: second.end };
      }
      case 'atom': {
        return this.after(1, this.pastAtom(state, at), state.next, at);
      }
      case 'look': {
        const { steps, end } = this.bodies.get(state.body)!.from(at);
        const isMet = (end === NONE) === state.isNegative;
        return this.after(steps, isMet ? at : NONE, state.next, at);
      }
      default: {
        const { steps, end } = this.bodies.get(state.body)!.from(at);
        return this.after(steps, end, state.next, at);
      }
    }
  }

  /** The outcome of a part that took `steps` and led to `place`, and of what comes after it. */
  private after(steps: number, place: number, next: State, at: number): Outcome {
    if (place === NONE) {
      return { steps, end: NONE };
    }
    const rest = place === at ? this.search(next, at) : this.held(next, place);
    return { steps: steps + rest.steps, end: rest.end };
  }

  /** The place past what an atom matches from a place, or `NONE`. */
  private pastAtom({ pattern, isAssertion }: Extract<State, { kind: 'atom' }>, at: number): number {
    if (isAssertion || !this.program.isBackward) {
      pattern.lastIndex = at;
      return pattern.test(this.text) ? pattern.lastIndex : NONE;
    }
    return startBehind(pattern, this.text, at) ?? NONE;
  }
}

/** Whether a part of a pattern refers to what a group matched. */
function refers(node: RegExpNode): boolean {
  switch (node.kind) {
    case 'atom': {
      return node.refersTo !== undefined;
    }
    case 'sequence': {
      return node.parts.some(refers);
    }
    case 'choice': {
      return node.options.some(refers);
    }
    default: {
      return refers(node.body);
    }
  }
}

/** Counts the steps of the matches of one regular expression. */
export class MatchSteps {
  private readonly tree: RegExpNode;
  /** The flags of the pattern, with none that moves its start. */
  readonly flags: string;
  private readonly states: number;
  private readonly starts: Starts;
  private program: Program | undefined;
  private trial: MatchTrial | undefined;

  /**
   * @param pattern - A global regular expression with the flag `v`.
   */
  constructor({ source, flags }: RegExp) {
    this.tree = regExpTree(source);
    this.states = statesOf(this.tree);
    this.starts = startsOf(this.tree);
    this.flags = flags.replaceAll(/[dgy]/g, '');
  }

  /**
   * A number that the steps of the search for every match in a text never pass, from the lengths of the
   * runs of the text that the pattern repeats. It takes no longer than the search of a plain text.
   *
   * @param runs - What the text has, for the flags of the pattern.
   * @returns The number. `Infinity` where the runs do not tell.
   */
  atMost(runs: Runs): number {
    const places = runs.text.length + 1;
    const { sources, isPast, tried } = this.starts;
    const stepsOf = (node: RegExpNode) => mostOf(node, runs, undefined).steps;
    const begun = isPast ? places : runs.count(sources);
    const before = tried.reduce((steps, node) => steps + stepsOf(node), 1);
    // A pattern with no end of ways through it still takes nothing where no match can start.
    return places * before + (begun === 0 ? 0 : begun * stepsOf(this.tree));
  }

  /**
   * Counts the steps that the search for every match in a text takes.
   *
   * @param text - The text.
   * @param limit - The most steps.
   * @returns The steps, or none where they are over the limit or take too long to count. Also what the
   *   count itself cost, in steps of a search.
   */
  count(text: string, limit: number): { steps: number | undefined; cost: number } {
    const refersBack = refers(this.tree);
    const outcomes = this.states * (text.length + 1);
    const keepsAll = !refersBack && this.states <= MOST_STATES && outcomes <= MOST_OUTCOMES;
    const tries = Math.min(limit, keepsAll ? TRIES_FIRST * (text.length + 1) : MOST_TRIES);
    this.trial ??= new MatchTrial(this.tree, this.flags);
    const tried = this.trial.count(text, tries);
    const triedCost = (tried ?? tries) * TRY_COST;
    if (tried !== undefined || !keepsAll) {
      return { steps: tried, cost: triedCost };
    }
    this.program ??= new ProgramWriter(this.flags).program(this.tree, false);
    const search = new ProgramSteps(this.program, text);
    let total = 0;
    for (let at = 0; at <= text.length && total <= limit;) {
      const { steps, end } = search.from(at);
      total += steps;
      at = Math.max(end, at + 1);
    }
    return {
      steps: total > limit ? undefined : total,
      cost: triedCost + outcomes * OUTCOME_COST,
    };
  }
}
