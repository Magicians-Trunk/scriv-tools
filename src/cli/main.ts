/**
 * The whole command line, as one command whose subcommands are each group's, defined in `cli/`.
 * Everything a command does to a project is the library's, from `index.ts`. The command line loads
 * a command's module, and the library under it, only when it runs that command.
 */
import { defineCommand, lazyCommands } from '@magicians/command-line/commands';
import type { Commands } from '@magicians/command-line/commands';
import { commandLine, runCommandLine } from '@magicians/command-line/run';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import type { GroupedTool } from '@magicians/command-line/tool';
import { EXAMPLES } from './examples.ts';
import { tellVersion } from './version.ts';

/** A command group: a noun, whose commands are the verbs for it. */
const group = (description: string, subCommands: Commands) =>
  defineCommand({ meta: { description }, subCommands });

/** The commands of each module, loaded when a command of it runs. */
const text = async () => (await import('./text.ts')).textCommands;
const binder = async () => (await import('./binder.ts')).binderCommands;
const whole = async () => (await import('./whole.ts')).wholeCommands;
const lists = async () => (await import('./lists.ts')).listCommands;
const kept = async () => (await import('./kept.ts')).keptCommands;
const templates = async () => (await import('./templates.ts')).templateCommands;

/** The binder commands, from their module. */
async function loadBinderCommands() {
  const { add, show, move, trash, delete: remove, convert, set, copy } = await binder();
  return { add, show, move, trash, delete: remove, convert, set, copy };
}

/** The template commands, from their module. */
async function loadTemplateCommands() {
  const { new: make, scrub, 'mac-device': macDevice } = await templates();
  return { new: make, scrub, 'mac-device': macDevice };
}

/** The commands on the whole project, from their module. */
async function loadWholeCommands() {
  const { compile, choices } = await whole();
  return { compile, choices };
}

/** The command groups, each by its noun. */
const groups = {
  item: group('Find, read, export and change the items of the binder.', {
    ...lazyCommands({ find: true, export: true, import: true, ingest: true }, text),
    ...lazyCommands({ read: true }, async () => ({ read: (await whole()).read })),
    ...lazyCommands(
      {
        add: true,
        show: true,
        move: true,
        trash: true,
        delete: true,
        convert: true,
        set: true,
        copy: true,
      },
      loadBinderCommands,
    ),
  }),
  project: group('Make, read and compile a project.', {
    ...lazyCommands({ new: true, scrub: true, 'mac-device': true }, loadTemplateCommands),
    ...lazyCommands({ lists: true }, async () => ({ lists: (await lists()).lists })),
    ...lazyCommands({ files: true }, async () => ({ files: (await kept()).files })),
    ...lazyCommands({ compile: true, choices: true }, loadWholeCommands),
    ...lazyCommands({ uncompile: true }, async () => ({
      uncompile: (await import('./uncompile.ts')).uncompileCommand,
    })),
  }),
  binder: group('Print the binder.', {
    ...lazyCommands({ show: true }, async () => ({ show: (await whole()).structure })),
  }),
  trash: group('Empty the Trash.', {
    ...lazyCommands({ empty: true }, async () => ({ empty: (await binder())['empty-trash'] })),
  }),
  version: group('Compare and merge versions of a project.', {
    ...lazyCommands(
      {
        compare: true,
        merge: true,
        'merge-scrivx': true,
        'merge-checksums': true,
        'merge-page': true,
        'merge-styles': true,
        edits: true,
        apply: true,
        rebase: true,
      },
      async () => (await import('./versions.ts')).versionCommands,
    ),
    // git runs this one for each file that it diffs, so it loads none of the others.
    ...lazyCommands({ textconv: true }, async () => ({
      textconv: (await import('./textconv.ts')).textconv,
    })),
  }),
};

/** The list commands, from their module. */
async function loadListCommands() {
  const { 'section-type': sectionType, label, status, field, style } = await lists();
  return { 'section-type': sectionType, label, status, field, style };
}

/** How the command line gives a format to a command that acts on one. */
const formatWord = (command: string) =>
  `Give the format after the project, with no option: scriv-tools format ${command}.`;

/** What to use in place of a command or an option that scriv-tools does not have. */
const INSTEAD = {
  'scriv-tools item list':
    'To print the items, use scriv-tools binder show PROJECT. To find some of them, use scriv-tools item find.',
  'scriv-tools format show --format': formatWord('show PROJECT FORMAT'),
  'scriv-tools format use --format': formatWord('use PROJECT FORMAT'),
  'scriv-tools format set --format': formatWord('set PROJECT FORMAT'),
  'scriv-tools format copy --format': formatWord('copy PROJECT FORMAT NAME'),
  'scriv-tools format delete --format': formatWord('delete PROJECT FORMAT'),
  'scriv-tools format export --format': formatWord('export PROJECT FORMAT -o FILE'),
};

/** scriv-tools, as its help and its errors tell it. */
export const tool: GroupedTool = {
  name: 'scriv-tools',
  description: 'Read, compile and change Scrivener 3 projects.',
  groups: [
    { title: 'Items', commands: { item: groups.item }, wholeNames: true },
    { title: 'Projects', commands: { project: groups.project }, wholeNames: true },
    {
      title: 'The binder and the Trash',
      commands: { binder: groups.binder, trash: groups.trash },
      wholeNames: true,
    },
    {
      title: 'Compile formats',
      commands: lazyCommands(
        { format: true },
        async () => (await import('./formats.ts')).formatCommands,
      ),
    },
    {
      title: "The project's lists",
      commands: lazyCommands(
        { 'section-type': true, label: true, status: true, field: true, style: true },
        loadListCommands,
      ),
    },
    {
      title: 'Snapshots',
      commands: lazyCommands({ snapshot: true }, async () => ({
        snapshot: (await kept()).snapshot,
      })),
    },
    {
      title: 'Templates',
      commands: lazyCommands({ template: true }, async () => ({
        template: (await templates()).template,
      })),
    },
    {
      title: 'Versions and merges',
      commands: { version: groups.version },
      wholeNames: true,
    },
    {
      title: 'Git setup and this install',
      commands: {
        ...lazyCommands({ git: true }, async () => (await import('./git.ts')).gitCommands),
        ...lazyCommands({ link: true }, async () => (await import('./link.ts')).linkCommands),
      },
    },
  ],
  examples: EXAMPLES,
  instead: INSTEAD,
  errors: async () => (await import('./tool-errors.ts')).toolErrors,
  bugs: 'https://github.com/Magicians-Trunk/scriv-tools/issues',
  tellVersion,
};

/** The command line, as one command. */
export const scrivTools = commandLine(tool);

/**
 * Runs the command line `rawArgs`: the version, a command's help, or the command. It gives back the
 * exit code, which only the bin sets.
 */
export const runCli = (rawArgs: readonly string[]): Promise<ExitCode> =>
  runCommandLine(tool, rawArgs);
