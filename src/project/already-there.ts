import { EditError } from '../edit/edit-pieces.ts';

/** A file or folder that an edit makes, which is already there: the edit writes nothing then. */
export class AlreadyThereError extends EditError {
  constructor(made: string) {
    super(`${made} is already there.`);
    this.name = 'AlreadyThereError';
  }
}

/**
 * A part of a project that a create makes by its name, which the project already has with a
 * difference from what the create asks, such as a different place or type. The create changes
 * nothing then. A create of what is there already as asked changes nothing, and does not stop.
 */
export class AlreadyDifferentError extends EditError {
  /** What the create makes, such as `label` or `style`. */
  readonly what: string;
  /** Each difference, as a sentence, such as `Its place is 2, not 0.` */
  readonly differences: readonly string[];

  /**
   * @param what - What the create makes, such as `label` or `style`.
   * @param name - Its name.
   * @param differences - Each difference, as a sentence, such as `Its place is 2, not 0.`
   */
  constructor(what: string, name: string, differences: readonly string[]) {
    super(`The project already has the ${what} "${name}". ${differences.join(' ')}`);
    this.what = what;
    this.differences = differences;
    this.name = 'AlreadyDifferentError';
  }
}

/**
 * Whether a list already has, as a create asks, the entry the create names: the entry with
 * the name, at the place the create gives, or at any place when it gives none.
 *
 * @param list - The list, in its order.
 * @param name - The name the create gives.
 * @param what - What the list holds, such as `label`.
 * @param at - The place the create gives, from 0.
 * @returns Whether the list has the entry as asked, so that the create changes nothing.
 * @throws {@link AlreadyDifferentError} When the list has the name at a different place.
 */
export function alreadyAsAsked(
  list: readonly { name: string }[],
  name: string,
  what: string,
  at: number | undefined,
): boolean {
  const held = list.findIndex((each) => each.name === name);
  if (held < 0) {
    return false;
  }
  if (at === undefined || at === held) {
    return true;
  }
  throw new AlreadyDifferentError(what, name, [`Its place is ${held}, not ${at}.`]);
}
