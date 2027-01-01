/** The names and paths of what a command makes, where a person can type the ending that it adds. */
import { FORMAT_EXTENSION } from '../compile/called-format.ts';

/** The slashes at the end of a path, as a shell's completion of a folder adds them. */
const LAST_SLASHES = /[/\\]+$/;

/** Whether a name ends in an ending, in upper or lower case. */
const endsIn = (name: string, ending: string) => name.toLowerCase().endsWith(ending.toLowerCase());

/**
 * A name without the ending that the command adds to it.
 *
 * @param name - The name, as the command line gives it.
 * @param endings - The endings that the command adds, each with its dot. It takes off one at most.
 */
export function withoutEnding(name: string, ...endings: readonly string[]): string {
  const typed = endings.find((ending) => endsIn(name, ending));
  return typed === undefined ? name : name.slice(0, -typed.length);
}

/**
 * The name of a new project, without the `.scriv` that its folder adds, and without a slash after it.
 *
 * @param name - The name, as the command line gives it.
 */
export const projectNameOf = (name: string): string =>
  withoutEnding(name.replace(LAST_SLASHES, ''), '.scriv');

/**
 * The path of what a command makes, with the ending as the commands that read it look for it: in
 * lower case, with no slash after it. A path with no such ending stays as it is.
 *
 * @param output - The path, as the command line gives it.
 * @param ending - The ending, with its dot.
 */
export function withOwnEnding(output: string, ending: string): string {
  const path = output.replace(LAST_SLASHES, '');
  return endsIn(path, ending) ? `${withoutEnding(path, ending)}${ending}` : output;
}

/** The name of a compile format, without the ending that its file adds. */
export const formatNameOf = (name: string): string => withoutEnding(name, FORMAT_EXTENSION);
