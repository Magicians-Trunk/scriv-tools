/** The stop of a write by a read that is no longer true. */

/** A stop of a write, since something changed after the read that the write goes by. */
export class ChangedSinceReadError extends Error {
  /** What changed, in words, such as "a.md and the last commit". */
  readonly changed: string;

  constructor(changed: string) {
    super(`This changed after the read, so nothing was written: ${changed}.`);
    this.changed = changed;
  }
}
