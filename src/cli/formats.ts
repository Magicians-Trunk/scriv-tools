/** Compile formats: what Scrivener's format sidebar, format designer and layout assignment do. */
import * as path from 'pathe';
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import {
  assignFormatLayout,
  changeProjectMetadata,
  copyFormat,
  projectMetadataChangeSchema,
  removeFormat,
  showFormat,
  useFormat,
} from '../compile/format-changes.ts';
import { FORMAT_EXTENSION, PROJECT_FORMATS } from '../compile/compile-format.ts';
import { exportFormat } from '../compile/format-files.ts';
import { readCompileChoices } from '../compile/compile-choices.ts';
import { newFormat } from '../compile/format-manage.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { inAnyCase } from '../project/in-any-case.ts';
import { writeFileWholeAsync } from '../project/whole-writes.ts';
import { keepFile, replaceArg, replaceInput } from './on-disk.ts';
import { projectAt } from './opened.ts';
import {
  fileTypeArgs,
  fileTypeInput,
  project,
  format,
  asksFirst,
  asksFirstInput,
  deleteAheadOfSave,
  mapping,
  rolesOf,
} from './args.ts';
import {
  alwaysJson,
  alwaysJsonInput,
  save,
  saving,
  savingInput,
  tell,
  writing,
  writingInput,
  wrote,
} from './saving.ts';
import { formatInput, keyValue, lastFormat, saves } from './format-options.ts';
import { formatNameOf, withOwnEnding } from './typed-endings.ts';
import { formatListCommand } from './format-list.ts';
import { formatSetCommand } from './format-set.ts';
import { formatStyleCommand } from './format-style.ts';
import { layoutCommand } from './format-layout.ts';
import { formatFixIdsCommand } from './format-ids.ts';
import { defineInputCommand } from './input-command.ts';
import { formatImportArgs, formatImportInput, runFormatImport } from './format-import.ts';

/** The format that a command is about, which has no other to fall back on. */
const namedFormat = {
  type: 'positional',
  description: 'The compile format, by its name, file name or path.',
  required: true,
} as const;

/** The arguments of `format show`. */
const formatShowArgs = { project, format: lastFormat, ...alwaysJson } satisfies ArgsDef;

/** The whole input of `format show`. */
const formatShowInput = z.object({ ...formatInput, ...alwaysJsonInput });

/** Runs `format show` on its input. */
async function runFormatShow(
  _context: CommandContext<typeof formatShowArgs>,
  args: z.infer<typeof formatShowInput>,
) {
  const shown = await showFormat(await projectAt(args.project), args.format);
  process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`);
}

/** The arguments of `format use`. */
const formatUseArgs = {
  project,
  format: namedFormat,
  'file-type': {
    ...fileTypeArgs['file-type'],
    description:
      'The file type that the project compiles to with the format, for a format that has several and no mmd. If you do not give one, the command takes mmd where the format has it, else the one type that the format has, else the current type of the project.',
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format use`, which names the format. */
const formatUseInput = z.object({
  project: z.string(),
  format: z.string(),
  ...fileTypeInput,
  ...savingInput,
});

/** Runs `format use` on its input. */
async function runFormatUse(
  _context: CommandContext<typeof formatUseArgs>,
  args: z.infer<typeof formatUseInput>,
) {
  const held = await projectAt(args.project);
  await save(held, await useFormat(held, args.format, args['file-type']), args);
}

/** The arguments of `format new`. */
const formatNewArgs = {
  project,
  name: {
    type: 'positional',
    description: 'The name of the new format, with or without .scrformat at its end.',
    required: true,
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format new`, with the name of the format. */
const formatNewInput = z.object({ project: z.string(), name: z.string(), ...savingInput });

/** Runs `format new` on its input. */
async function runFormatNew(
  _context: CommandContext<typeof formatNewArgs>,
  args: z.infer<typeof formatNewInput>,
) {
  const held = await projectAt(args.project);
  await save(held, { formats: [await newFormat(held, formatNameOf(args.name))] }, args);
}

/** The arguments of `format copy`. */
const formatCopyArgs = {
  project,
  format: namedFormat,
  name: {
    type: 'positional',
    description: 'The name of the copy, with or without .scrformat at its end.',
    required: true,
  },
  mapping,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format copy`, which names the format and the copy. */
const formatCopyInput = z.object({
  project: z.string(),
  format: z.string(),
  name: z.string(),
  mapping: z.string().optional(),
  ...savingInput,
});

/** Runs `format copy` on its input. */
async function runFormatCopy(
  _context: CommandContext<typeof formatCopyArgs>,
  args: z.infer<typeof formatCopyInput>,
) {
  const held = await projectAt(args.project);
  const roles = await rolesOf({ project: held }, args.mapping);
  await save(held, await copyFormat(held, formatNameOf(args.name), args.format, roles), args);
}

/** The arguments of `format delete`. */
const formatDeleteArgs = {
  project,
  format: namedFormat,
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format delete`, which names the format. */
const formatDeleteInput = z.object({
  project: z.string(),
  format: z.string(),
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `format delete` on its input. */
async function runFormatDelete(
  _context: CommandContext<typeof formatDeleteArgs>,
  args: z.infer<typeof formatDeleteInput>,
) {
  const held = await projectAt(args.project);
  const removed = await removeFormat(held, args.format);
  const [{ name }] = removed.removedFormats;
  const what = `the compile format "${name}" and its file`;
  await deleteAheadOfSave(what, args, held);
  await save(held, removed, args);
}

/** The arguments of `format metadata`. */
const formatMetadataArgs = {
  project,
  key: { type: 'string', description: 'A metadata key of the project.' },
  value: keyValue,
  clear: { type: 'boolean', description: 'Remove all keys first.' },
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format metadata`, with the change to the metadata as the library takes it. */
const formatMetadataInput = z.object({
  project: z.string(),
  ...projectMetadataChangeSchema.shape,
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `format metadata` on its input. */
async function runFormatMetadata(
  _context: CommandContext<typeof formatMetadataArgs>,
  args: z.infer<typeof formatMetadataInput>,
) {
  if (args.key === undefined && !args.clear) {
    throw new UsageError('Give --key or --clear.', ['key', 'clear']);
  }
  const held = await projectAt(args.project);
  const hasMetadata = readCompileChoices(held).metadata.length > 0;
  const changes = await changeProjectMetadata(held, args);
  if (args.clear && hasMetadata) {
    await deleteAheadOfSave('all the metadata of the project', args, held);
  }
  await save(held, changes, args);
}

/** The arguments of `format assign`. */
const formatAssignArgs = {
  project,
  type: {
    type: 'positional',
    description: 'The name of the section type.',
    required: true,
  },
  layout: {
    type: 'positional',
    description:
      'The name of the section layout, or As-Is, which writes the text of the item with nothing added.',
    required: true,
  },
  format,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `format assign`, with the section type and its layout. */
const formatAssignInput = z.object({
  ...formatInput,
  type: z.string(),
  layout: z.string(),
  ...savingInput,
});

/** Runs `format assign` on its input. */
async function runFormatAssign(
  _context: CommandContext<typeof formatAssignArgs>,
  args: z.infer<typeof formatAssignInput>,
) {
  const held = await projectAt(args.project);
  await save(held, await assignFormatLayout(held, args.type, args.layout, args.format), args);
}

/** The arguments of `format export`. */
const formatExportArgs = {
  project,
  format: lastFormat,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    description: 'The .scrformat file to write.',
    required: true,
  },
  ...replaceArg,
  ...writing,
} satisfies ArgsDef;

/** The whole input of `format export`, with the file to write. */
const formatExportInput = z.object({
  ...formatInput,
  output: z.string(),
  ...replaceInput,
  ...writingInput,
});

/** Runs `format export` on its input: the format's file goes out as the project holds it. */
async function runFormatExport(
  _context: CommandContext<typeof formatExportArgs>,
  args: z.infer<typeof formatExportInput>,
) {
  const held = await projectAt(args.project);
  const { bytes } = await exportFormat(held, args.format);
  const file = path.resolve(withOwnEnding(args.output, FORMAT_EXTENSION));
  // A file there is one of the project's formats, which an export never writes over.
  if (inAnyCase(path.dirname(file), path.join(held.dir, ...PROJECT_FORMATS))) {
    throw new EditError(
      `${file} is in the project's compile formats. Export the format to a file outside them.`,
    );
  }
  await keepFile(file, args);
  if (!args['dry-run']) {
    await held.fileSystem.mkdir(path.dirname(file), { recursive: true });
    await writeFileWholeAsync(held.fileSystem, file, bytes);
  }
  tell(wrote([file]), args);
}

export const formatCommands = {
  format: defineCommand({
    meta: {
      description:
        'Print and change the compile formats of the project, and the choices of the project for each.',
    },
    subCommands: {
      show: defineInputCommand({
        name: 'scriv-tools format show',
        meta: {
          description:
            'Print the design of a compile format as JSON. It includes the file of the format, and the section layout of each section type. ' +
            'Its clashes field lists each set of styles whose output starts with the same text, with that text. A reader of the output cannot tell those styles apart.',
        },
        args: formatShowArgs,
        input: formatShowInput,
        run: runFormatShow,
      }),
      use: defineInputCommand({
        name: 'scriv-tools format use',
        meta: {
          description: saves('Make a compile format the format that the project compiles with.'),
        },
        args: formatUseArgs,
        input: formatUseInput,
        run: runFormatUse,
      }),
      new: defineInputCommand({
        name: 'scriv-tools format new',
        meta: {
          description: saves(
            'Make a new compile format in the project, and make it the format that the project compiles with. ' +
              'It has eight section layouts to start with, and no section type has one of them.',
          ),
        },
        args: formatNewArgs,
        input: formatNewInput,
        run: runFormatNew,
      }),
      copy: defineInputCommand({
        name: 'scriv-tools format copy',
        meta: {
          description: saves(
            'Copy a compile format into the project with a new name, and make the copy the format that the project compiles with. ' +
              'The copy has the same choices.',
          ),
        },
        args: formatCopyArgs,
        input: formatCopyInput,
        run: runFormatCopy,
      }),
      delete: defineInputCommand({
        name: 'scriv-tools format delete',
        meta: {
          description: saves(
            'Delete a compile format of the project, and its file. You cannot undo a delete, so the command asks first.',
          ),
        },
        args: formatDeleteArgs,
        input: formatDeleteInput,
        run: runFormatDelete,
      }),
      set: formatSetCommand,
      metadata: defineInputCommand({
        name: 'scriv-tools format metadata',
        meta: {
          description: saves(
            'Change the metadata of the project: set or remove one key, or remove all keys, which asks first. A compile writes this metadata where its format has a place for it.',
          ),
        },
        args: formatMetadataArgs,
        input: formatMetadataInput,
        run: runFormatMetadata,
      }),
      layout: layoutCommand,
      assign: defineInputCommand({
        name: 'scriv-tools format assign',
        meta: {
          description: saves(
            'Give a section type a section layout of a compile format, both by name. Then make that format the format that the project compiles with.',
          ),
        },
        args: formatAssignArgs,
        input: formatAssignInput,
        run: runFormatAssign,
      }),
      style: formatStyleCommand,
      export: defineInputCommand({
        name: 'scriv-tools format export',
        meta: {
          description:
            'Write a compile format of the project to a .scrformat file, for another project to import. The command prints the path of the file. It keeps a file that is there already, unless you give --replace.',
        },
        args: formatExportArgs,
        input: formatExportInput,
        run: runFormatExport,
      }),
      import: defineInputCommand({
        name: 'scriv-tools format import',
        meta: {
          description: saves(
            "Import .scrformat files into the project's compile formats, each under a new ID. Each format keeps its own name, or takes the name that --name gives it. The project can't take a name that it already has. A refused file stops the import, and the command imports none of the files.",
          ),
        },
        args: formatImportArgs,
        input: formatImportInput,
        run: runFormatImport,
      }),
      'fix-ids': formatFixIdsCommand,
      list: formatListCommand,
    },
  }),
};
