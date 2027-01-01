/** The project as a whole: compiled and read. */
import * as path from 'node:path';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { takeInOutside } from '../compile/take-in.ts';
import { modelAt, projectAt } from './opened.ts';
import type { CompileOutput } from '../compile/compile-outputs.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { takeInImages } from '../compile/outside-images.ts';
import { choicesCommand } from './project-choices.ts';
import { targetFileField } from '../compile/target-file.ts';
import { compileOptionsSchema, compileWithImages } from '../compile/compile.ts';
import { projectDocuments } from '../document/document.ts';
import { limitStructure, projectStructureAsync } from '../binder/structure.ts';
import type { CompileOptions } from '../compile/compile.ts';
import { stepOutput } from '../steps/step-output.ts';
import {
  askedFormat,
  count,
  fileTypeArgs,
  fileTypeInput,
  format,
  project,
  textArgs,
  textInput,
  textOptions,
} from './args.ts';
import { markdownStyleArgs, markdownStyleInput, markdownStyleOf } from './markdown-style-args.ts';
import { outputFile } from './on-disk.ts';
import { alwaysJson, alwaysJsonInput, tell, writing, writingInput, wrote } from './saving.ts';
import { stopOnNothing } from '../compile/compile-contents.ts';
import { compileGroupOf, group, filteredSelection } from './compile-group-arg.ts';
import { fieldOf } from './selected.ts';
import { defineInputCommand } from './input-command.ts';
import { ITEM_READ, itemReadArgs, itemReadInput, runItemRead } from './item-read.ts';
import { leftAsWritten, quiet } from './left-as-written.ts';
import type { RefusedWrite } from '../project/refused-writes.ts';
import {
  STDOUT,
  check,
  compileWarnings,
  folderOf,
  outputsOf,
  refusedLine,
  write,
  writeOne,
} from './compile-output.ts';

/** What the help of `project compile` says of the files that are at the output already. */
const REPLACES_FILES =
  'The command replaces each file that is there already at a path that it writes, also one that you changed by hand.';

/** What the help of `project compile` says that it does. */
export const PROJECT_COMPILE =
  'Compile the Draft folder, or another compile group, with a compile format. ' +
  'The command writes the text to stdout, or to the file that --output names, with the images next to it. ' +
  'With --field, it writes one file for each value of a custom field. ' +
  'With --check, it compares the files with what git has staged, and writes nothing.';

/** The arguments of `project compile`. */
export const projectCompileArgs = {
  project,
  format,
  ...fileTypeArgs,
  group,
  ...textArgs,
  'quiet-placeholders': quiet,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    description:
      'The file to write, in place of stdout. A path that ends in / is a folder, for a file with the name of the project. - is stdout, for a compile to one file with no images. With --field, the folder to write the files under.',
  },
  field: {
    type: 'string',
    valueHint: 'field ID',
    description:
      'The ID of a custom field. Items with the same value go into one file, at the path that the value gives under --output. A value that does not end in .md is a folder, where each item has a file named after its title in kebab case. Links between the files go to the files. Without --field, a project with a TargetFile custom field compiles to the files it names, and any other project compiles to one file.',
  },
  'one-file': {
    type: 'boolean',
    description:
      'Compile to one file, also in a project with a TargetFile custom field. It takes no --field.',
  },
  'suffix-files': {
    type: 'string',
    valueHint: 'every|last',
    description:
      "Which files of a compile to many files end with the compile format's Document suffix. every, the default, ends each file with it. last ends only the last file in compile order.",
  },
  ...markdownStyleArgs,
  check: {
    type: 'boolean',
    description:
      'Write nothing. Compare each file at --output with the file that git has staged, print each difference, and fail if there is one.',
  },
  ...writing,
  json: {
    ...writing.json,
    description:
      "Print Write's output artifact as JSON: the full path of each file, and each warning as an object. A warning has its message, and the ID, name and pane of the setting it is about, where it is about one.",
  },
} satisfies ArgsDef;

/** The whole input of `project compile`, with the compile's options as the library takes them. */
export const projectCompileInput = z.object({
  project: z.string(),
  format: z.string().optional(),
  ...fileTypeInput,
  group: z.string().optional(),
  ...textInput,
  'quiet-placeholders': z.boolean().optional(),
  output: z.string().optional(),
  field: z.string().optional(),
  'one-file': z.boolean().optional(),
  'suffix-files': compileOptionsSchema.shape.suffixFiles,
  ...markdownStyleInput,
  check: z.boolean().optional(),
  ...writingInput,
});

/** Stops on options of `project compile` that do not go together, before the read of the project. */
function checkOutput(
  args: z.infer<typeof projectCompileInput>,
  toStdout: boolean,
  given: string,
): void {
  if (args.check && (args['dry-run'] || args.json)) {
    throw new UsageError(
      '--check writes nothing and prints each difference, so it takes no --dry-run or --json.',
      ['check'],
    );
  }
  if (toStdout && (args['dry-run'] || args.json)) {
    throw new UsageError(
      `--dry-run and --json need --output${given}. A compile to stdout writes no file.`,
      ['output'],
    );
  }
  if (args['one-file'] && args.field !== undefined) {
    throw new UsageError(
      '--one-file compiles to one file, and --field to a file for each value of a custom field. Give one of them.',
      ['one-file'],
    );
  }
}

/** What the order does around the write of a compile. It stops on an unknown field. */
function hooksOf(
  { mayWrite, afterWrite }: OrderReader,
  { project: opened }: ScrivenerModel,
  field: string | undefined,
): Pick<OrderReader, 'mayWrite' | 'afterWrite'> {
  if (field !== undefined) {
    fieldOf(opened, field);
  }
  return { ...(mayWrite && { mayWrite }), ...(afterWrite && { afterWrite }) };
}

/** What the order hears of a compile, beside what it wrote (see: `afterWrite`). */
const afterWriteTarget = (
  output: string,
  toFolder: boolean,
  writesNothing: boolean,
  compiled: readonly CompileOutput[],
  refused: readonly RefusedWrite[],
) => ({
  output: path.resolve(output),
  toFolder,
  writesNothing,
  compiled: compiled.map(({ file }) => file),
  refused: refused.map(({ file }) => file),
});

/** Warns of each file that the system refused, and gives the exit code of the compile. */
function endOf(refused: readonly RefusedWrite[], warn: (warning: { message: string }) => void) {
  refused.forEach((each) => warn({ message: refusedLine(each) }));
  return refused.length > 0 ? EXIT.failed : EXIT.done;
}

/** The kinds of document that a compile does not write, by the ending of the file. */
const OTHER_DOCUMENTS = /\.(?:docx?|pdf|epub|rtfd?|odt|pages)$/i;

/** Stops on an output whose ending names another kind of document than the one that a compile writes. */
function refuseOtherFiles(output: string | undefined): void {
  const [ending] = OTHER_DOCUMENTS.exec(output ?? '') ?? [];
  if (ending !== undefined) {
    throw new UsageError(
      `The compile writes Markdown, not a ${ending} file. Give --output a name that ends in .md, then make the ${ending} file from it with a tool such as Pandoc.`,
      ['output'],
    );
  }
}

/** Runs `project compile` on its input, once its output can hold Markdown. */
function runCompileCommand(
  _context: CommandContext<typeof projectCompileArgs>,
  args: z.infer<typeof projectCompileInput>,
): Promise<ExitCode> {
  refuseOtherFiles(args.output);
  return runProjectCompile(args, SCRIVENER_ORDER_READER);
}

/** What to do with a file that `project compile` gets as a word. */
export const outputWord = (file: string): string => `To write to it, give -o ${file}.`;

/** The refusal of a choice of files that end with the suffix, where the compile writes one file. */
const suffixOfOneFile = () =>
  new UsageError(
    '--suffix-files chooses which files of a compile to many files end with the Document suffix, and this compile writes one file. Give --field, or leave out --suffix-files.',
    ['suffix-files'],
  );

/**
 * Runs `project compile` on its input, and gives back its exit code.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the order of the compile from.
 */
export async function runProjectCompile(
  args: z.infer<typeof projectCompileInput>,
  order: OrderReader,
): Promise<ExitCode> {
  const { warnings, warn } = compileWarnings(args.json);
  const options: CompileOptions & { field?: string | undefined } = {
    ...args,
    group: undefined,
    ...textOptions(args),
    onLeftAsWritten: leftAsWritten(args['quiet-placeholders']),
    onWarning: warn,
    suffixFiles: args['suffix-files'],
    markdownStyle: markdownStyleOf(args),
  };
  const { output } = args;
  const toStdout = output === undefined || output === STDOUT;
  const given = output === STDOUT ? ' with a path, not -' : '';
  checkOutput(args, toStdout, given);
  const { project: held, model: read } = await modelAt(
    args.project,
    askedFormat(args),
    options.onWarning,
  );
  options.group = await compileGroupOf(read.project, args.group, (message) => warn({ message }));
  options.selection = await filteredSelection(read);
  const field = args['one-file'] ? undefined : (args.field ?? targetFileField(read.project));
  options.field = field;
  const into = (at: string) => (field === undefined ? outputFile(at, held.dir) : at);
  if (field === undefined && args['suffix-files'] !== undefined) {
    throw suffixOfOneFile();
  }
  if (toStdout && (field !== undefined || args.check)) {
    const named =
      args.field === field
        ? ''
        : ' The TargetFile custom field of the project names the files that it compiles to.';
    throw new UsageError(`--field and --check need --output${given}.${named}`, ['output']);
  }
  const { mayWrite, afterWrite } = toStdout ? {} : hooksOf(order, read, field);
  await takeInOutside(held, order.files);
  const dryRun = args['dry-run'] === true;
  const writesNothing = toStdout || dryRun || args.check === true;
  const folder = toStdout ? '.' : folderOf(into(output), field !== undefined);
  const { one, refused } = writeOne(folder, mayWrite, writesNothing);
  const tools = await order.compile?.(read, options, {
    ...(toStdout ? {} : { output: into(output) }),
    ...(field === undefined ? {} : { field }),
    ...(writesNothing ? {} : { write: one }),
    writesNothing,
  });
  const model = tools?.model ?? (await order.ordered(read));
  await stopOnNothing(model, options);
  await takeInImages(held, model, options);
  if (toStdout) {
    const { text, images } = await compileWithImages(model, options);
    if (output === STDOUT && images.length > 0) {
      throw new UsageError(
        `-o - writes one file to stdout, but this compile writes ${images.length + 1} files: its text and its images. Give a path to --output.`,
        ['output'],
      );
    }
    await tools?.beforePrint();
    process.stdout.write(text);
    if (images.length > 0) {
      process.stderr.write('The command writes the images only with --output.\n');
    }
    return EXIT.done;
  }
  const compiled = await outputsOf(model, into(output), options, warn);
  const made = await (tools === undefined ? compiled : tools.finish(compiled));
  if (args.check) {
    return check(made);
  }
  // Tools that ran on the project itself wrote the files already.
  const files = tools && !dryRun ? made : await write(made, one);
  const written = files.map(({ file }) => file);
  const target = afterWriteTarget(into(output), field !== undefined, dryRun, compiled, refused);
  const removed = (await afterWrite?.(model, files, target, (message) => warn({ message }))) ?? [];
  const exit = endOf(refused, warn);
  if (args.json) {
    // With --json, the command prints Write's output artifact, with the full path of each file.
    const full = written.map((file) => path.resolve(file));
    printJson(stepOutput({ written: full, removed, warnings, dryRun }));
    return exit;
  }
  tell({ ...wrote(written), removed }, args);
  return exit;
}

/** The arguments of `binder show`. */
const binderShowArgs = {
  project,
  limit: {
    type: 'string',
    valueHint: 'number',
    description:
      'Print only this number of items, in binder order. An item comes before the items under it. On stderr, the command says how many items it left out.',
  },
  ...alwaysJson,
} satisfies ArgsDef;

/** The whole input of `binder show`. */
const binderShowInput = z.object({
  project: z.string(),
  limit: z.string().optional(),
  ...alwaysJsonInput,
});

/** Runs `binder show` on its input. */
async function runBinderShow(
  _context: CommandContext<typeof binderShowArgs>,
  args: z.infer<typeof binderShowInput>,
) {
  const opened = await projectAt(args.project);
  const limit = count('limit', args.limit);
  const { promises } = projectDocuments(opened.dir, opened.files);
  const structure = await projectStructureAsync(opened, promises);
  if (limit === undefined) {
    printJson(structure);
    return;
  }
  const { items, total } = limitStructure(structure, limit);
  printJson(items);
  if (total > limit) {
    process.stderr.write(
      `The command printed ${limit} of ${total} items. Give a larger --limit to print more.\n`,
    );
  }
}

/** The commands that read the project as a whole, and the read of one item. */
export const wholeCommands = {
  compile: defineInputCommand({
    name: 'scriv-tools project compile',
    meta: { description: `${PROJECT_COMPILE} ${REPLACES_FILES}` },
    args: projectCompileArgs,
    input: projectCompileInput,
    extraWord: outputWord,
    run: runCompileCommand,
  }),
  structure: defineInputCommand({
    name: 'scriv-tools binder show',
    meta: { description: 'Print the binder as JSON, with the ID of each item.' },
    args: binderShowArgs,
    input: binderShowInput,
    run: runBinderShow,
  }),
  read: defineInputCommand({
    name: 'scriv-tools item read',
    meta: { description: ITEM_READ },
    args: itemReadArgs,
    input: itemReadInput,
    run: (_context, args) => runItemRead(args, SCRIVENER_ORDER_READER),
  }),
  choices: choicesCommand,
};
