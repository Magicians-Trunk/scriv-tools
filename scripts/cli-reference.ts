/**
 * Writes the command line's reference, `docs/reference/cli.md`, from the citty definitions:
 * `node scripts/cli-reference.ts`. Every command, with its description, arguments, options,
 * defaults, subcommands and examples, read from the definitions as data, and the exit codes.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ArgDef, CommandDef } from 'citty';
import type { PhrasingContent, Root, RootContent, Table, TableRow } from 'mdast';
import { toMarkdown } from 'mdast-util-to-markdown';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { resolve } from '@magicians/command-line/commands';
import { EXIT_MEANINGS } from '@magicians/command-line/exit-codes';
import { inputOf, requires } from '@magicians/command-line/input';
import type { Tool } from '@magicians/command-line/tool';
import { scrivTools, tool } from '../src/cli/main.ts';

/** A command as the reference shows it: its full name, and what its definition holds. */
interface Command {
  name: string;
  description: string;
  args: [string, ArgDef][];
  subCommands: Command[];
}

type Depth = 2 | 3 | 4 | 5 | 6;

/** The heading depth a subcommand's section takes: one deeper, as deep as Markdown goes. */
const DEEPER: Record<Depth, Depth> = { 2: 3, 3: 4, 4: 5, 5: 6, 6: 6 };

/**
 * The arguments and options of a command, each required as the command requires it: by the schema
 * of its input when it has one, else by its definition.
 */
async function argsOf(definition: CommandDef): Promise<[string, ArgDef][]> {
  const args = Object.entries(await resolve(definition.args ?? {}));
  const schema = inputOf(definition);
  return schema
    ? args.map(([key, arg]) => [key, { ...arg, required: requires(schema, key) }])
    : args;
}

async function readCommand(definition: CommandDef, name: string): Promise<Command> {
  const meta = (await resolve(definition.meta ?? {})) ?? {};
  const args = await argsOf(definition);
  const subs = await resolve(definition.subCommands ?? {});
  const subCommands: Command[] = [];
  for (const [subName, sub] of Object.entries(subs)) {
    const read = await resolve(sub);
    const subMeta = await resolve(read.meta ?? {});
    if (!subMeta.hidden) {
      subCommands.push(await readCommand(read, `${name} ${subName}`));
    }
  }
  return { name, description: meta.description ?? '', args, subCommands };
}

/**
 * One part of text split at its backticks: code for an odd part, text for an even one, nothing
 * when empty.
 */
function phrasingOf(part: string, index: number): PhrasingContent[] {
  if (part === '') {
    return [];
  }
  return [index % 2 === 1 ? { type: 'inlineCode', value: part } : { type: 'text', value: part }];
}

/** Text as the definitions write it: plain, with code between backticks. */
function phrasing(text: string): PhrasingContent[] {
  return text.split('`').flatMap(phrasingOf);
}

const code = (value: string): PhrasingContent => ({ type: 'inlineCode', value });

const row = (cells: PhrasingContent[][]): TableRow => ({
  type: 'tableRow',
  children: cells.map((children) => ({ type: 'tableCell', children })),
});

const table = (headings: string[], rows: PhrasingContent[][][]): Table => ({
  type: 'table',
  children: [row(headings.map((heading) => [{ type: 'text', value: heading }])), ...rows.map(row)],
});

const isPositional = ([, arg]: [string, ArgDef]) => arg.type === 'positional';

/** How a positional is written on the command line: `<NAME>` when required, else `[NAME]`. */
const positionalUsage = ([name, arg]: [string, ArgDef]) =>
  arg.required !== false && arg.default === undefined
    ? `<${name.toUpperCase()}>`
    : `[${name.toUpperCase()}]`;

function optionName([name, arg]: [string, ArgDef]): string {
  const alias = 'alias' in arg ? arg.alias : undefined;
  const aliases = [alias ?? []].flat().map((each) => `-${each}`);
  const hint = arg.type === 'boolean' ? '' : ` <${arg.valueHint ?? 'value'}>`;
  return [...aliases, `--${name}`].join(', ') + hint;
}

function optionType(arg: ArgDef): PhrasingContent[] {
  if (arg.type === 'enum') {
    return (arg.options ?? []).flatMap((option, index) => [
      ...(index > 0 ? [{ type: 'text', value: ', ' } as const] : []),
      code(option),
    ]);
  }
  return [{ type: 'text', value: arg.type ?? 'string' }];
}

function describe(arg: ArgDef): PhrasingContent[] {
  const notes = arg.required === true ? [{ type: 'text', value: ' (required)' } as const] : [];
  return [...phrasing(arg.description ?? ''), ...notes];
}

const defaultOf = (arg: ArgDef): PhrasingContent[] =>
  arg.default === undefined ? [] : [code(String(arg.default))];

/** The examples of a command: what each does, then its command line in a block. */
function examplesOf(examples: Tool['examples'], name: string): RootContent[] {
  const listed = examples[name] ?? [];
  if (listed.length === 0) {
    return [];
  }
  return [
    { type: 'paragraph', children: [{ type: 'text', value: 'Examples:' }] },
    ...listed.flatMap(([about, line]): RootContent[] => [
      { type: 'paragraph', children: phrasing(about) },
      { type: 'code', lang: 'sh', value: line },
    ]),
  ];
}

/** The exit codes of every command, each with what it means. */
const exitStatus = (): RootContent[] => [
  { type: 'heading', depth: 2, children: [{ type: 'text', value: 'Exit status' }] },
  {
    type: 'list',
    spread: false,
    children: Object.entries(EXIT_MEANINGS).map(([exit, meaning]) => ({
      type: 'listItem',
      spread: false,
      children: [
        { type: 'paragraph', children: [code(exit), { type: 'text', value: ` - ${meaning}` }] },
      ],
    })),
  },
];

function section(command: Command, depth: Depth, examples: Tool['examples']): RootContent[] {
  const positionals = command.args.filter(isPositional);
  const options = command.args.filter((entry) => !isPositional(entry));
  const usage = [
    command.name,
    ...positionals.map(positionalUsage),
    ...(options.length > 0 ? ['[options]'] : []),
    ...(command.subCommands.length > 0 ? ['<command>'] : []),
  ].join(' ');
  const nodes: RootContent[] = [
    { type: 'heading', depth, children: [{ type: 'text', value: command.name }] },
  ];
  if (command.description) {
    nodes.push({ type: 'paragraph', children: phrasing(command.description) });
  }
  nodes.push({ type: 'paragraph', children: [{ type: 'text', value: 'Usage: ' }, code(usage)] });
  if (positionals.length > 0) {
    nodes.push(
      table(
        ['Argument', 'Description'],
        positionals.map((entry) => [[code(positionalUsage(entry))], describe(entry[1])]),
      ),
    );
  }
  if (options.length > 0) {
    nodes.push(
      table(
        ['Option', 'Type', 'Default', 'Description'],
        options.map((entry) => [
          [code(optionName(entry))],
          optionType(entry[1]),
          defaultOf(entry[1]),
          describe(entry[1]),
        ]),
      ),
    );
  }
  if (command.subCommands.length > 0) {
    nodes.push(
      table(
        ['Command', 'Description'],
        command.subCommands.map((sub) => [[code(sub.name)], phrasing(sub.description)]),
      ),
    );
  }
  nodes.push(...examplesOf(examples, command.name));
  const deeper = command.subCommands.flatMap((sub) => section(sub, DEEPER[depth], examples));
  return [...nodes, ...deeper];
}

/**
 * The reference for a command and every command beneath it, as Markdown.
 *
 * @param definition - The command, as citty defines it.
 * @param name - What the command is called on the command line.
 * @param examples - The examples of each command, by its whole command line.
 * @returns A page with a section per command, and the exit codes.
 */
export async function cliReference(
  definition: CommandDef,
  name: string,
  examples: Tool['examples'] = {},
): Promise<string> {
  const command = await readCommand(definition, name);
  const root: Root = {
    type: 'root',
    children: [
      { type: 'heading', depth: 1, children: [{ type: 'text', value: `${name} command line` }] },
      ...(command.description
        ? [{ type: 'paragraph', children: phrasing(command.description) } as const]
        : []),
      {
        type: 'paragraph',
        children: [
          {
            type: 'text',
            value: 'Generated from the command definitions by ',
          },
          code('vp run docs:reference'),
          { type: 'text', value: '.' },
        ],
      },
      ...command.subCommands.flatMap((sub) => section(sub, 2, examples)),
      ...exitStatus(),
    ],
  };
  return toMarkdown(root, { extensions: [gfmTableToMarkdown({ tablePipeAlign: false })] });
}

if (import.meta.main) {
  const file = path.join(import.meta.dirname, '../docs/reference/cli.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, await cliReference(scrivTools, 'scriv-tools', tool.examples));
  process.stdout.write(`${file}\n`);
}
