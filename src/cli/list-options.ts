/** What the commands of the project's lists share: a change's save, list places, and colours. */
import { UsageError } from '@magicians/command-line/errors';
import { projectAt } from './opened.ts';
import type { Project } from '../project/project.ts';
import { save, SAVED } from './saving.ts';
import type { SaveOutput } from './saving.ts';
import { deleteAheadOfSave } from './args.ts';
import type { Asking } from '@magicians/command-line/questions';

/** Opens a project, changes it, and saves it, as the options of the command ask. */
export async function changing(
  args: SaveOutput & { project: string },
  change: (held: Project) => void,
): Promise<void> {
  const held = await projectAt(args.project);
  change(held);
  await save(held, {}, args);
}

/**
 * Opens a project, deletes a part of it, and saves it, only on a yes. A delete that fails asks nothing.
 *
 * @param change - Deletes the part, and gives what it is for the question. None where the delete takes
 *   nothing that a person would miss, which asks nothing.
 */
export async function deleting(
  args: SaveOutput & Asking & { project: string },
  change: (held: Project) => string | undefined,
): Promise<void> {
  const held = await projectAt(args.project);
  const what = change(held);
  if (what !== undefined) {
    await deleteAheadOfSave(what, args, held);
  }
  await save(held, {}, args);
}

export const placeOption = (what: string) =>
  ({
    type: 'string',
    valueHint: 'number',
    description: `The place in the list, as the project lists command prints it, from 0. If you do not give it, ${what}.`,
  }) as const;

/**
 * What the help of a create by name says of a name that is there already: a create of what is
 * there as asked changes nothing, and one with a difference fails.
 */
export const IF_THERE = (what: string) =>
  `If the project has the ${what} already as you ask, the command changes nothing. If it has the ${what} with a difference, the command fails with exit code 7, and says what differs.`;

/** The help of a command that saves the project, with what it prints. */
export const saves = (description: string) => `${description} ${SAVED}`;

export const COLOR = 'red, green and blue, each from 0 to 1, such as 1,0.5,0';

/** A colour's channels: red, green and blue. */
const COLOR_CHANNELS = 3;

/** A colour's red, green and blue, as `project lists` shows one, or nothing when `value` is not one. */
export function colorParts(value: string): number[] | undefined {
  const parts = value.split(',').map((part) => (part.trim() === '' ? Number.NaN : Number(part)));
  return parts.length === COLOR_CHANNELS && parts.every((part) => part >= 0 && part <= 1)
    ? parts
    : undefined;
}

/** A colour an option gives, as `project lists` shows one, or `none` for `""`. */
export function colorOf(option: string, value: string | undefined) {
  if (value === undefined) {
    return undefined;
  }
  if (value === '') {
    return 'none' as const;
  }
  const parts = colorParts(value);
  if (!parts) {
    throw new UsageError(`--${option} takes ${COLOR}.`, [option]);
  }
  return parts;
}
