/**
 * Projects made as a scrubbed copy, templates made from projects, and projects made ready to
 * publish. `project new` is in `project-new.ts`.
 */
import * as path from 'pathe';
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { checkInput } from '@magicians/command-line/input';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { diskCalls } from '../project/local-files.ts';
import { listTemplates, templateInfoSchema, writeTemplate } from '../project/template.ts';
import { keepFile, replaceArg, replaceInput } from './on-disk.ts';
import { projectAt } from './opened.ts';
import { nameNoMachine } from '../project/published-device.ts';
import { scrubbedCopy, scrubOptionsSchema, scrubProject } from '../project/scrub.ts';
import { jsonFile, project, YES_NO, yesNo } from './args.ts';
import { withOwnEnding } from './typed-endings.ts';
import { tell, writing, writingInput, wrote } from './saving.ts';
import { defineInputCommand, wordsArgument } from './input-command.ts';
import { making, projectNewCommand } from './project-new.ts';

/** The arguments of `project scrub`. */
const projectScrubArgs = {
  project,
  destination: {
    type: 'positional',
    description: 'The .scriv folder to write the copy to. It must not exist yet.',
    required: true,
  },
  words: {
    type: 'string',
    valueHint: 'file',
    description:
      'A JSON word map. Each key is a lower case word, and its value is letters of the same length. ' +
      'The command replaces each word in the text, notes, synopses and snapshots of the documents. ' +
      'It also replaces each word in the project file: titles, collections, the text of saved searches and keywords. ' +
      'The same applies to section types, labels, statuses, custom metadata, bookmarks and auto-complete words. ' +
      'The command also replaces each word in the metadata of the compile settings: the titles, the names of the authors, and the values. ' +
      'The RTF and all other bytes stay as they are. ' +
      'Some names come from Scrivener: the names of the top folders, collections, section types, labels and statuses of a new project. ' +
      'In these names, a word that the map does not have stays. ' +
      'Examples are Draft, Binder, Heading, Red and No Status. ' +
      'The text of a saved search does not: the command refuses a word that the map does not have, and names the search. ' +
      'If a style marker cuts a word, the command replaces the whole word when the map has it, and each part if not.',
  },
  ...making,
} satisfies ArgsDef;

/** The whole input of `project scrub`. */
const projectScrubInput = z.object({
  project: z.string(),
  destination: z.string(),
  words: z.string().optional(),
  ...writingInput,
});

/** The word map that the file of `--words` gives, as the library takes it. */
const wordsFileInput = z.object({ words: scrubOptionsSchema.shape.words });

/**
 * The word map that the file `--words` names. An entry that the schema of a word map refuses stops
 * the command, and the error names each one in the file.
 */
async function wordsOf(file: string) {
  const given = { words: await jsonFile('words', file) };
  return checkInput('scriv-tools project scrub', wordsFileInput, given, projectScrubArgs).words;
}

/** Runs `project scrub` on its input. */
async function runProjectScrub(
  _context: CommandContext<typeof projectScrubArgs>,
  args: z.infer<typeof projectScrubInput>,
) {
  const words = args.words === undefined ? undefined : await wordsOf(args.words);
  const destination = withOwnEnding(args.destination, '.scriv');
  // A dry run makes the copy in memory alone, so it still stops where the scrub stops.
  const dir = args['dry-run']
    ? (await scrubbedCopy(args.project, destination, { words })).dir
    : await scrubProject(args.project, destination, { words });
  tell(wrote([dir]), args);
}

/** The arguments of `project mac-device`. */
const projectMacDeviceArgs = {
  projects: wordsArgument('The projects: each a .scriv folder, or the .scrivx file in the .scriv.'),
  ...writing,
} satisfies ArgsDef;

/** The whole input of `project mac-device`: each project, in order. */
const projectMacDeviceInput = z.object({ projects: z.array(z.string()), ...writingInput });

/** Runs `project mac-device` on its input, and prints each project file that it writes. */
async function runProjectMacDevice(
  _context: CommandContext<typeof projectMacDeviceArgs>,
  args: z.infer<typeof projectMacDeviceInput>,
) {
  const written: string[] = [];
  try {
    for (const input of args.projects) {
      // A dry run writes to the files in memory alone.
      const into = args['dry-run'] ? (await projectAt(input)).files.promises : diskCalls;
      const file = await nameNoMachine(input, into);
      written.push(...(file === undefined ? [] : [file]));
    }
  } finally {
    // A project that stops the command leaves the ones before it written.
    tell(wrote(written), args);
  }
}

/** The arguments of `template save`. */
const templateSaveArgs = {
  project,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    description: 'The .scrivtemplate file to write.',
    required: true,
  },
  title: { type: 'string', description: 'The title of the template.', required: true },
  category: {
    type: 'string',
    description:
      'The category of the template: Fiction, NonFiction, Scriptwriting, Miscellaneous or a new category.',
    required: true,
  },
  icon: {
    type: 'string',
    valueHint: 'name',
    description: 'An icon of Scrivener, by its name.',
  },
  'icon-image': {
    type: 'string',
    valueHint: 'file',
    description: 'An image file for the icon.',
  },
  styles: {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Give a project from the template the styles of the template: yes or no. If you do not give it, the value is no.',
  },
  ...replaceArg,
  ...writing,
} satisfies ArgsDef;

/** The whole input of `template save`. */
const templateSaveInput = z.object({
  project: z.string(),
  output: z.string(),
  title: templateInfoSchema.shape.title,
  category: templateInfoSchema.shape.category,
  icon: z.string().optional(),
  'icon-image': z.string().optional(),
  styles: z.enum(YES_NO).default('no'),
  ...replaceInput,
  ...writingInput,
});

/** Runs `template save` on its input. It refuses no icon, and two, before it opens the project. */
async function runTemplateSave(
  _context: CommandContext<typeof templateSaveArgs>,
  args: z.infer<typeof templateSaveInput>,
) {
  const { icon, 'icon-image': image, styles } = args;
  if ((icon === undefined) === (image === undefined)) {
    throw new UsageError('Give --icon or --icon-image, but not both.', ['icon', 'icon-image']);
  }
  const output = withOwnEnding(args.output, '.scrivtemplate');
  await keepFile(output, args);
  const held = await projectAt(args.project);
  // A dry run writes the template to the files in memory alone.
  const into = args['dry-run'] ? held.files.promises : diskCalls;
  const info = {
    title: args.title,
    category: args.category,
    icon: image === undefined ? { preset: icon! } : { image: await diskCalls.readFile(image) },
    includeStyles: yesNo(styles),
  };
  await into.mkdir(path.dirname(output), { recursive: true });
  await writeTemplate(held, output, info, into);
  tell(wrote([output]), args);
}

/** The arguments of `template list`. */
const templateListArgs = {
  folder: { type: 'positional', description: 'The folder of templates.', required: true },
  json: {
    type: 'boolean',
    description:
      'Print the templates as a JSON array, with the fields title, category, file, icon and styles. Styles is true or false.',
  },
} satisfies ArgsDef;

/** The whole input of `template list`. */
const templateListInput = z.object({ folder: z.string(), json: z.boolean().optional() });

/** Runs `template list` on its input. */
async function runTemplateList(
  _context: CommandContext<typeof templateListArgs>,
  args: z.infer<typeof templateListInput>,
) {
  const templates = (await listTemplates(args.folder)).map(
    ({ title, category, file, icon, includeStyles }) => ({
      title,
      category,
      file,
      icon: 'preset' in icon ? icon.preset : 'custom image',
      styles: includeStyles,
    }),
  );
  if (args.json) {
    printJson(templates);
    return;
  }
  for (const { title, category, file, icon, styles } of templates) {
    process.stdout.write(`${title}\t${category}\t${file}\t${icon}\t${styles ? 'yes' : 'no'}\n`);
  }
}

export const templateCommands = {
  new: projectNewCommand,
  scrub: defineInputCommand({
    name: 'scriv-tools project scrub',
    meta: {
      description:
        'Copy a project for a test fixture, and print the path of the copy. The source does not change. ' +
        'The project file of the copy says Mac, and has no author. ' +
        'The copy leaves out what Scrivener keeps for one person or session. ' +
        'These are the window state, recent items, Quick Look files, the lock, autosave files and search indexes. ' +
        'They are also the writing history, backups, snapshot indexes and the .DS_Store files of the Finder.',
    },
    args: projectScrubArgs,
    input: projectScrubInput,
    run: runProjectScrub,
  }),
  'mac-device': defineInputCommand({
    name: 'scriv-tools project mac-device',
    meta: {
      description:
        'Make the project file of each project say that it was saved on a Mac, with no computer name. ' +
        'Nothing else in the file changes. ' +
        'Use it on a project that you publish. ' +
        'This repository runs it on each staged .scrivx file before a commit. ' +
        'A save keeps the device that a project file names. ' +
        'The command prints the path of each file that it writes.',
    },
    args: projectMacDeviceArgs,
    input: projectMacDeviceInput,
    run: runProjectMacDevice,
  }),
  template: defineCommand({
    meta: {
      description: 'Print the project templates in a folder, and save a project as a template.',
    },
    subCommands: {
      save: defineInputCommand({
        name: 'scriv-tools template save',
        meta: {
          description:
            'Save a project as a project template (.scrivtemplate), and print the path of the template file. The command keeps a file that is there already, unless you give --replace.',
        },
        args: templateSaveArgs,
        input: templateSaveInput,
        run: runTemplateSave,
      }),
      list: defineInputCommand({
        name: 'scriv-tools template list',
        meta: {
          description:
            'Print the project templates in a folder. ' +
            'Each line gives the title, category, file, icon and styles of one template, with a tab between them. ' +
            'The icon is the name that template save --icon takes, or custom image for an image of the template. ' +
            'Styles is yes or no, as --styles takes it.',
        },
        args: templateListArgs,
        input: templateListInput,
        run: runTemplateList,
      }),
    },
  }),
};
