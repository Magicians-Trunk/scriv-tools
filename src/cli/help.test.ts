import { EXIT } from '@magicians/command-line/exit-codes';
import { stripVTControlCharacters } from 'node:util';
import type { SubCommandsDef } from 'citty';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { resolve } from '@magicians/command-line/commands';
import { productComparison } from '@magicians/config/lint/rules/product-comparison';
import { COMPARED_PRODUCTS } from './compared-products.ts';
import { runCli, tool } from './main.ts';

/**
 * A comparison with one of `COMPARED_PRODUCTS`. It and `magicians/no-product-comparisons` build
 * their patterns with `productComparison`, so both match the same words.
 */
const PRODUCT_COMPARISON = new RegExp(
  COMPARED_PRODUCTS.map((brand) => productComparison(brand).source).join('|'),
  'i',
);

/** Each command line the tool has: each command of its groups, and each subcommand under it. */
async function commandLines(commands: SubCommandsDef, before: string[] = []): Promise<string[][]> {
  const lines: string[][] = [];
  for (const [name, defined] of Object.entries(commands)) {
    const command = await resolve(defined);
    const words = [...before, name];
    lines.push(words);
    if (command.subCommands) {
      lines.push(...(await commandLines(await resolve(command.subCommands), words)));
    }
  }
  return lines;
}

/** Each command line of every help group, which `beforeAll` finds. */
let everyCommandLine: string[][] = [];

// The command line loads a command's module only when it reaches it. This walk loads them all once,
// before the tests, so no test pays for it.
beforeAll(async () => {
  everyCommandLine = (
    await Promise.all(tool.groups.map(({ commands }) => commandLines(commands)))
  ).flat();
});

/**
 * What `scriv-tools <words> --help` shows, as the user reads it: without colour, a line each,
 * trimmed. It writes nothing to stderr, and leaves exit code 0.
 */
async function help(...words: string[]) {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    expect(await runCli([...words, '--help'])).toBe(EXIT.done);
    expect(err).not.toHaveBeenCalled();
    const shown = out.mock.calls.map(([chunk]) => stripVTControlCharacters(String(chunk))).join('');
    return shown.split('\n').map((line) => line.trim());
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
}

describe('--help', () => {
  it.each([
    ['project', 'compile'],
    ['project', 'uncompile'],
    ['item', 'export'],
    ['item', 'read'],
  ])('for %s %s says which language it takes', async (...words) => {
    expect((await help(...words)).join(' ')).toContain('such as fr-FR. The default follows LANG.');
  });

  it('for scriv-tools lists every command by its first sentence, in groups, and says where each one’s help is', async () => {
    const shown = await help();
    expect(shown[0]).toBe('scriv-tools: Read, compile and change Scrivener 3 projects.');
    expect(shown).toContain('Usage: scriv-tools <command> [arguments] [options]');
    expect(shown).toContain('Items:');
    expect(shown).toContain(
      'item move     Move the item that a selector names under a different item.',
    );
    expect(shown).toContain(
      'format  Print and change the compile formats of the project, and the choices',
    );
    for (const command of [
      'project new',
      'project compile',
      'item find',
      'trash empty',
      'snapshot',
      'label',
      'version merge-scrivx',
      'git',
      'link',
    ]) {
      expect(shown.some((line) => line.startsWith(`${command} `))).toBe(true);
    }
    expect(shown).toContain('2  The command line is wrong.');
    expect(shown).toContain(
      'Run scriv-tools <command> --help to see the arguments and options of a command.',
    );
    expect(shown).toContain('Report a bug: https://github.com/Magicians-Trunk/scriv-tools/issues');
    expect(shown.some((line) => line.startsWith('Docs:'))).toBe(false);
  });

  it('for format set names it by its whole command line and lists every setting it changes', async () => {
    const shown = await help('format', 'set');
    expect(shown[0]).toBe('scriv-tools format set: Change a compile format of the project.');
    expect(shown).toContain('Usage: scriv-tools format set <PROJECT> [FORMAT] [options]');
    for (const option of [
      '--name <name>',
      'The new name of the format, with or without .scrformat at its end.',
      '--paragraph-spacing <yes|no>',
      '--pandoc <yes|no>',
      'Write Pandoc syntax, not MultiMarkdown syntax: yes or no. With yes, links',
      '--closing-hashes <yes|no>',
      'End each title with the hashes that start it: yes or no.',
      '--design <file>',
    ]) {
      expect(shown).toContain(option);
    }
    expect(shown.some((line) => line.startsWith('Docs:'))).toBe(false);
  });

  it('for move gives --to as a required selector beside the item’s own, with an example', async () => {
    const shown = await help('item', 'move');
    expect(shown[0]).toBe(
      'scriv-tools item move: Move the item that a selector names under a different item.',
    );
    expect(shown).toContain(
      'Usage: scriv-tools item move <PROJECT> <SELECTOR> --to <selector> [options]',
    );
    expect(shown).toContain('--to <selector>  (required)');
    expect(shown).toContain('scriv-tools item move Notes.scriv id:12 --to path:Draft --index 0');
    expect(shown).toContain('SELECTOR  (required)');
    expect(shown.some((line) => line.startsWith('The item, as a selector: id:<ID>, path:'))).toBe(
      true,
    );
    expect(
      shown.some((line) => line.startsWith('Exit codes: 0 done, 1 failed, 2 usage error')),
    ).toBe(true);
  });

  it('for set lists what it changes on an item, the Templates folder and default template too', async () => {
    const shown = await help('item', 'set');
    expect(shown[0]).toBe('scriv-tools item set: Change the item that a selector names.');
    expect(shown).toContain('Usage: scriv-tools item set <PROJECT> <SELECTOR> [options]');
    for (const option of [
      '--title <title>',
      'The title of the item.',
      '--compile <yes|no>',
      'Include the item in the compile: yes or no.',
      '--templates-folder <yes|no>',
      '--default-template <selector>',
    ]) {
      expect(shown).toContain(option);
    }
  });

  it('for format use and format delete gives FORMAT as an argument, with no format to fall back on', async () => {
    for (const command of ['use', 'delete']) {
      const shown = await help('format', command);
      expect(shown).toContain('FORMAT  (required)');
      expect(shown).toContain('The compile format, by its name, file name or path.');
      expect(shown.join(' ')).not.toContain('last compile');
    }
  });

  it('for project new names the three compile formats of a blank project', async () => {
    const shown = (await help('project', 'new')).join(' ');
    expect(shown).toContain(
      'scriv-tools project new: Make a new project, blank or from a template, and print its path.',
    );
    expect(shown).toContain(
      'A blank project holds three compile formats: Default, GitHub and MultiMarkdown.',
    );
  });

  it('for add gives a selector that --top goes without', async () => {
    const shown = await help('item', 'add');
    expect(shown).toContain('Usage: scriv-tools item add <PROJECT> [SELECTOR] [options]');
    expect(shown).toContain('SELECTOR');
    expect(shown.some((line) => line.endsWith('Do not give one with --top.'))).toBe(true);
  });

  it('for every command says what it does, with no comparison with Scrivener', async () => {
    const lines: string[][] = [[], ...everyCommandLine];
    expect(lines.length).toBeGreaterThan(50);
    const compared: string[] = [];
    for (const words of lines) {
      // The help wraps its lines, so a comparison can start on one line and end on the next.
      const shown = (await help(...words)).join(' ');
      const found = PRODUCT_COMPARISON.exec(shown);
      if (found) {
        compared.push(`${['scriv-tools', ...words].join(' ')}: ${found[0]}`);
      }
    }
    expect(compared).toEqual([]);
  });
});
