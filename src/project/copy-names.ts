/** The names and IDs a copy gives what it adds to a project, numbered as an app numbers a copy. */
import { newId } from './files.ts';

/** A copy's number after a name, in brackets: `(2)` and on, as an app numbers a copy. */
const NUMBERED = /^\((?:[2-9]\d*|1\d+)\)$/;

/** Whether a name is `name`, or `name` numbered as a copy adds one beside it: `name (2)` and on. */
export const namedAs = (held: string, name: string) =>
  held === name || (held.startsWith(`${name} `) && NUMBERED.test(held.slice(name.length + 1)));

/** `name`, when nothing has it, else the first of `name (2)`, `name (3)` and on that is free. */
export function freeName(taken: (name: string) => boolean, name: string): string {
  if (!taken(name)) {
    return name;
  }
  let count = 2;
  while (taken(`${name} (${count})`)) {
    count += 1;
  }
  return `${name} (${count})`;
}

/** An ID the list does not hold: `id`, unless one of its entries has it. */
export const freeId = (list: { id: string }[], id: string) =>
  list.some((held) => held.id === id) ? newId() : id;
