/** What a Scrivener sitting left in its folder, against the list of its outputs. */
import * as path from 'node:path';
import type { SittingOutput, SittingPart } from './sitting-outputs.ts';

/** The folder in a sitting's folder that takes its outputs. */
const OUTPUTS = 'outputs/';

/** The end of the name of a project's folder. */
const PROJECT = '.scriv';

/** A sitting's folder: its files by their paths in it, with `/`, and how to read and measure one. */
export interface SittingFolder {
  files: readonly string[];
  read: (file: string) => string;
  /** How many bytes a file has. */
  sizeOf: (file: string) => number;
}

/** A part of the sitting, with the outputs that are there and whole, those that are not, and the rest. */
interface PartCheck {
  part: string;
  project: string;
  /** Outputs that are whole, and those that Scrivener has nothing to compile for. */
  there: SittingOutput[];
  /** Outputs with a place and nothing in it: no byte, or a copy of a project with no project file. */
  empty: SittingOutput[];
  missing: SittingOutput[];
  /** Outputs that lack a text that a whole one holds, each with the texts that it lacks. */
  incomplete: { output: SittingOutput; lacks: string[] }[];
}

/** What a check of a sitting's folder finds. */
export interface SittingCheck {
  parts: PartCheck[];
  /** The projects, and the copies of them, that are as the build made them. */
  unsaved: string[];
  /** What the outputs hold that the list names no file for. */
  unlisted: string[];
}

/** Whether a file has an output's name: `name.md`, `name/name.md`, or a project's `name.scriv/`. */
function isOf(file: string, output: string): boolean {
  if (output.endsWith(PROJECT)) {
    return file.startsWith(`${output}/`);
  }
  return (
    file.startsWith(`${output}/`) ||
    (file.startsWith(`${output}.`) && !file.startsWith(`${output}${PROJECT}/`))
  );
}

/** An output's file as the sitting leaves it, with its extension where the list gives one. */
const nameOf = ({ file, extension }: SittingOutput) =>
  extension === undefined ? file : `${file}.${extension}`;

/**
 * Whether a file tells that an output is there. A project's file does for a copy of it. A file with
 * the output's name and another extension does not, such as the Markdown beside a PDF.
 */
function tellsOf(file: string, output: SittingOutput): boolean {
  if (output.file.endsWith(PROJECT)) {
    return file.endsWith('.scrivx');
  }
  return output.extension === undefined || path.basename(file) === path.basename(nameOf(output));
}

/** An output's own path: its folder in the part's folder, or the file there. */
const placeOf = (file: string) => file.split('/').slice(0, 2).join('/');

/** Whether a file is the Mac's own, such as `.DS_Store`. */
const isHidden = (file: string) => file.split('/').some((name) => name.startsWith('.'));

/**
 * Checks a sitting's folder, and changes nothing.
 *
 * @param folder - The sitting's folder.
 * @param parts - The parts of the sitting, with the outputs to look for.
 * @param built - The text of the project file of each project as the build made it, by its name.
 */
export function checkSitting(
  folder: SittingFolder,
  parts: readonly SittingPart[],
  built: ReadonlyMap<string, string>,
): SittingCheck {
  const held = folder.files
    .filter((file) => file.startsWith(OUTPUTS) && !isHidden(file))
    .map((file) => file.slice(OUTPUTS.length));
  const filesOf = (output: SittingOutput) => held.filter((each) => isOf(each, output.file));
  const lacks = (output: SittingOutput): string[] => {
    const { holds = [] } = output;
    const texts =
      holds.length === 0 ? [] : filesOf(output).map((file) => folder.read(`${OUTPUTS}${file}`));
    return holds.filter((each) => !texts.some((text) => text.includes(each)));
  };
  const stateOf = (output: SittingOutput): 'there' | 'empty' | 'missing' | 'incomplete' => {
    if (output.nothingToCompile) {
      return 'there';
    }
    const own = filesOf(output);
    const telling = own.filter((each) => tellsOf(each, output));
    if (own.length === 0 || (telling.length === 0 && output.extension !== undefined)) {
      return 'missing';
    }
    if (!telling.some((each) => folder.sizeOf(`${OUTPUTS}${each}`) > 0)) {
      return 'empty';
    }
    return lacks(output).length > 0 ? 'incomplete' : 'there';
  };
  const listed = parts
    .flatMap(({ outputs }) => outputs)
    .filter(({ nothingToCompile }) => !nothingToCompile);
  const unsaved = folder.files.filter((file) => {
    const name = /(?:^|\/)([^/]+)\.scrivx$/.exec(file)?.[1];
    return name !== undefined && built.has(name) && folder.read(file) === built.get(name);
  });
  const unlisted = held.filter((file) => !listed.some((output) => isOf(file, output.file)));
  return {
    parts: parts.map(({ part, project, outputs }) => ({
      part,
      project,
      there: outputs.filter((output) => stateOf(output) === 'there'),
      empty: outputs.filter((output) => stateOf(output) === 'empty'),
      missing: outputs.filter((output) => stateOf(output) === 'missing'),
      incomplete: outputs
        .filter((output) => stateOf(output) === 'incomplete')
        .map((output) => ({ output, lacks: lacks(output) })),
    })),
    unsaved: unsaved.map((file) => file.slice(0, file.lastIndexOf('/'))),
    unlisted: [...new Set(unlisted.map(placeOf))],
  };
}

/**
 * What a check found of some parts alone, for a look before the next part starts. A project that no
 * part of these opens can still be as the build made it. A copy, and a file that is not on the list,
 * count whatever the part.
 *
 * @param check - What `checkSitting` found.
 * @param letters - The letters of the parts, in either case. None gives every part, and one that
 *   names no part throws.
 */
export function ofParts(check: SittingCheck, letters: readonly string[]): SittingCheck {
  if (letters.length === 0) {
    return check;
  }
  const wanted = letters.map((letter) => letter.toUpperCase());
  const unknown = wanted.find((letter) => !check.parts.some(({ part }) => part === letter));
  if (unknown !== undefined) {
    const names = check.parts.map(({ part }) => part).join(', ');
    throw new Error(`No part ${unknown}. The parts are ${names}.`);
  }
  const parts = check.parts.filter(({ part }) => wanted.includes(part));
  const opened = new Set(parts.map(({ project }) => `${project}${PROJECT}`));
  return {
    ...check,
    parts,
    unsaved: check.unsaved.filter((project) => project.startsWith(OUTPUTS) || opened.has(project)),
  };
}

/**
 * The lines that say what a check found.
 *
 * @param check - What `checkSitting` found.
 */
export const sittingReport = ({ parts, unsaved, unlisted }: SittingCheck): string[] => [
  ...parts.flatMap(({ part, project, there, empty, missing, incomplete }) => [
    `Part ${part} (${project}): ${there.length} of ${there.length + empty.length + missing.length + incomplete.length} outputs.`,
    ...there.map((output) => `  Whole: ${nameOf(output)}`),
    ...incomplete.map(
      ({ output, lacks }) =>
        `  Not whole: ${nameOf(output)} (it lacks ${lacks.map((each) => `"${each}"`).join(', ')})`,
    ),
    ...empty.map((output) => `  Empty: ${nameOf(output)}`),
    ...missing.map(
      (output) =>
        `  Missing: ${nameOf(output)}${output.mayMiss === undefined ? '' : ` (${output.mayMiss})`}`,
    ),
  ]),
  ...unsaved.map((project) => `Not saved in Scrivener: ${project}`),
  ...unlisted.map((file) => `Not on the list: ${file}`),
];
