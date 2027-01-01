/**
 * Reads that a run holds, such as an uncompile, which reads texts again that differ in one place. What
 * is held ends with the run. Where no run goes on, nothing is held, and each call reads.
 */

/** How many runs go on. Runs at the same time share what they read, since the text alone gives it. */
let running = 0;

/** What the runs hold, of each kind of read. */
const kinds: RunReads<unknown>[] = [];

/** What the reads of one kind gave in the runs that go on, each by the whole of what was read. */
export class RunReads<T> {
  #young = new Map<string, T>();
  #old = new Map<string, T>();

  constructor() {
    kinds.push(this);
  }

  /** What `read` gives for a text: once, for as long as each round of the run asks for it. */
  of(text: string, read: () => T): T {
    if (running === 0) {
      return read();
    }
    const held = this.#young.get(text) ?? this.#old.get(text);
    const given = held === undefined ? read() : held;
    this.#young.set(text, given);
    return given;
  }

  /** Lets go of what the round before the last one read, and this one did not. */
  aged(): void {
    this.#old = this.#young;
    this.#young = new Map();
  }

  /** Lets go of everything. */
  cleared(): void {
    this.#old = new Map();
    this.#young = new Map();
  }
}

/** Ends one run. The last one lets go of what they all hold. */
function ended(): void {
  running -= 1;
  if (running === 0) {
    for (const reads of kinds) {
      reads.cleared();
    }
  }
}

/**
 * Starts a round of a run: one more compile of the project, which asks again for most of what the last
 * one read. What neither of the last two rounds asked for goes, so the length of no text matters.
 */
export function newRound(): void {
  for (const reads of kinds) {
    reads.aged();
  }
}

/** Does `work` as a run, or as a part of the run that goes on, and gives what it gives. */
export async function inRun<T>(work: () => Promise<T>): Promise<T> {
  running += 1;
  try {
    return await work();
  } finally {
    ended();
  }
}

/** Does `work`, which waits on nothing, as `inRun` does. */
export function inShortRun<T>(work: () => T): T {
  running += 1;
  try {
    return work();
  } finally {
    ended();
  }
}
