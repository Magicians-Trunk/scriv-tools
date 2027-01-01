/** The files a compile writes from the command line: written to the disk, or checked against git. */
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import * as path from 'pathe';
import { compileOutputs, outputDifference } from '../compile/compile-outputs.ts';
import type { CompileOutput } from '../compile/compile-outputs.ts';
import type { CompileOptions } from '../compile/compile.ts';
import type { MayWrite, WriteOne } from '../compile/order-reader.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import type { StepWarning } from '../steps/step-output.ts';
import { noFileWarnings } from '../compile/no-file-warnings.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { writtenOrRefused } from '../project/refused-writes.ts';
import type { RefusedWrite } from '../project/refused-writes.ts';
import { writeOnDisk } from './on-disk.ts';
import { staged } from './staged.ts';
import { diskCalls } from '../project/local-files.ts';
import { linkOutOf } from '../project/leaving-link.ts';

/** The output that means stdout, as most command lines take it. */
export const STDOUT = '-';

/** How what git has staged for a file differs from the compile, if it does. */
async function stagedDifference(output: CompileOutput): Promise<string | undefined> {
  const held = await staged(output.file);
  if (held === undefined) {
    return `${output.file} is different from the compile: git does not track the file.`;
  }
  return outputDifference(output, held);
}

/**
 * Says how what git has staged for each file differs from the compile, and writes nothing. Its
 * exit code is a difference if any file differs.
 */
export async function check(files: CompileOutput[]): Promise<ExitCode> {
  const differences: string[] = [];
  for (const each of files) {
    const difference = await stagedDifference(each);
    if (difference !== undefined) {
      differences.push(difference);
    }
  }
  for (const difference of differences) {
    process.stderr.write(`${difference}\n`);
  }
  return differences.length > 0 ? EXIT.difference : EXIT.done;
}

/**
 * Stops on a folder on the way to a file of the output that is a link out of the output folder. The
 * output folder itself can be a link, since the person names it. A link in the place of a file leads
 * nowhere: the write puts the file in its place.
 *
 * @param folder - The output folder.
 * @param file - The file to write.
 * @throws Error Which link, and where it leads.
 */
async function refuseLinkOut(folder: string, file: string): Promise<void> {
  const leaving = await linkOutOf(
    diskCalls,
    path.resolve(folder),
    path.dirname(path.resolve(file)),
  );
  if (leaving !== undefined) {
    throw new Error(
      `scriv-tools writes nothing, because ${leaving.link} is a link that leads out of the output folder, to ${leaving.to}. Remove the link, then compile again.`,
    );
  }
}

/**
 * The write of a file whole, which makes the folders on its way. It looks for a link out of the output
 * folder again beside each write, since a tool or another program can make one after the first look.
 *
 * @param folder - The output folder.
 * @param mayWrite - Whether a file may be written, or none where each may.
 * @param dryRun - Writes nothing, and says what would be written.
 * @returns The write, and the files that the system refused so far.
 */
export function writeOne(folder: string, mayWrite: MayWrite | undefined, dryRun: boolean) {
  const refused: RefusedWrite[] = [];
  const written = async ({ file, content }: CompileOutput) => {
    await refuseLinkOut(folder, file);
    return await writtenOrRefused(file, () => writeOnDisk(file, content), refused);
  };
  const one: WriteOne = async ({ file, content }, all) =>
    (mayWrite === undefined || (await mayWrite({ file, content }, all))) &&
    (dryRun || (await written({ file, content })));
  return { one, refused };
}

/** What the command says of a file that the system refused. */
export const refusedLine = ({ file, failed }: RefusedWrite): string =>
  `${file}: the file system did not write this file: ${String(Reflect.get(Object(failed), 'message'))}`;

/** Writes each file, one after another, and gives those that it wrote. */
export async function write(
  files: readonly CompileOutput[],
  one: WriteOne,
): Promise<CompileOutput[]> {
  const written: CompileOutput[] = [];
  const all = files.map(({ file }) => file);
  for (const each of files) {
    if (await one(each, all)) {
      written.push(each);
    }
  }
  return written;
}

/** Says a warning on stderr, a line to itself. */
const sayWarning = ({ message }: Pick<CompileWarning, 'message'>) =>
  void process.stderr.write(`${message}\n`);

/**
 * Where the compile's warnings go. With --json, they go in the JSON, each with its setting, and
 * stderr keeps none of them. Without it, each goes to stderr.
 *
 * @param json - Whether the command prints JSON.
 * @returns The warnings for the JSON, and what takes each warning.
 */
export function compileWarnings(json: boolean | undefined) {
  const warnings: StepWarning[] = [];
  const warn = json ? (warning: CompileWarning) => void warnings.push(warning) : sayWarning;
  return { warnings, warn };
}

/**
 * The folder that a compile writes in: its output, or the folder of its one file, where it writes one.
 *
 * @param output - What the command writes to.
 * @param toFolder - Whether the compile writes many files.
 */
export const folderOf = (output: string, toFolder: boolean): string =>
  toFolder ? output : path.dirname(path.resolve(output));

/**
 * The compile's files under `output`. It warns, through `warn`, of each item no file takes. It stops on
 * a file whose folder is a link out of the output folder.
 */
export async function outputsOf(
  model: ScrivenerModel,
  output: string,
  options: CompileOptions & { field?: string | undefined },
  warn: (warning: CompileWarning) => void = sayWarning,
): Promise<CompileOutput[]> {
  const { files, unnamed } = await compileOutputs(model, output, options);
  const field = model.project.customFields.find(({ id }) => id === options.field);
  const folder = folderOf(output, options.field !== undefined);
  for (const { file } of files) {
    await refuseLinkOut(folder, file);
  }
  if (field !== undefined) {
    (await noFileWarnings(unnamed, field.title, model.documents.promises)).forEach(warn);
  }
  return files;
}
