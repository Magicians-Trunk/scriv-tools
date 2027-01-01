import { defineCommand } from '@magicians/command-line/commands';
import { describe, expect, it } from 'vite-plus/test';
import { cliReference } from '../scripts/cli-reference.ts';
import { scrivTools, tool as scrivTool } from '../src/cli/main.ts';

const tool = defineCommand({
  meta: { name: 'tool', description: 'Does things.' },
  subCommands: {
    copy: defineCommand({
      meta: { description: 'Copies a file, as `cp` does' },
      args: {
        from: { type: 'positional', description: 'The file <ID> to copy', required: true },
        to: { type: 'positional', description: 'Where to', required: false },
        output: { type: 'string', alias: 'o', description: 'Output folder', default: '.' },
        mode: { type: 'enum', options: ['fast', 'safe'], description: 'How' },
        force: { type: 'boolean', description: 'Overwrite | replace', required: true },
      },
    }),
    // Lazily, as citty allows.
    group: async () =>
      defineCommand({
        meta: () => ({ description: 'A group' }),
        subCommands: () => ({ inner: defineCommand({ args: { name: { type: 'string' } } }) }),
      }),
    secret: defineCommand({ meta: { hidden: true, description: 'Hidden' } }),
  },
});

describe('cliReference', () => {
  it('writes a section per command, with its usage, arguments, options and subcommands', async () => {
    const examples = {
      'tool copy': [['Copy `a.txt` to the folder out.', 'tool copy a.txt out']] as const,
    };
    expect(await cliReference(tool, 'tool', examples)).toBe(`# tool command line

Does things.

Generated from the command definitions by \`vp run docs:reference\`.

## tool copy

Copies a file, as \`cp\` does

Usage: \`tool copy <FROM> [TO] [options]\`

| Argument | Description |
| - | - |
| \`<FROM>\` | The file \\<ID> to copy (required) |
| \`[TO]\` | Where to |

| Option | Type | Default | Description |
| - | - | - | - |
| \`-o, --output <value>\` | string | \`.\` | Output folder |
| \`--mode <value>\` | \`fast\`, \`safe\` | | How |
| \`--force\` | boolean | | Overwrite \\| replace (required) |

Examples:

Copy \`a.txt\` to the folder out.

\`\`\`sh
tool copy a.txt out
\`\`\`

## tool group

A group

Usage: \`tool group <command>\`

| Command | Description |
| - | - |
| \`tool group inner\` | |

### tool group inner

Usage: \`tool group inner [options]\`

| Option | Type | Default | Description |
| - | - | - | - |
| \`--name <value>\` | string | | |

## Exit status

* \`0\` - The command did all that you told it to do.
* \`1\` - The command failed, or a program that it starts is not there.
* \`2\` - The command line is wrong.
* \`3\` - A file, or a different thing that the command line names, is not there.
* \`4\` - The system did not give permission to read or write a file.
* \`5\` - Two versions changed the same thing.
* \`6\` - A check found a difference.
* \`7\` - A file, or a different thing that the command makes, is already there.
`);
  });

  it('covers every command of the command line', async () => {
    const page = await cliReference(scrivTools, 'scriv-tools', scrivTool.examples);
    const headings = page.split('\n').filter((line) => line.startsWith('#'));
    expect(headings).toEqual(
      expect.arrayContaining([
        '### scriv-tools project new',
        '### scriv-tools project compile',
        '### scriv-tools project lists',
        '### scriv-tools template save',
        '## Exit status',
      ]),
    );
    expect(page).toContain(
      'Move the item with the ID 12 to the Trash.\n\n```sh\nscriv-tools item trash Notes.scriv id:12\n```',
    );
  });

  it('marks what a command with the schema of its input requires by that schema', async () => {
    const page = await cliReference(scrivTools, 'scriv-tools', scrivTool.examples);
    expect(page).toContain('Usage: `scriv-tools item move <PROJECT> <SELECTOR> [options]`');
    expect(page).toContain(
      '| `--to <selector>` | string | | The new parent item, as a selector. (required) |',
    );
    expect(page).toContain('Usage: `scriv-tools item add <PROJECT> [SELECTOR] [options]`');
  });
});
