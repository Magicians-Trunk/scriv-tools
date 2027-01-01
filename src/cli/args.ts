/** What the commands share: the arguments most take. */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { goAhead, noInput, yes } from '@magicians/command-line/questions';
import type { Asking } from '@magicians/command-line/questions';
import { z } from 'zod';
import type { EditingModel } from '../edit/editable.ts';
import { alertStyles } from '../markdown/verbatim-styles.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { ChosenRoles, StyleRoles } from '../markdown/style-mapping.ts';
import { NoMatchError, SelectorError } from '../binder/selector.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import { FILE_TYPES, fileTypeName, fileTypeSchema } from '../compile/file-type.ts';
import type { FileType } from '../compile/file-type.ts';
import { CONTENTS_LISTS, PAGES_NESTINGS } from '../compile/table-of-contents.ts';
import type { ContentsChoices, PagesNesting } from '../compile/table-of-contents.ts';
import { diskCalls } from '../project/local-files.ts';
import type { Project } from '../project/project.ts';
import { leftoversToRemove } from '../project/sitting-files.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import { compileOptionsSchema } from '../compile/compile.ts';
import { asksInChild } from './looks-in-child.ts';
import type { SaveOutput } from './saving.ts';

/** The project that a command acts on: its first argument. */
export const project = {
  type: 'positional',
  description: 'The project: its .scriv folder, or the .scrivx file in the .scriv.',
  required: true,
} as const;

/** The compile format that a command's compiled text comes from. */
export const format = {
  type: 'string',
  valueHint: 'format',
  description:
    'The compile format, by its name, file name or path. If you do not give one, the command uses the format of the last compile.',
} as const;

/** Each file type, with its name in the compile window. */
const FILE_TYPE_HELP = FILE_TYPES.map((type) => `${type} is ${fileTypeName(type)}`).join(', ');

/** The file type that a command's compiled text is for. */
export const fileTypeArgs = {
  'file-type': {
    type: 'string',
    valueHint: 'type',
    description: `The file type that the compile writes its Markdown for: ${FILE_TYPE_HELP}. The compile writes Markdown for each type, and another tool makes the final file. If you do not give one, the command uses mmd where the compile format has it, else the one type that the format has, else the current type of the project. With no --format, it uses the last compile format of the type.`,
  },
} as const;

/** The file type in a command's whole input. */
export const fileTypeInput = { 'file-type': fileTypeSchema.optional() };

/** The compile format and the file type that a command line asks for. */
export const askedFormat = (args: {
  format?: string | undefined;
  'file-type'?: FileType | undefined;
}): FormatRequest => ({ format: args.format, fileType: args['file-type'] });

/**
 * What `read` gives for an option that takes a selector. It tells a selector error it stops on as
 * that option's, with the option's own usage, and one that names nothing as not found. Any other
 * error stops as its code threw it.
 */
export async function asOption<Value>(option: string, read: () => Promise<Value>): Promise<Value> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof SelectorError)) {
      throw error;
    }
    const exit = error instanceof NoMatchError ? EXIT.notFound : EXIT.usage;
    throw new UsageError(error.message, [option], exit);
  }
}

/** A path that a command keeps or writes to: empty text names no file or folder, so it stops. */
export const pathInput = z.string().min(1, 'it takes a path, not empty text');

/** What the JSON file an option names holds. A file that is not JSON stops, as the option's. */
export async function jsonFile(
  option: string,
  file: string,
): Promise<ReturnType<typeof JSON.parse>> {
  const text = await diskCalls.readFile(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError(`${file} does not hold valid JSON. --${option} takes a JSON file.`, [
      option,
    ]);
  }
}

/** The words that an option of yes or no takes. */
export const YES_NO = ['yes', 'no'] as const;

/** A word of {@link YES_NO}. */
export type YesNo = (typeof YES_NO)[number];

/** The word of {@link YES_NO} that says yes. */
const [YES] = YES_NO;

/**
 * What `yes` or `no` says, as true or false. Each command takes the option as `z.enum(YES_NO)`, so
 * its value is one of the two words. An option that the command line leaves out, with no default,
 * says nothing.
 */
export function yesNo(value: YesNo): boolean;
export function yesNo(value: YesNo | undefined): boolean | undefined;
export function yesNo(value: YesNo | undefined): boolean | undefined {
  return value === undefined ? undefined : value === YES;
}

/** One of the values an option takes, when the command line has it. Anything else stops. */
export function oneOf<Value extends string>(
  option: string,
  values: readonly Value[],
  given: string | undefined,
): Value | undefined {
  if (given === undefined) {
    return undefined;
  }
  const found = values.find((value) => value === given);
  if (!found) {
    throw new UsageError(`--${option} takes one of these values: ${values.join(', ')}.`, [option]);
  }
  return found;
}

/** A whole number as a command line writes one: decimal digits alone, with no leading zero. */
const DIGITS = /^(?:0|[1-9]\d*)$/;

/**
 * The whole number from 0 that `value` writes in decimal digits alone, or nothing when it writes
 * none. What else `Number` reads, such as `""`, ` 2`, `007`, `2.0`, `1e1` or `0x2`, writes none.
 */
export function wholeNumber(value: string): number | undefined {
  const number = DIGITS.test(value) ? Number(value) : Number.NaN;
  return Number.isSafeInteger(number) ? number : undefined;
}

/** A count an option gives: a whole number, from 0. */
export function count(option: string, value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const number = wholeNumber(value);
  if (number === undefined) {
    throw new UsageError(`--${option} takes a whole number, from 0.`, [option]);
  }
  return number;
}

/** Says what the compile warns of, a line to itself on stderr. */
export const printWarning = ({ message }: CompileWarning) =>
  void process.stderr.write(`${message}\n`);

/** An option that takes a string, with the hint and the description that its help shows. */
const stringOption = (valueHint: string, description: string) =>
  ({ type: 'string', valueHint, description }) as const;

/** The author's names, for the placeholders where the compile metadata has none. */
const author = {
  author: stringOption(
    'name',
    "The author's name. <$author> writes it where the compile metadata has no author.",
  ),
  'author-first-name': stringOption(
    'name',
    "The author's first name. <$forename> writes it where the compile metadata has none.",
  ),
  'author-last-name': stringOption(
    'name',
    "The author's last name. <$surname> writes it where the compile metadata has none.",
  ),
} as const;

/** The language of the dates and the number words. */
const language = {
  language: stringOption(
    'code',
    'The language and region of the dates, the times and the number words, such as fr-FR. The default follows LANG.',
  ),
} as const;

/** The compile's options for the names `author` gives. */
const authorNames = (args: {
  author?: string | undefined;
  'author-first-name'?: string | undefined;
  'author-last-name'?: string | undefined;
}) => ({
  author: args.author,
  forename: args['author-first-name'],
  surname: args['author-last-name'],
});

/** The JSON file that names the styles for each part of Markdown. */
export const mapping = {
  type: 'string',
  valueHint: 'file',
  description:
    'A JSON file that names the styles for a quote, a code block, a code span, strong text and emphasis, such as {"quote":"Aside"}. ' +
    "Without it, the command uses Scrivener's names for these styles. Headings come from the stylesheet.",
} as const;

/**
 * Which style means what in a model's stylesheet, with what a mapping file chooses, or else what
 * `kept` chooses.
 */
export async function rolesOf(
  model: Pick<EditingModel, 'project'>,
  file: string | undefined,
  kept: ChosenRoles = {},
): Promise<StyleRoles> {
  const chosen: ChosenRoles = file ? await jsonFile('mapping', file) : kept;
  return styleRoles(model.project, chosen);
}

/**
 * Which style means what in the Markdown form of an item, as `rolesOf` gives it, with the styles that the
 * compile writes as alerts.
 */
export async function formRolesOf(
  model: Pick<EditingModel, 'project'>,
  file: string | undefined,
): Promise<StyleRoles> {
  const roles = await rolesOf(model, file);
  const alerts = await alertStyles(model.project);
  return alerts === undefined ? roles : { ...roles, alerts };
}

/** A positional argument that a command needs. */
export const argument = (description: string) =>
  ({ type: 'positional', description, required: true }) as const;

/** An option that takes yes or no. */
export const yesNoOption = (description: string) =>
  ({ type: 'string', valueHint: 'yes|no', description }) as const;

/** The place an item takes among its parent's children, by an option that gives it. */
export const place = (what: string, where: string) =>
  ({
    type: 'string',
    valueHint: 'number',
    description: `The place of ${what} ${where}, from 0. If you do not give it, ${what} goes last.`,
  }) as const;

/** An option that names an item by a selector. */
export const selectorOption = (description: string) =>
  ({ type: 'string', valueHint: 'selector', description }) as const;

/** The options of a command that asks before it deletes: `--yes`, and `--no-input`. */
export const asksFirst = { ...yes, ...noInput } as const;

/** The input of {@link asksFirst}. */
export const asksFirstInput = {
  yes: z.boolean().default(false),
  'no-input': z.boolean().optional(),
};

/**
 * Goes on only on a yes to the delete of `what`, which nobody can undo. The command calls it after
 * it checks what it deletes, and before it writes anything. With `--dry-run`, it asks nothing, as
 * the command then deletes nothing.
 */
export async function deleteAhead(
  what: string,
  input: Asking & Pick<SaveOutput, 'dry-run'>,
  more = '',
): Promise<void> {
  if (input['dry-run'] !== true) {
    await goAhead(`Delete ${what}?${more} You cannot undo a delete.`, input);
  }
}

/**
 * Like {@link deleteAhead}, for a command that saves the project after the delete: it first stops
 * on the files that writes cut short left beside the project, unless `--remove-leftovers` tells the
 * save to remove them. So the command asks nothing that its save would then refuse.
 *
 * @throws {@link LeftoverWritesError} When writes cut short left files beside the project, and the
 *   command has no `--remove-leftovers`. The command then asks nothing and writes nothing.
 */
export async function deleteAheadOfSave(
  what: string,
  input: Asking & Pick<SaveOutput, 'dry-run' | 'remove-leftovers'>,
  saved: Pick<Project, 'dir' | 'files' | 'fileSystem'>,
  more = '',
): Promise<void> {
  await leftoversToRemove(saved, input['remove-leftovers']);
  await deleteAhead(what, input, more);
}

/** The options of a compile that choose what `<$toc>` lists, how it nests and whether it links. */
const contents = {
  contents: stringOption(
    'headings|pages',
    'What <$toc> lists: headings, the headings of the text down to Contents Depth, or pages, a link to each file of a compile to many files. Defaults to headings.',
  ),
  'contents-links': stringOption(
    'yes|no',
    'Whether each entry of the list that <$toc> writes links to its heading or page. Defaults to yes.',
  ),
  'pages-nesting': stringOption(
    'binder|headings',
    "How a list of pages nests: binder, as the first item of each page nests in the binder, or headings, by the level of each page's top heading, down to Contents Depth. Defaults to binder.",
  ),
  'pages-depth': stringOption(
    'number',
    'With --pages-nesting binder, how many levels the list of pages takes in, from its top. It leaves out the pages further down, as Contents Depth leaves out headings. Defaults to every level.',
  ),
} as const;

/**
 * The library's value that an option gives in lowercase, when the command line has it. Anything
 * else stops.
 */
function lowercaseOf<Value extends string>(
  option: string,
  values: readonly Value[],
  given: string | undefined,
): Value | undefined {
  const found = oneOf(
    option,
    values.map((value) => value.toLowerCase()),
    given,
  );
  return values.find((value) => value.toLowerCase() === found);
}

/** The arguments of the options that choose a compile's table of contents. */
interface ContentsArgs {
  contents?: string | undefined;
  'contents-links'?: YesNo | undefined;
  'pages-nesting'?: string | undefined;
  'pages-depth'?: string | undefined;
}

/** The choices of a compile's table of contents that the command line gives. */
function contentsChoices(args: ContentsArgs): Partial<ContentsChoices> {
  const list = lowercaseOf('contents', CONTENTS_LISTS, args.contents);
  const links = yesNo(args['contents-links']);
  const by = lowercaseOf('pages-nesting', PAGES_NESTINGS, args['pages-nesting']);
  const depth = count('pages-depth', args['pages-depth']);
  if (depth === 0) {
    throw new UsageError('--pages-depth takes a whole number, from 1.', ['pages-depth']);
  }
  if (depth !== undefined && by === 'Headings') {
    throw new UsageError(
      '--pages-depth limits a list of pages that nests by the binder. A list that nests by headings goes down to Contents Depth.',
      ['pages-depth'],
    );
  }
  const nesting: PagesNesting | undefined =
    by === 'Headings'
      ? { by }
      : by || depth !== undefined
        ? { by: 'Binder', ...(depth === undefined ? {} : { depth }) }
        : undefined;
  return {
    ...(list ? { list } : {}),
    ...(links === undefined ? {} : { links }),
    ...(nesting ? { nesting } : {}),
  };
}

/** The options of a compile's text: the author's names, the language, and what `<$toc>` lists and how. */
export const textArgs = {
  ...author,
  ...language,
  ...contents,
  'refuse-outside-files': {
    type: 'boolean',
    description:
      'Stop on an image or a text file outside the project that the text names, and on a file of the project that is a link out of it. Without it, the compile takes the file, and names it on stderr.',
  },
} as const;

/** The compile's options for what `textArgs` give. */
export const textOptions = (
  args: Parameters<typeof authorNames>[0] &
    ContentsArgs & {
      language?: string | undefined;
      'refuse-outside-files'?: boolean | undefined;
    },
) => ({
  ...authorNames(args),
  language: args.language,
  contents: contentsChoices(args),
  refusesOutsideFiles: args['refuse-outside-files'],
  asksDisks: asksInChild(),
});

/**
 * The input of {@link textArgs}: the author's names, as the compile's options take them, and the
 * choices of `<$toc>` as the command line writes them, which {@link textOptions} reads.
 */
export const textInput = {
  author: compileOptionsSchema.shape.author,
  'author-first-name': compileOptionsSchema.shape.forename,
  'author-last-name': compileOptionsSchema.shape.surname,
  language: compileOptionsSchema.shape.language,
  contents: z.string().optional(),
  'contents-links': z.enum(YES_NO).optional(),
  'pages-nesting': z.string().optional(),
  'pages-depth': z.string().optional(),
  'refuse-outside-files': compileOptionsSchema.shape.refusesOutsideFiles,
};

/** An option that takes no value, with the description that its help shows. */
export const json = (description: string) => ({ type: 'boolean', description }) as const;

/** What a merge says of a conflict, as its help gives it. */
export const CONFLICTS =
  'Where both changed the same thing, ours stays, the command prints the conflict, and it fails with exit code 5.';

/**
 * The exit code of a command that `conflicts` came from: a conflict, if anything conflicted. To
 * git, a merge driver's conflict is any code but 0, and a code above 128 is a crash.
 */
export const failOn = (conflicts: readonly unknown[]): ExitCode =>
  conflicts.length > 0 ? EXIT.conflict : EXIT.done;
