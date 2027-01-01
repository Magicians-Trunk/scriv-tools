/**
 * `project uncompile`: the drift report of the compiled files against the compile at the last
 * commit, and the direct edit of the project that brings their changes back, as one save.
 */
import { targetFileField } from '../compile/target-file.ts';
import { projectAt } from './opened.ts';
import { outputFile } from './on-disk.ts';
import * as os from 'node:os';
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { goAhead, NoYesError, terminalAnswers, yes } from '@magicians/command-line/questions';
import type { Asking } from '@magicians/command-line/questions';
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import { drifted } from '../compile/drift-report.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import { listed } from '../compile/copy-choice.ts';
import { itemNames } from '../compile/drift-lines.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { uncompileOptionsSchema } from '../compile/recompile.ts';
import { tooLargeLine } from '../git/moved-files.ts';
import { inRun } from '../markdown/run-reads.ts';
import { diskCalls } from '../project/local-files.ts';
import { wholeFolder } from '../project/open-project.ts';
import { NoRepositoryError } from '../project/project-path.ts';
import { NoCompiledFilesError, stopOnNoFiles } from '../uncompile/files-there.ts';
import { applyUncompile, escapedWarnings } from '../uncompile/apply-uncompile.ts';
import { readBySides } from '../uncompile/uncompile-sides.ts';
import type { ReadBySides } from '../uncompile/uncompile-sides.ts';
import { openSideLine, writtenLine } from '../both-sides/side-questions.ts';
import type { SideQuestion } from '../both-sides/side-questions.ts';
import { NO_RECORDS } from '../both-sides/text-records.ts';
import type { TextRecords } from '../both-sides/text-records.ts';
import { askingSides, checkSides, howToChoose, sideArgs, sideInput } from './side-questions.ts';
import { readUncompile, toolFileLine } from '../uncompile/read-uncompile.ts';
import type { UncompileRead } from '../uncompile/read-uncompile.ts';
import { uncompileChanges, uncompileWarnings } from '../uncompile/uncompile-changes.ts';
import type { UncompileChanges } from '../uncompile/uncompile-changes.ts';
import {
  askedFormat,
  fileTypeArgs,
  fileTypeInput,
  format,
  project,
  textArgs,
  textInput,
  textOptions,
  yesNo,
  yesNoOption,
  YES_NO,
} from './args.ts';
import { markdownStyleArgs, markdownStyleInput, markdownStyleOf } from './markdown-style-args.ts';
import { inCommandWords } from './command-words.ts';
import { comparedGroupOf, group } from './compile-group-arg.ts';
import { choiceLines, fixArgs, fixInput, givenFixes, isAsking } from './fix-picks.ts';
import type { FixAsking } from './fix-picks.ts';
import { defineInputCommand } from './input-command.ts';
import { askedAgain } from './link-questions.ts';
import { looksInChild } from './looks-in-child.ts';
import { unsureLine } from './moved-questions.ts';
import { outsidePictures } from './outside-pictures.ts';
import { saving, savingInput, tell } from './saving.ts';
import { uncompileTaken } from './taken-in.ts';

/** The arguments of `project uncompile`. */
export const projectUncompileArgs = {
  project,
  format,
  ...fileTypeArgs,
  ...textArgs,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    required: true,
    description:
      'The compiled file to read back, or the folder of a compile to many files, as project compile -o names it.',
  },
  'suffix-files': {
    type: 'string',
    valueHint: 'every|last',
    description:
      "Which files of a compile to many files end with the compile format's Document suffix, as for project compile. every is the default.",
  },
  ...markdownStyleArgs,
  'fitting-style': yesNoOption(
    "For this run, whether text that a style fits, which writes no text of its own, comes back in that style, such as a list item in the project's list style. The default is yes.",
  ),
  group: {
    ...group,
    description:
      'The compile group that the files came from, as for project compile. Without this option, the command takes the group that the project kept at the last commit, or the Draft folder. selection stops the command, since the project keeps only the last selection.',
  },
  ...fixArgs,
  ...sideArgs,
  ...saving,
  'dry-run': {
    type: 'boolean',
    description:
      'Change nothing. Print where each change maps. Exit with 5 when the project changed the same words as a file, else with 1 when a person has to check a link or choose a side, else with 6 when a file has a change that the project does not have.',
  },
  json: {
    type: 'boolean',
    description:
      'Print the result as JSON: the report of where each change maps, with the files that the command writes and removes, and its warnings.',
  },
  yes: {
    ...yes.yes,
    description:
      'Move the pages of each file that went to the Trash, with no question. Use it in a script, or when an agent runs the command. It picks no fix.',
  },
  'no-input': {
    type: 'boolean',
    description:
      'Ask nothing, also in a terminal. Where a file went and its pages would move to the Trash, the command then changes nothing and exits with 1, unless --yes agrees. Each change that the command asks about stays out of the project, unless --fix names its fix, and the command exits with 1. Such a change comes with the ID of each of its fixes. The command asks about a setting that keeps a change out, a section that went whole, a text that several styles fit, a heading that changed in place with its text, a paragraph that may have moved, a file with the same bytes as another that may have moved, words that a tool after the compile changed too, a link that can go to more than one item, a comment whose words can be at more than one place, or a new heading whose place or title case the compile loses. Where the compile converts no links, two kinds of link of the project keep no other edit out, and the command names each. One that a file has as plain words beside a link of its own stays in the project. One whose words can be at more than one place goes out of it.',
  },
} satisfies ArgsDef;

/** The whole input of `project uncompile`, with the uncompile's options as the library takes them. */
export const projectUncompileInput = z.object({
  project: z.string(),
  format: z.string().optional(),
  ...fileTypeInput,
  ...textInput,
  output: z.string(),
  group: z.string().optional(),
  'suffix-files': uncompileOptionsSchema.shape.suffixFiles,
  ...markdownStyleInput,
  'fitting-style': z.enum(YES_NO).optional(),
  yes: z.boolean().optional(),
  'no-input': z.boolean().optional(),
  ...fixInput,
  ...sideInput,
  ...savingInput,
});

/** Says the lines of the report on stdout. */
function sayLines(lines: readonly string[]): void {
  for (const line of lines) {
    process.stdout.write(`${line}\n`);
  }
}

/**
 * The exit code of a dry run: a conflict where the project changed the same words as a file, and a
 * failure where a person has to check a link or choose a side, as the run gives them. Else it is a difference where a
 * file has a change that the project does not have.
 */
function dryRunExit(report: DriftReport, isOpen: boolean): ExitCode {
  if (report.conflicts.length > 0) {
    return EXIT.conflict;
  }
  if (report.linksLeft !== undefined || isOpen) {
    return EXIT.failed;
  }
  return drifted(report) ? EXIT.difference : EXIT.done;
}

/**
 * Runs `project uncompile` on its input, and gives back its exit code.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the order of the compile from.
 */
export async function runProjectUncompile(
  args: z.infer<typeof projectUncompileInput>,
  order: OrderReader,
): Promise<ExitCode> {
  const folder = await wholeFolder(path.resolve(args.project), diskCalls);
  return await inRun(() => inWords(folder, () => uncompiled(args, order)));
}

/**
 * The exit code of a run that saves. A conflict is the specific cause, so it comes before the failure
 * of a change that cannot map back.
 */
function savedExit({ conflicts }: DriftReport, isFailed: boolean): ExitCode {
  if (conflicts.length > 0) {
    return EXIT.conflict;
  }
  return isFailed ? EXIT.failed : EXIT.done;
}

/** Says what a dry run found: its lines on stdout and its warnings on stderr, or all as JSON. */
function sayDryRun(
  asJson: boolean | undefined,
  more: { report: DriftReport; sides?: readonly SideQuestion[] },
  lines: readonly string[],
  warnings: readonly string[],
): void {
  if (asJson) {
    printJson({ dryRun: true, ...more, ...(warnings.length > 0 ? { warnings } : {}) });
    return;
  }
  sayLines(lines);
  for (const warning of warnings) {
    process.stderr.write(`${warning}\n`);
  }
}

/** The errors of the library, in the words of this command. */
async function inWords<Result>(folder: string, work: () => Promise<Result>): Promise<Result> {
  try {
    return await inCommandWords(work);
  } catch (error) {
    if (error instanceof NoRepositoryError && error.folder === folder) {
      throw new UsageError(
        `${error.message} The command compares the files with the compile at the last commit. Put the project in a git repository with git init, commit it with git add and git commit, then run the command again.`,
        ['project'],
      );
    }
    if (error instanceof NoCompiledFilesError) {
      throw new UsageError(
        `${error.message} Give the folder that project compile wrote the files to. If the files went on purpose, move their pages to the Trash in the project.`,
        ['output'],
      );
    }
    throw error;
  }
}

/**
 * Goes on only on a yes where a file went, since its pages then move to the Trash. With nobody to ask,
 * the error names the pages.
 *
 * @throws {@link NoYesError} When there is no yes. Nothing is written.
 */
async function trashAhead(
  { from, report }: UncompileChanges,
  args: Asking & FixAsking,
): Promise<void> {
  const ids = report.gone.flatMap(({ items, reasons }) =>
    reasons === undefined ? items.map(({ item }) => item) : [],
  );
  if (ids.length === 0) {
    return;
  }
  const { model } = from.models;
  const names = listed(await itemNames(ids, model.project.binder, model.documents.promises), 'and');
  const went = `The compiled files of these pages went: ${names}.`;
  try {
    await goAhead(`${went} Move the pages to the Trash?`, args);
  } catch (error) {
    throw error instanceof NoYesError && !isAsking(args)
      ? new NoYesError(`${went} The command moves the pages to the Trash. ${error.message}`)
      : error;
  }
}

/**
 * The changes, with the fix of each choice that the command line gives or that the person picks. All
 * the questions read one line of answers. A dry run changes nothing, so it asks nothing.
 */
async function askedChanges(
  read: UncompileRead,
  args: FixAsking & { fix: readonly string[]; side: readonly string[] },
  last: TextRecords | undefined,
): Promise<UncompileChanges & { sides: ReadBySides }> {
  const answers = terminalAnswers();
  try {
    const asking = askingSides(args, answers);
    const sides =
      last === undefined
        ? { read, questions: [], written: [] }
        : await readBySides(read, { last, ...asking });
    checkSides(asking.answers, sides.questions);
    const found = await uncompileChanges(sides.read, givenFixes(args.fix, args, answers), {
      howToTakeOut: `${askedAgain(args)}, or give the --fix that takes it out`,
    });
    return { ...found, sides };
  } finally {
    answers.close();
  }
}

/**
 * The full path of the file or the folder that a compile writes, by the output that the command line
 * gives, so that the uncompile reads what the compile with the same output wrote.
 *
 * @param dir - The project's `.scriv` folder, or the `.scrivx` file in it.
 * @param output - The output, as the command line gives it.
 */
export async function compiledOutput(dir: string, output: string): Promise<string> {
  const file = outputFile(output, dir);
  const isFolder = file === output || targetFileField(await projectAt(dir)) !== undefined;
  return path.resolve(isFolder ? output : file);
}

/** Runs the uncompile, as `runProjectUncompile` does, inside the run that holds what it reads. */
async function uncompiled(
  args: z.infer<typeof projectUncompileInput>,
  order: OrderReader,
): Promise<ExitCode> {
  const fittingStyle = yesNo(args['fitting-style']);
  const kept: string[] = [];
  const read = await readUncompile({
    project: args.project,
    output: await compiledOutput(args.project, args.output),
    fileSystem: diskCalls,
    order,
    asked: askedFormat(args),
    options: {
      ...textOptions(args),
      suffixFiles: args['suffix-files'],
      markdownStyle: markdownStyleOf(args),
      ...(fittingStyle === undefined ? {} : { fittingStyle }),
    },
    groupOf: (last) => comparedGroupOf(last, args.group, (message) => void kept.push(message)),
    home: () => os.homedir(),
  });
  await stopOnNoFiles(read);
  const last = await order.lastTexts?.(read.given.output);
  const found = await askedChanges(read, args, last);
  const { report, open, unsure, sides } = found;
  const openSides = sides.questions.filter(({ taken }) => taken === undefined);
  const more = { report, ...(sides.questions.length > 0 ? { sides: sides.questions } : {}) };
  const { tooLarge, toolFiles } = read;
  const lines = [...found.lines, ...(isAsking(args) ? [] : choiceLines(open))];
  const warned = [
    ...kept,
    ...tooLarge.map(tooLargeLine),
    ...unsure.map((file) => unsureLine(file, 'moved', args, true)),
    ...toolFiles.map(toolFileLine),
    ...openSides.map((question) => openSideLine(question, howToChoose(args)(question))),
    ...sides.written.map(writtenLine),
    ...outsidePictures(read.models.held, read.models.last),
  ];
  if (args['dry-run']) {
    const warnings = await uncompileWarnings(read, found);
    const escaped = await escapedWarnings(read, found);
    sayDryRun(args.json, more, lines, [...warned, ...warnings, ...escaped]);
    const exit = dryRunExit(report, openSides.length > 0);
    return exit === EXIT.done && toolFiles.length > 0 ? EXIT.difference : exit;
  }
  await trashAhead(found, args);
  let keep: (() => Promise<void>) | undefined;
  const { saved, warnings, isWhole } = await applyUncompile(read, found, {
    removeLeftovers: args['remove-leftovers'],
    async beforeWrite(cameIn, texts) {
      sayLines(args.json ? [] : lines);
      if (order.takesIn !== undefined) {
        const taken = await uncompileTaken(read, found, last ?? NO_RECORDS, cameIn, texts);
        keep = await order.takesIn(taken.whole, taken.records);
      }
    },
    looksOutside: looksInChild(),
  });
  await keep?.();
  tell(saved, args, { more, warnings: [...warned, ...warnings] });
  return savedExit(report, !isWhole || openSides.length > 0);
}

/** What the help of `project uncompile` says that it does. */
export const PROJECT_UNCOMPILE =
  'Read the compiled files back into the project. The command compares each file with the compile of the project at the last git commit, and prints where each change maps. Then it makes each change that maps back, and saves. Before it writes new text over an item\'s text, it takes a snapshot of that text, titled "Pre-Uncompile Overwrite". With --dry-run, it prints only where each change maps.';

/** `project uncompile`. */
export const uncompileCommand = defineInputCommand({
  name: 'scriv-tools project uncompile',
  meta: { description: PROJECT_UNCOMPILE },
  args: projectUncompileArgs,
  input: projectUncompileInput,
  run: (_context, args) => runProjectUncompile(args, SCRIVENER_ORDER_READER),
});
