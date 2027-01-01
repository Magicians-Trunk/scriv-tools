/**
 * `format import`: `.scrformat` files into the project's compile formats, all of them or none.
 * `--name FILE=NAME` names the format of one file, and can repeat. With one file, `--name NAME`
 * names its format.
 */
import * as path from 'pathe';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import { importFormat, importFormats } from '../compile/format-files.ts';
import type { FormatImport } from '../compile/format-files.ts';
import { FormatNameError } from '../compile/format-naming.ts';
import { takeInOutside } from '../compile/take-in.ts';
import { projectAt } from './opened.ts';
import { project } from './args.ts';
import { formatNameOf } from './typed-endings.ts';
import { save, saving, savingInput } from './saving.ts';
import { repeatedInput, repeatedOption, valuesOf, wordsArgument } from './input-command.ts';

/** The arguments of `format import`. */
export const formatImportArgs = {
  project,
  files: wordsArgument('The .scrformat files to import, one or more.'),
  name: repeatedOption({
    type: 'string',
    valueHint: 'FILE=NAME',
    description:
      "The name of a file's format in the project, in place of its own. FILE is the file's path, as the command line gives it or in full. Give it once for each file to rename. With one file, NAME alone is enough. The project can't take a name that it already has.",
  }),
  ...saving,
} satisfies ArgsDef;

/**
 * The whole input of `format import`: each file, and each value of `--name`, in order. A `--name`
 * with no value after it gives no name, which the name rule refuses.
 */
export const formatImportInput = z.object({
  project: z.string(),
  files: z.array(z.string()),
  name: repeatedInput.transform(valuesOf),
  ...savingInput,
});

/**
 * The file of the import that a `--name` value names, and the name it gives: the text before one
 * of its `=` signs is the file's path, as the command line gives it or in full. None when no such
 * text names a file of the import.
 */
function fileNamed(
  value: string,
  given: ReadonlyMap<string, string>,
): { file: string; name: string } | undefined {
  for (let at = value.indexOf('='); at !== -1; at = value.indexOf('=', at + 1)) {
    const file = path.resolve(value.slice(0, at));
    if (given.has(file)) {
      return { file, name: value.slice(at + 1) };
    }
  }
  return undefined;
}

/**
 * Each file of the import with the name `--name` gives it. A value names a file by
 * {@link fileNamed}. With one file, a value that names no file is the name itself. A value that
 * names no file of several, and a second name for one file, stop the command, with a line for
 * each.
 */
function importsOf(files: readonly string[], values: readonly string[]): FormatImport[] {
  const resolved = files.map((file) => path.resolve(file));
  const given = new Map(resolved.map((file, at) => [file, files[at]!]));
  const names = new Map<string, string>();
  const problems: string[] = [];
  for (const value of values) {
    const named =
      fileNamed(value, given) ??
      (files.length === 1 ? { file: resolved[0]!, name: value } : undefined);
    if (named === undefined) {
      problems.push(`--name ${value} names no file of the import.`);
    } else if (names.has(named.file)) {
      problems.push(`--name gives ${given.get(named.file)} two names.`);
    } else {
      names.set(named.file, formatNameOf(named.name));
    }
  }
  if (problems.length > 0) {
    throw new UsageError(
      `${problems.join('\n')}\nGive each file at most one name, as --name FILE=NAME, with FILE the file's path.`,
      ['name', 'files'],
    );
  }
  return resolved.map((file) => ({ file, name: names.get(file) }));
}

/**
 * Runs an import, and says how to correct a name that the project refuses: by --name. The
 * correction follows the refusal on its line, or on a line of its own after several. Any other
 * refusal stops the import as it is.
 */
async function withFreeName<Made>(run: () => Promise<Made>, correction: string): Promise<Made> {
  try {
    return await run();
  } catch (refused) {
    if (!(refused instanceof FormatNameError)) {
      throw refused;
    }
    throw new FormatNameError(`${refused.message}${correction}`);
  }
}

/** Runs `format import` on its input. Several files import together, or none of them does. */
export async function runFormatImport(
  _context: CommandContext<typeof formatImportArgs>,
  args: z.infer<typeof formatImportInput>,
) {
  const imports = importsOf(args.files, args.name);
  const held = await projectAt(args.project);
  await takeInOutside(
    held,
    imports.map(({ file }) => file),
  );
  const [one] = imports;
  const warnings: string[] = [];
  const warn = (warning: string) => warnings.push(warning);
  const formats =
    imports.length === 1
      ? [
          await withFreeName(
            () => importFormat(held, one!.file, held.files.promises, one!.name, warn),
            ' Give the format a free name with --name.',
          ),
        ]
      : await withFreeName(
          () => importFormats(held, imports, held.files.promises, warn),
          '\nGive each of those files a free name with --name FILE=NAME.',
        );
  await save(held, { formats, ...(warnings.length > 0 ? { warnings } : {}) }, args);
}
