/** `project choices`: the choices that the project keeps for its compiles, as JSON. */
import type { ArgsDef, CommandContext } from 'citty';
import { checkInput } from '@magicians/command-line/input';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import {
  compileChoicesSchema,
  readCompileChoices,
  setCompileChoices,
} from '../compile/compile-choices.ts';
import { compileFilterSchema } from '../compile/compile-settings.ts';
import { fileTypeFor } from '../compile/compiled-format.ts';
import { findFormatFile } from '../compile/compile-format.ts';
import { changeContents, hasContents } from '../compile/contents-change.ts';
import { MULTIMARKDOWN, usualFileType } from '../compile/file-type.ts';
import { readFormatChoices } from '../compile/format-choices.ts';
import { changeMatter } from '../compile/matter-choices.ts';
import type { MatterChoices } from '../compile/matter-choices.ts';
import { noKey } from '../compile/schema-refusals.ts';
import { DEEPEST_HEADER_LEVEL } from '../compile/style-look.ts';
import { contentsSettingsSchema, readContents } from '../compile/table-of-contents.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import type { Project } from '../project/project.ts';
import { askedFormat, fileTypeArgs, fileTypeInput, format, jsonFile, project } from './args.ts';
import { defineInputCommand } from './input-command.ts';
import { projectAt } from './opened.ts';
import { save, saving, savingInput } from './saving.ts';

/** The arguments of `project choices`. */
const projectChoicesArgs = {
  project,
  set: {
    type: 'string',
    valueHint: 'file',
    description:
      'A JSON file with some or all of the choices, in the form that this command prints. The choices in the file change, and the command saves the project. null takes off the filter, the front matter or the back matter.',
  },
  format: {
    ...format,
    description: `The compile format whose front and back matter the command prints and changes. ${format.description}`,
  },
  ...fileTypeArgs,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `project choices`. */
const projectChoicesInput = z.object({
  project: z.string(),
  set: z.string().optional(),
  format: z.string().optional(),
  ...fileTypeInput,
  ...savingInput,
});

type ChoicesInput = z.infer<typeof projectChoicesInput>;

/**
 * The choices that the file of `--set` changes. The file leaves out each choice that stays. `null`
 * takes off a filter or a folder, since JSON has no value for none.
 */
const choicesFileInput = z.object({
  set: compileChoicesSchema.partial().extend({
    filter: compileFilterSchema.nullable().optional(),
    frontMatter: z.string().nullable().optional(),
    backMatter: z.string().nullable().optional(),
    lockFrontMatter: z.boolean().optional(),
    lockBackMatter: z.boolean().optional(),
    tableOfContents: z
      .strictObject(
        {
          ...contentsSettingsSchema.shape,
          depth: contentsSettingsSchema.shape.depth.min(1).max(DEEPEST_HEADER_LEVEL),
        },
        { error: noKey('the table of contents') },
      )
      .partial()
      .optional(),
  }),
});

/**
 * The choices in the file that `--set` names. A value or a key that the schema of the choices refuses
 * stops the command, and the error names each one in the file.
 */
async function choicesOf(file: string) {
  const given = { set: await jsonFile('set', file) };
  return checkInput('scriv-tools project choices', choicesFileInput, given, projectChoicesArgs).set;
}

/** The front and back matter of a format, or none where the project has no format to compile with. */
async function matterOf(held: Project, args: ChoicesInput): Promise<MatterChoices> {
  try {
    const found = await findFormatFile(held, askedFormat(args));
    const type =
      args['file-type'] ??
      usualFileType(found.model, held.compileSettings?.currentFileType) ??
      MULTIMARKDOWN;
    const {
      frontMatter,
      backMatter,
      lockFrontMatter = false,
      lockBackMatter = false,
    } = readFormatChoices(held, found, type);
    return { frontMatter, backMatter, lockFrontMatter, lockBackMatter };
  } catch (error) {
    if (args.format === undefined && error instanceof NotFoundError) {
      return {};
    }
    throw error;
  }
}

/** The Table of Contents settings that the project holds, of those that the command changes. */
function contentsOf(held: Project) {
  if (!hasContents(held)) {
    return {};
  }
  const { toc } = held.compileSettings!.projectSettings.options.ebook!;
  return { tableOfContents: readContents(toc) };
}

/**
 * Changes the choices that the file of `--set` gives. A stop changes nothing. A format that the
 * person names is looked up in each case, so a wrong name never passes for a right one.
 */
async function changeChoices(held: Project, file: string, args: ChoicesInput) {
  const {
    filter,
    frontMatter,
    backMatter,
    lockFrontMatter,
    lockBackMatter,
    tableOfContents,
    ...changed
  } = await choicesOf(file);
  const matter: Partial<MatterChoices> = {
    ...(frontMatter === undefined ? {} : { frontMatter: frontMatter ?? undefined }),
    ...(backMatter === undefined ? {} : { backMatter: backMatter ?? undefined }),
    ...(lockFrontMatter === undefined ? {} : { lockFrontMatter }),
    ...(lockBackMatter === undefined ? {} : { lockBackMatter }),
  };
  const hasMatter = Object.keys(matter).length > 0;
  if (hasMatter || args.format !== undefined) {
    const found = await findFormatFile(held, askedFormat(args));
    const type = fileTypeFor(held, found, args['file-type'], 'project choices');
    if (hasMatter) {
      changeMatter(held, found, matter, type);
    }
  }
  if (tableOfContents !== undefined) {
    changeContents(held, tableOfContents);
  }
  await setCompileChoices(
    held,
    filter === undefined ? changed : { ...changed, filter: filter ?? undefined },
  );
}

/** Runs `project choices` on its input. */
async function runProjectChoices(
  _context: CommandContext<typeof projectChoicesArgs>,
  args: ChoicesInput,
) {
  const held = await projectAt(args.project);
  if (args.set === undefined) {
    printJson({
      ...readCompileChoices(held),
      ...contentsOf(held),
      ...(await matterOf(held, args)),
    });
    return;
  }
  await changeChoices(held, args.set, args);
  await save(held, {}, args);
}

/** Prints the project's compile choices, and changes them from a file. */
export const choicesCommand = defineInputCommand({
  name: 'scriv-tools project choices',
  meta: {
    description:
      'Print the compile choices of the project as JSON. These are the items that the compile takes, what it removes and converts, the project metadata, the replacements and the table of contents. They apply with each compile format. The front matter, the back matter and the lock of each apply with one format.',
  },
  args: projectChoicesArgs,
  input: projectChoicesInput,
  run: runProjectChoices,
});
