/**
 * The most steps that a search for a pattern can take in a text, from the lengths of the runs of the
 * text that the pattern repeats. It takes no longer than the search of a plain text.
 */
import type { RegExpNode } from './regexp-tree.ts';

/**
 * What a text has of the atoms of patterns, by the source of each. The rows of a compile look for the
 * same atoms in one text, so they share what it has.
 */
export class Runs {
  private readonly found = new Map<string, number>();
  private readonly counts = new Map<string, number>();
  readonly text: string;
  readonly flags: string;

  /**
   * @param text - The text.
   * @param flags - The flags of the patterns, with none that moves their start.
   */
  constructor(text: string, flags: string) {
    this.text = text;
    this.flags = flags;
  }

  longest(source: string): number {
    const held = this.found.get(source);
    if (held !== undefined) {
      return held;
    }
    let longest = 0;
    for (const [run] of this.text.matchAll(new RegExp(`(?:${source})+`, `${this.flags}g`))) {
      longest = Math.max(longest, run.length);
    }
    this.found.set(source, longest);
    return longest;
  }

  /** Whether no character of the text is one that an atom matches and also one of some others. */
  areApart(source: string, others: readonly string[]): boolean {
    return !new RegExp(`(?=${source})(?:${others.join('|')})`, this.flags).test(this.text);
  }

  /** How many places of the text one of some atoms matches at. */
  count(sources: readonly string[]): number {
    const source = sources.join('|');
    const count =
      this.counts.get(source) ?? this.text.match(new RegExp(source, `${this.flags}g`))?.length ?? 0;
    this.counts.set(source, count);
    return count;
  }
}

/** What a match of a part of a pattern can start with. */
export interface Starts {
  /** The source of each atom that it can start with. */
  sources: string[];
  /** Whether it can match no character, so that what comes after it can be the start. */
  isPast: boolean;
  /** The looks and the assertions that a search tries at each place, before the start. */
  tried: RegExpNode[];
}

/** What a match of a part of a pattern can start with. */
export function startsOf(node: RegExpNode): Starts {
  switch (node.kind) {
    case 'atom': {
      if (node.isAssertion || node.refersTo !== undefined) {
        return { sources: [], isPast: true, tried: [node] };
      }
      return { sources: [node.source], isPast: false, tried: [] };
    }
    case 'look': {
      return { sources: [], isPast: true, tried: [node] };
    }
    case 'sequence': {
      const all: Starts = { sources: [], isPast: true, tried: [] };
      for (const part of node.parts) {
        const { sources, isPast, tried } = startsOf(part);
        all.sources.push(...sources);
        all.tried.push(...tried);
        if (!isPast) {
          return { ...all, isPast };
        }
      }
      return all;
    }
    case 'choice': {
      const each = node.options.map(startsOf);
      return {
        sources: each.flatMap(({ sources }) => sources),
        isPast: each.some(({ isPast }) => isPast),
        tried: each.flatMap(({ tried }) => tried),
      };
    }
    case 'repeat': {
      const { isPast, ...starts } = startsOf(node.body);
      return { ...starts, isPast: isPast || node.min === 0 };
    }
    default: {
      return startsOf(node.body);
    }
  }
}

/** What a search of a part of a pattern can come to from one place of a text, at most. */
interface Most {
  /** The ways through the part, each of which goes on to what comes after it. */
  ways: number;
  /** The steps in the part itself, over all of its ways. */
  steps: number;
}

/** What a match of some parts can start with, and then of what comes after them. */
function startsThen(parts: readonly RegExpNode[], after: Starts | undefined): Starts | undefined {
  const starts = startsOf({ kind: 'sequence', parts: [...parts] });
  if (!starts.isPast) {
    return starts;
  }
  return (
    after && {
      sources: [...starts.sources, ...after.sources],
      isPast: after.isPast,
      tried: [...starts.tried, ...after.tried],
    }
  );
}

/**
 * The most that a repeat of one character comes to. Where what comes after it can't start with a
 * character that it takes, such as a space after letters, only one of its ways goes on.
 */
function mostOfRun(run: number, source: string, runs: Runs, after: Starts | undefined): Most {
  if (after === undefined || after.isPast || !runs.areApart(source, after.sources)) {
    return { ways: run + 1, steps: run + 1 };
  }
  const tried = after.tried.reduce((steps, node) => steps + mostOf(node, runs, undefined).steps, 2);
  return { ways: 1, steps: (run + 1) * tried };
}

/**
 * The most that a part of a pattern comes to from one place of a text. A part that repeats a choice or
 * another repeated part has no end of ways.
 */
export function mostOf(node: RegExpNode, runs: Runs, after: Starts | undefined): Most {
  switch (node.kind) {
    case 'atom': {
      // A reference compares the text of its group, which can be as long as the text.
      return { ways: 1, steps: node.refersTo === undefined ? 1 : runs.text.length + 1 };
    }
    case 'sequence': {
      return node.parts.reduce<Most>(
        ({ ways, steps }, part, at) => {
          const most = mostOf(part, runs, startsThen(node.parts.slice(at + 1), after));
          return { ways: ways * most.ways, steps: steps + ways * most.steps };
        },
        { ways: 1, steps: 0 },
      );
    }
    case 'choice': {
      return node.options.reduce<Most>(
        ({ ways, steps }, option) => {
          const most = mostOf(option, runs, after);
          return { ways: ways + most.ways, steps: steps + most.steps + 1 };
        },
        { ways: 0, steps: 0 },
      );
    }
    case 'repeat': {
      const { body, max } = node;
      if (body.kind === 'atom' && body.refersTo === undefined) {
        return mostOfRun(Math.min(runs.longest(body.source), max), body.source, runs, after);
      }
      const { ways, steps } = max === 1 ? mostOf(body, runs, after) : NO_END;
      return { ways: ways + 1, steps: steps + 1 };
    }
    case 'group': {
      return mostOf(node.body, runs, after);
    }
    default: {
      // A look or an atomic group goes on from its first match alone.
      return { ways: 1, steps: mostOf(node.body, runs, undefined).steps + 1 };
    }
  }
}

/** The most of a part with no end of ways through it. */
const NO_END: Most = { ways: Infinity, steps: Infinity };
