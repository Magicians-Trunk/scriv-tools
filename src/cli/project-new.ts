/** The command that makes a new project, blank or from a template. */
import type { ArgsDef, CommandContext } from 'citty';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { UsageError } from '@magicians/command-line/errors';
import { checkInput } from '@magicians/command-line/input';
import * as path from 'pathe';
import { z } from 'zod';
import {
  createFromTemplate,
  fromTemplateOptionsSchema,
  readTemplate,
} from '../project/template.ts';
import { TEMPLATE_AUTHOR_FIELDS, templateAuthorSchema } from '../project/template-placeholders.ts';
import type { TemplateAuthor } from '../project/template-placeholders.ts';
import { diskCalls, machineDevice } from '../project/local-files.ts';
import { createProject, writeInPlace } from '../project/new-project.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { changedSteps, makeSteps } from '../project/save-steps.ts';
import { takeInFrom } from '../compile/take-in.ts';
import { originOn } from '../project/open-project.ts';
import { projectNameOf } from './typed-endings.ts';
import { jsonFile } from './args.ts';
import { tell, writing, writingInput, wrote } from './saving.ts';
import { defineInputCommand } from './input-command.ts';

/** The option that gives each of the author's details, by the detail. */
const AUTHOR_OPTIONS = {
  firstName: 'author-first-name',
  lastName: 'author-last-name',
  fullName: 'author-full-name',
  initial: 'author-initial',
  street: 'author-street',
  city: 'author-city',
  ZIP: 'author-zip',
  state: 'author-state',
  country: 'author-country',
  phoneNumber: 'author-phone-number',
  email: 'author-email',
} as const satisfies Record<keyof TemplateAuthor, `author-${string}`>;

/** An option that gives one of the author's details. */
type AuthorOption = (typeof AUTHOR_OPTIONS)[keyof TemplateAuthor];

/** The schema of each author option: the schema of its detail. */
type AuthorInput = {
  [
    Field in keyof TemplateAuthor as (typeof AUTHOR_OPTIONS)[Field]
  ]: (typeof templateAuthorSchema.shape)[Field];
};

/** The author options, in the order of the details. */
const AUTHOR_OPTION_NAMES = TEMPLATE_AUTHOR_FIELDS.map((field) => AUTHOR_OPTIONS[field]);

const authorOptions = Object.fromEntries(
  TEMPLATE_AUTHOR_FIELDS.map((field) => [
    AUTHOR_OPTIONS[field],
    { type: 'string', description: `The text for <$template_${field}>.` } as const,
  ]),
);

/** The input of the author options, each a detail as the library takes it. */
const authorInput = Object.fromEntries(
  TEMPLATE_AUTHOR_FIELDS.map((field) => [AUTHOR_OPTIONS[field], templateAuthorSchema.shape[field]]),
) as AuthorInput;

/** The author's details that the file of `--author-file` gives, as the library takes them. */
const authorFileInput = z.object({ 'author-file': templateAuthorSchema });

/**
 * The author's details that `--author-file` gives: a JSON object of the author fields, each one
 * text. A value or a key that the schema of the author refuses stops the command, and the error
 * names each one in the file. The command refuses the per-field options beside it, as the file
 * takes their place.
 */
async function authorFile(file: string, input: Pick<ProjectNewInput, AuthorOption>) {
  const beside = AUTHOR_OPTION_NAMES.filter((option) => input[option] !== undefined);
  if (beside.length > 0) {
    const options = beside.map((option) => `--${option}`).join(', ');
    throw new UsageError(
      `--author-file replaces ${options}. Give the file or the options, not both.`,
      ['author-file', ...beside],
    );
  }
  const given = { 'author-file': await jsonFile('author-file', file) };
  return checkInput('scriv-tools project new', authorFileInput, given, projectNewArgs)[
    'author-file'
  ];
}

/** A dry run, and the result as JSON, of a command that makes a project, which gives its folder. */
export const making = {
  'dry-run': {
    type: 'boolean',
    description: 'Write nothing. Print the folder of the project that the command would make.',
  },
  json: {
    type: 'boolean',
    description:
      'Print the result as JSON: the folder of the project that the command makes, as written, and its warnings.',
  },
  quiet: writing.quiet,
} as const;

/** The arguments of `project new`. */
const projectNewArgs = {
  name: {
    type: 'positional',
    description: 'The name of the project, with or without .scriv at its end.',
    required: true,
  },
  folder: {
    type: 'string',
    valueHint: 'path',
    description:
      'The folder for the project. If you do not give it, the project goes in the current folder.',
  },
  template: {
    type: 'string',
    valueHint: 'file',
    description:
      'A project template (.scrivtemplate) to make the project from, in place of a blank project.',
  },
  ...authorOptions,
  'author-file': {
    type: 'string',
    valueHint: 'file',
    description: `A JSON file with the details of the author, in place of the --author options: ${TEMPLATE_AUTHOR_FIELDS.join(', ')}.`,
  },
  'keep-placeholders': {
    type: 'boolean',
    description: 'Do not fill the placeholders of the template. They stay as they are.',
  },
  ...making,
} satisfies ArgsDef;

/** The options of `project new` that fill the placeholders of a template, so take `--template`. */
const TEMPLATE_OPTIONS = [...AUTHOR_OPTION_NAMES, 'author-file', 'keep-placeholders'] as const;

/** The input of `project new`, each value as the library takes it. */
const projectNewValues = z.object({
  name: z.string(),
  folder: z.string().optional(),
  template: z.string().optional(),
  ...authorInput,
  'author-file': z.string().optional(),
  'keep-placeholders': fromTemplateOptionsSchema.shape.keepPlaceholders,
  ...writingInput,
});

/** The input of `project new`. See `projectNewInput`. */
type ProjectNewInput = z.infer<typeof projectNewValues>;

/** Refuses each option that fills the placeholders of a template, when no template is given. */
function placeholdersTakeTemplate(
  input: ProjectNewInput,
  context: z.core.$RefinementCtx<ProjectNewInput>,
): void {
  if (input.template !== undefined) {
    return;
  }
  for (const option of TEMPLATE_OPTIONS) {
    if (input[option] !== undefined) {
      context.addIssue({ code: 'custom', path: [option], message: 'it takes --template' });
    }
  }
}

/**
 * The whole input of `project new`, with the author's details as the library takes them. The
 * options that fill the placeholders of a template take `--template`.
 */
const projectNewInput = projectNewValues.superRefine(placeholdersTakeTemplate);

/** The author's details that the author options give, each one that the command line has. */
const authorOf = (input: Pick<ProjectNewInput, AuthorOption>): TemplateAuthor =>
  Object.fromEntries(
    TEMPLATE_AUTHOR_FIELDS.map((field) => [field, input[AUTHOR_OPTIONS[field]]]).filter(
      ([, value]) => value !== undefined,
    ),
  );

/** Files in memory that hold what the disk has at a path, for a dry run to write in. */
async function heldFrom(at: string): Promise<FileCalls> {
  const files = memoryFiles([], [], originOn(diskCalls));
  await takeInFrom(files, diskCalls, at);
  return files.promises;
}

/** Runs `project new` on its input. */
async function runProjectNew(
  _context: CommandContext<typeof projectNewArgs>,
  args: ProjectNewInput,
) {
  const folder = path.resolve(args.folder ?? process.cwd());
  const name = projectNameOf(args.name);
  if (args.template === undefined) {
    // The project takes shape in memory, which then goes to the disk as a save writes it.
    const made = memoryFiles([], [], originOn(diskCalls));
    await takeInFrom(made, diskCalls, path.join(folder, `${name}.scriv`));
    // A compile of a blank project writes a link as its words.
    const options = { convertLinks: false };
    const { dir } = await createProject(folder, name, await machineDevice(), made, options);
    const steps = changedSteps(made);
    if (!args['dry-run']) {
      await writeInPlace(dir, diskCalls, () => makeSteps(made, diskCalls, steps));
    }
    tell(wrote([dir]), args);
    return;
  }
  const author =
    args['author-file'] === undefined
      ? authorOf(args)
      : await authorFile(args['author-file'], args);
  const { dir } = await createFromTemplate(
    folder,
    name,
    await readTemplate(args.template),
    {
      device: await machineDevice(),
      author,
      keepPlaceholders: args['keep-placeholders'],
    },
    args['dry-run'] ? await heldFrom(path.join(folder, `${name}.scriv`)) : diskCalls,
  );
  tell(wrote([dir]), args);
}

/** Makes a new project, blank or from a template, and prints its path. */
export const projectNewCommand = defineInputCommand({
  name: 'scriv-tools project new',
  meta: {
    description:
      'Make a new project, blank or from a template, and print its path. ' +
      'A blank project has styles of its own. ' +
      'A blank project holds three compile formats: Default, GitHub and MultiMarkdown. ' +
      'It compiles with GitHub, which writes Markdown for a repository, with Pandoc syntax and code in fences. ' +
      'A new project has no metadata, so its compile starts with the text.',
  },
  args: projectNewArgs,
  input: projectNewInput,
  run: runProjectNew,
});
