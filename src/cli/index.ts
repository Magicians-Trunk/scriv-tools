/**
 * `scriv-tools/cli`: the parts of the command line that another tool builds its own commands on.
 *
 * - The commands that run a project's compile: what each takes, what its help says, and its
 *   run, which takes the order of the compile from an {@link OrderReader}.
 * - The setup of a git repository, which takes the `.gitignore` lines that the tool needs.
 * - How a command opens a project, saves it and says what it wrote.
 * - How a command declares its input.
 */
export { markdownStyleOf } from './markdown-style-args.ts';
export { askedFormat, fileTypeArgs, fileTypeInput } from './args.ts';
export { format, pathInput, printWarning, project, wholeNumber, YES_NO, yesNo } from './args.ts';
export { formatInput } from './format-options.ts';
export {
  gitSetup,
  gitSetupArgs,
  gitSetupInput,
  gitStatus,
  gitStatusArgs,
  gitStatusInput,
  runGitSetup,
  runGitStatus,
} from './git.ts';
export { placeInKept } from './kept-folder.ts';
export { quoted } from '../git/shell-quote.ts';
export type { IgnoreRule, SetupTool } from '../git/ignore-rules.ts';
export {
  defineInputCommand,
  repeatedInput,
  repeatedOption,
  TOOL_ARGUMENTS,
  toolArgumentsInput,
  valuesOf,
} from './input-command.ts';
export type { RepeatedValue } from './input-command.ts';
export { takeInFormat, takeInOutside } from '../compile/take-in.ts';
export { projectAt } from './opened.ts';
export { asksInChild, looksInChild } from './looks-in-child.ts';
export { isOnDisk, outputFile, writeOnDisk } from './on-disk.ts';
export { previewing, previewingInput, tell, writing, writingInput, wrote } from './saving.ts';
export type { SaveOutput, Told } from './saving.ts';
export type {
  MayWrite,
  OrderReader,
  TextsIn,
  WholeCompile,
  WriteOne,
} from '../compile/order-reader.ts';
export { checkItemIngest, runItemIngest } from './text.ts';
export { ITEM_EXPORT, itemExportArgs, itemExportInput, runItemExport } from './item-export.ts';
export { ITEM_INGEST, itemIngestArgs, itemIngestInput } from './item-ingest-args.ts';
export { toolErrors } from './tool-errors.ts';
export {
  PROJECT_UNCOMPILE,
  projectUncompileArgs,
  projectUncompileInput,
  compiledOutput,
  runProjectUncompile,
} from './uncompile.ts';
export { ITEM_READ, itemReadArgs, itemReadInput, runItemRead } from './item-read.ts';
export {
  outputWord,
  PROJECT_COMPILE,
  projectCompileArgs,
  projectCompileInput,
  runProjectCompile,
} from './whole.ts';
export { givenReadings, readingArgs, readingInput } from './reading-questions.ts';
