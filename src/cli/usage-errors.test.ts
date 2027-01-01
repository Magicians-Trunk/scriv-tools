import * as path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { CommandDef } from 'citty';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { resolve } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { usageErrorOf } from '@magicians/command-line/run';
import { streams, told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { asOption } from './args.ts';
import { runCli, scrivTools, tool } from './main.ts';
import type { Tool } from '@magicians/command-line/tool';
import { heldProject } from '../../test/held-fixture.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

/** The words that run each command, which `beforeAll` finds. */
let everyCommand: string[][] = [];

// The command line loads a command's module only when it reaches it. The walk loads them all once,
// before the tests, so no test pays for it.
beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  everyCommand = await commandsUnder(scrivTools);
});

/** A project with one item. */
const project = () => fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });

/** What a wrong command line told, given the project first after the command's own words. */
const tell = (words: string[], ...rest: string[]) =>
  told(run.command!, [...words, project(), ...rest]);

/** Where a command's help is, as a wrong command line of it says. */
const helpLine = (words: string[]) =>
  `Run scriv-tools ${words.join(' ')} --help to see its arguments and options.\n`;

describe('a command line given wrong', () => {
  it('tells what was wrong, the form the option takes and where the usage is, and exits 2', async () => {
    expect(await tell(['item', 'set'], 'id:A', '--compile', 'maybe')).toBe(
      '--compile takes yes or no, not maybe.\n\n' +
        '  --compile  Include the item in the compile: yes or no.\n\n' +
        'Run scriv-tools item set --help to see its arguments and options.\n',
    );
  });

  it('is told the same way for every option and argument the command line reads itself', async () => {
    const COLOR = 'red, green and blue, each from 0 to 1, such as 1,0.5,0';
    const HASHES =
      '--hashes  The number of hashes at the start of a title. 0 is no hashes. level gives one hash for each level of the item.';
    const LIST_INDEX =
      '--index  The place in the list, as the project lists command prints it, from 0. If you do not give it, it goes last.';
    const ADD_INDEX =
      '--index  The place of the new item under its parent, from 0. If you do not give it, the new item goes last.';
    const cases: [string[], string[], string, string, ExitCode?][] = [
      [
        ['field', 'add'],
        ['When', '--type', 'Time'],
        '--type takes Text, Checkbox, List, or Date, not Time.',
        '--type  The type of the field: Text, Checkbox, List or Date. If you do not give it, the type is Text.',
      ],
      [
        ['style', 'add'],
        ['Tip', '--type', 'Bogus'],
        '--type takes Para, Char, or Para+Char, not Bogus.',
        '--type  The type of the style: Para, Char or Para+Char.',
      ],
      [
        ['section-type', 'add'],
        ['New', '--index', 'two'],
        '--index takes a whole number, from 0.',
        LIST_INDEX,
      ],
      [
        ['format', 'layout'],
        ['Text Only', '--hashes', 'many'],
        '--hashes takes a whole number from 0, or level.',
        HASHES,
      ],
      [
        ['field', 'set'],
        ['owner', '--color', '2,0'],
        `--color takes ${COLOR}.`,
        `--color  The colour of the text of a Text field: ${COLOR}. "" removes the colour.`,
      ],
      [
        ['label', 'set'],
        ['Red', '--color', '2,0'],
        `--color takes ${COLOR}.`,
        `--color  The colour: ${COLOR}. The entry for no label has none.`,
      ],
      [
        ['label', 'set'],
        ['Red', '--color', ''],
        `--color takes ${COLOR}.`,
        `--color  The colour: ${COLOR}. The entry for no label has none.`,
      ],
      [
        ['section-type', 'level'],
        ['pages', '0'],
        'KIND takes folders, groups, or files, not pages.',
        'KIND  folders, groups or files. A group is a text item with items under it.',
      ],
      [
        ['section-type', 'level'],
        ['folders', 'two'],
        'LEVEL takes a whole number, from 0.',
        'LEVEL  The binder level, from 0.',
      ],
      [
        ['section-type', 'level'],
        ['folders', ''],
        'LEVEL takes a whole number, from 0.',
        'LEVEL  The binder level, from 0.',
      ],
      [
        ['section-type', 'add'],
        ['New', '--index', ''],
        '--index takes a whole number, from 0.',
        LIST_INDEX,
      ],
      [
        ['format', 'layout'],
        ['Text Only', '--hashes', ' '],
        '--hashes takes a whole number from 0, or level.',
        HASHES,
      ],
      [
        ['item', 'add'],
        ['id:A', '--index', 'two'],
        '--index takes a whole number, from 0.',
        ADD_INDEX,
      ],
      [
        ['item', 'add'],
        ['id:A', '--index', ''],
        '--index takes a whole number, from 0.',
        ADD_INDEX,
      ],
      [
        ['item', 'move'],
        ['id:A', '--to', 'id:A', '--index', ''],
        '--index takes a whole number, from 0.',
        '--index  The place of the item under the new parent, from 0. If you do not give it, the item goes last.',
      ],
    ];
    for (const [words, rest, problem, form, exit] of cases) {
      expect(await told(run.command!, [...words, project(), ...rest], exit)).toBe(
        `${problem}\n\n  ${form}\n\n${helpLine(words)}`,
      );
    }
  });

  it('takes a whole number only as decimal digits alone', async () => {
    const options: [string[], string[], string, string][] = [
      [
        ['section-type', 'level'],
        ['folders'],
        'LEVEL takes a whole number, from 0.',
        'LEVEL  The binder level, from 0.',
      ],
      [
        ['item', 'add'],
        ['id:A', '--index'],
        '--index takes a whole number, from 0.',
        '--index  The place of the new item under its parent, from 0. If you do not give it, the new item goes last.',
      ],
      [
        ['format', 'layout'],
        ['Text Only', '--hashes'],
        '--hashes takes a whole number from 0, or level.',
        '--hashes  The number of hashes at the start of a title. 0 is no hashes. level gives one hash for each level of the item.',
      ],
      [
        ['format', 'layout'],
        ['Text Only', '--space-before'],
        '--space-before takes a whole number, from 0.',
        '--space-before  The space before each paragraph in the text formatting of the layout, in twips. A point is 20 twips. 0 is no space.',
      ],
    ];
    const notDigits = ['1e1', '0x2', '2.0', ' 2', '2 ', '+2', '007', '٢', '9007199254740993'];
    for (const [words, rest, problem, form] of options) {
      for (const given of notDigits) {
        expect(await tell(words, ...rest, given)).toBe(
          `${problem}\n\n  ${form}\n\n${helpLine(words)}`,
        );
      }
    }
  });

  it('lists each option the problem is about, as the usage writes it', async () => {
    expect(await tell(['format', 'metadata'])).toBe(
      'Give --key or --clear.\n\n' +
        '  --key  A metadata key of the project.\n' +
        '  --clear  Remove all keys first.\n\n' +
        'Run scriv-tools format metadata --help to see its arguments and options.\n',
    );
    expect(await tell(['section-type', 'level'], 'folders', '0')).toBe(
      'Give a section type, --add or --remove.\n\n' +
        '  TYPE  The name of the section type.\n' +
        '  --add  Add a level below this level.\n' +
        '  --remove  Remove this level.\n\n' +
        'Run scriv-tools section-type level --help to see its arguments and options.\n',
    );
    expect(await tell(['project', 'compile'], '--check')).toBe(
      '--field and --check need --output.\n\n' +
        '  -o, --output  The file to write, in place of stdout. A path that ends in / is a folder, for a file with the name of the project. - is stdout, for a compile to one ' +
        'file with no images. With --field, the folder to write the files under.\n\n' +
        'Run scriv-tools project compile --help to see its arguments and options.\n',
    );
  });

  it('writes nothing to the project', async () => {
    const dir = project();
    const before = (await heldProject(dir)).binder;
    await told(run.command!, ['item', 'set', dir, 'id:A', '--title', 'New', '--compile', 'maybe']);
    expect((await heldProject(dir)).binder).toEqual(before);
  });

  it('is told for saving a template', async () => {
    const dir = project();
    const file = path.join(path.dirname(dir), 'no.scrivtemplate');
    const save = ['template', 'save', dir, '-o', file, '--title', 'T', '--category', 'Fiction'];
    expect(await told(run.command!, save)).toBe(
      'Give --icon or --icon-image, but not both.\n\n' +
        '  --icon  An icon of Scrivener, by its name.\n' +
        '  --icon-image  An image file for the icon.\n\n' +
        'Run scriv-tools template save --help to see its arguments and options.\n',
    );
    expect(await told(run.command!, [...save, '--icon', 'a', '--styles', 'maybe'])).toBe(
      '--styles takes yes or no, not maybe.\n\n' +
        '  --styles  Give a project from the template the styles of the template: yes or no. If you do not give it, the value is no.\n\n' +
        'Run scriv-tools template save --help to see its arguments and options.\n',
    );
    expect(await told(run.command!, [...save, '--icon', 'a', '--icon-image', 'a.png'])).toBe(
      'Give --icon or --icon-image, but not both.\n\n' +
        '  --icon  An icon of Scrivener, by its name.\n' +
        '  --icon-image  An image file for the icon.\n\n' +
        'Run scriv-tools template save --help to see its arguments and options.\n',
    );
  });
});

describe('an error that is not a wrong command line', () => {
  it('is not told as the option it came from', async () => {
    const broken = new Error('broken');
    await expect(asOption('to', () => Promise.reject(broken))).rejects.toBe(broken);
  });

  it('is told in one line with where the usage is, with no stack, and exits 3 for a project that is not there', async () => {
    const missing = path.join(path.dirname(project()), 'missing.scriv');
    expect(await told(run.command!, ['item', 'find', missing, 'id:A'], EXIT.notFound)).toBe(
      `Project not found: ${missing}\n\nRun scriv-tools item find --help to see its arguments and options.\n`,
    );
  });
});

/** The words that run each command under `command`. */
async function commandsUnder(command: CommandDef, words: string[] = []) {
  const found: string[][] = [];
  for (const [word, sub] of Object.entries((await resolve(command.subCommands)) ?? {})) {
    const def = await resolve(sub);
    found.push([...words, word], ...(await commandsUnder(def, [...words, word])));
  }
  return found;
}

/** What the command line told on stderr for `rawArgs`, and its exit code. */
async function toldBy(rawArgs: string[]) {
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    const exit = await runCli(rawArgs);
    expect(out).not.toHaveBeenCalled();
    return {
      stderr: err.mock.calls.map(([chunk]) => String(chunk)).join(''),
      exit,
    };
  } finally {
    err.mockRestore();
    out.mockRestore();
  }
}

/** What the help of the command that `words` run shows, as a person reads it. */
async function helpOf(words: string[]): Promise<string> {
  const { stdout, stderr, exit } = await streams(run.command!, [...words, '--help']);
  expect(stderr).toBe('');
  expect(exit).toBe(EXIT.done);
  // The help is bold where colour is on, as FORCE_COLOR turns it on in CI: read it as shown.
  return stripVTControlCharacters(stdout);
}

describe('a usage', () => {
  it('names every command by the words that run it', async () => {
    expect(everyCommand.length).toBeGreaterThan(40);
    for (const words of everyCommand) {
      const shown = await helpOf(words);
      // A command that takes nothing has nothing after its words.
      const [usage] = shown.split('\n').filter((line) => line.startsWith('Usage: '));
      expect(`${usage} `).toContain(`Usage: scriv-tools ${words.join(' ')} `);
    }
  });

  it('names each argument that is missing, under the command’s name, and exits 2', async () => {
    expect(await toldBy(['format', 'layout'])).toEqual({
      stderr:
        'scriv-tools format layout needs PROJECT and LAYOUT.\n\n' +
        '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n' +
        '  LAYOUT  The name of the section layout.\n\n' +
        'Run scriv-tools format layout --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });
});

describe('an option that the command does not take', () => {
  it('is refused with the nearest option the command takes, and exits 2', async () => {
    expect(await toldBy(['item', 'add', project(), 'path:Draft', '--titel', 'T'])).toEqual({
      stderr:
        'scriv-tools item add has no option --titel. The nearest option is --title.\n\n' +
        helpLine(['item', 'add']),
      exit: EXIT.usage,
    });
  });

  it('says how to give a value that starts with -, when no option is near', async () => {
    expect(await toldBy(['item', 'set', project(), 'path:Draft', '-zebra'])).toEqual({
      stderr:
        'scriv-tools item set has no option -zebra. If -zebra is the value of an option, write it after an equals sign, such as --option=-zebra.\n\n' +
        helpLine(['item', 'set']),
      exit: EXIT.usage,
    });
    expect((await toldBy(['item', 'set', project(), 'path:Draft', '-z'])).stderr).toMatch(
      /^scriv-tools item set has no option -z\.\n\n/,
    );
  });

  it('is not looked for after --, where nothing is an option', async () => {
    const { stderr, exit } = await toldBy([
      'item',
      'find',
      project(),
      'path:Draft',
      '--',
      '--json',
    ]);
    expect(stderr).toMatch(/^Not a selector: "--json"\. .+\n\n {2}SELECTOR {2}/);
    expect(exit).toBe(EXIT.usage);
  });
});

describe('an error with --json', () => {
  it('is one line of JSON on stderr: its exit code by name, what was wrong, its arguments and the hint', async () => {
    const { stderr, exit } = await toldBy(['item', 'find', project(), 'id:ZZZ', '--json']);
    expect(JSON.parse(stderr)).toEqual({
      error: 'not_found',
      message: 'Nothing matches id:ZZZ',
      arguments: ['SELECTOR'],
      hint: 'Run scriv-tools item find --help to see its arguments and options.',
    });
    expect(stderr.endsWith('}\n')).toBe(true);
    expect(exit).toBe(EXIT.notFound);
  });

  it('is JSON for missing arguments too', async () => {
    const { stderr, exit } = await toldBy(['item', 'find', '--json']);
    expect(JSON.parse(stderr)).toMatchObject({
      error: 'usage_error',
      message: 'scriv-tools item find needs PROJECT and SELECTOR.',
      arguments: ['PROJECT', 'SELECTOR'],
    });
    expect(exit).toBe(EXIT.usage);
  });
});

/** What a command that is not there tells: that, and where the commands are listed. */
const unknownLines = (above: string, name: string) =>
  `${above} has no command ${name}.\nRun ${above} --help to see its commands.\n`;

describe('a command that is not there', () => {
  it('says so on stderr, without the usage, and exits 2', async () => {
    expect(await toldBy(['merge-nothing', 'a', 'b', 'c'])).toEqual({
      stderr: unknownLines('scriv-tools', 'merge-nothing'),
      exit: EXIT.usage,
    });
  });

  it('names the group it is not in', async () => {
    expect(await toldBy(['git', 'nope'])).toEqual({
      stderr: unknownLines('scriv-tools git', 'nope'),
      exit: EXIT.usage,
    });
  });

  it('names the nearest command when one is near', async () => {
    const { stderr, exit } = await toldBy(['item', 'fnd']);
    expect(stderr).toBe(
      'scriv-tools item has no command fnd. The nearest command is find.\nRun scriv-tools item --help to see its commands.\n',
    );
    expect(exit).toBe(EXIT.usage);
    expect((await toldBy(['itme'])).stderr).toBe(
      'scriv-tools has no command itme. The nearest command is item.\nRun scriv-tools --help to see its commands.\n',
    );
  });

  it('follows the groups down, and finds nothing wrong in a command that is there', async () => {
    expect(await usageErrorOf(tool, ['git', 'nope'])).toBe('scriv-tools git has no command nope.');
    const help = await helpOf(['git']);
    for (const command of ['setup', 'status', 'merge', 'complete-styles']) {
      expect(help).toContain(`\n  ${command} `);
    }
    expect(await usageErrorOf(tool, ['git', 'status'])).toBeUndefined();
    expect(await usageErrorOf(tool, ['version', 'merge-checksums', 'a', 'b', 'c'])).toBeUndefined();
    expect(await usageErrorOf(tool, ['--help'])).toBeUndefined();
  });
});

/** The usage line of a version that a version command takes. */
const versionUsage = (name: string, what: string) =>
  `  ${name}  ${what}: its .scriv folder, or the .scrivx file in the .scriv.\n`;

describe('a command given more words than its arguments take', () => {
  it.each([
    {
      words: ['version', 'compare', 'Was.scriv', 'Now.scriv', 'Extra.scriv'],
      said: 'scriv-tools version compare takes only WAS and NOW, so it does not take Extra.scriv. Leave out that word.',
      usage: versionUsage('WAS', 'The version before') + versionUsage('NOW', 'The version after'),
    },
    {
      words: ['project', 'files', 'Notes.scriv', 'one', 'two'],
      said: 'scriv-tools project files takes only PROJECT, so it does not take one and two. Leave out those words.',
      usage: '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n',
    },
    {
      words: ['version', 'merge-scrivx', 'a', 'b', 'c', 'd', 'e'],
      said: 'scriv-tools version merge-scrivx takes only BASE, OURS, THEIRS, and PATH, so it does not take e. Leave out that word.',
      usage:
        '  BASE  The file both came from: a .scrivx file\n' +
        '  OURS  The file to merge into: a .scrivx file\n' +
        '  THEIRS  The file to merge in: a .scrivx file\n' +
        '  PATH  The path of the file in the repository, which git gives to a merge driver as %P. The command uses it to name the file in its messages.\n',
    },
  ])(
    'stops $words.0 $words.1 before it reads a file, names each word too many, and exits 2',
    async ({ words, said, usage }) => {
      expect(await streams(run.command!, words)).toEqual({
        stdout: '',
        stderr: `${said}\n\n${usage}\nRun scriv-tools ${words[0]} ${words[1]} --help to see its arguments and options.\n`,
        exit: EXIT.usage,
      });
    },
  );

  it('names the word too many inside a selector, where an argument follows it', async () => {
    const words = ['item', 'import', 'Notes.scriv', 'id:A', 'text:a', 'text:b', 'notes.md'];
    expect(await streams(run.command!, words)).toEqual({
      stdout: '',
      stderr:
        'scriv-tools item import takes only PROJECT, SELECTOR, and FILE, so it does not take text:b. Leave out that word.\n\n' +
        '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n' +
        '  SELECTOR  The items, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. After it, you can add heading:<text> or text:<text> to select a section or paragraphs in the items. A text form alone selects in the whole project.\n' +
        '  FILE  The edited .md or .json file, or - to read the Markdown form from stdin. Put it last, after the text form of the selector if there is one.\n\n' +
        'Run scriv-tools item import --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it.each([
    {
      line: 'item import P.scriv id:X heading:Ending end.md extra.md',
      extra: 'extra.md. Leave out that word.',
    },
    {
      line: 'item import P.scriv id:X end.md more.md extra.md',
      extra: 'more.md and extra.md. Leave out those words.',
    },
    {
      line: 'item import P.scriv id:X heading:Ending text:a text:b',
      extra: 'text:a. Leave out that word.',
    },
    {
      line: 'item ingest P.scriv id:X heading:Ending notes extra',
      extra: 'extra. Leave out that word.',
    },
    {
      line: 'item copy P.scriv id:X heading:Ending Q.scriv R.scriv --new',
      extra: 'R.scriv. Leave out that word.',
    },
    {
      line: 'snapshot take P.scriv id:X heading:Ending Before After',
      extra: 'After. Leave out that word.',
    },
    { line: 'item import A.scriv id:X end.md extra.md', extra: 'extra.md. Leave out that word.' },
    { line: 'snapshot take A.scriv id:X Before After', extra: 'After. Leave out that word.' },
    {
      line: 'item copy A.scriv id:X Q.scriv R.scriv --new',
      extra: 'R.scriv. Leave out that word.',
    },
    { line: 'item ingest A.scriv id:X notes extra', extra: 'extra. Leave out that word.' },
    { line: 'item find P.scriv id:X text:a more', extra: 'more. Leave out that word.' },
  ])('names the words past the last argument, not the argument: $line', async ({ line, extra }) => {
    expect(await told(run.command!, line.split(' '))).toContain(`, so it does not take ${extra}\n`);
  });

  it.each([
    {
      selector: ['nonsense'],
      said: 'Not a selector: "nonsense". To name an item by its ID, give id:nonsense.',
    },
    { selector: ['id:A', 'headng:Setup'], said: 'Not a selector of text: "headng:Setup"' },
  ])('tells a wrong selector as wrong, not the file after it: $selector', async (given) => {
    const words = ['item', 'import', project(), ...given.selector, 'end.md'];
    const stderr = await told(run.command!, words);
    expect(stderr).toContain(given.said);
    expect(stderr).not.toContain('does not take');
  });

  it('keeps every word of an argument that takes one or more', async () => {
    const dirs = [project(), project()];
    const { exit } = await streams(run.command!, ['project', 'mac-device', ...dirs]);
    expect(exit).toBe(EXIT.done);
  });
});
