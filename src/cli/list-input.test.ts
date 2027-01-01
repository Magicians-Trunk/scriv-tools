import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { told } from '../../test/cli-streams.ts';
import { tool } from './main.ts';

/** A project that no test opens: each command line here stops before the project is read. */
const PROJECT = 'Notes.scriv';

/** The usage line of the project argument, as each command's error shows it. */
const PROJECT_USAGE =
  '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n';

/** The line that ends each usage error of `words`. */
const helpLine = (words: string) =>
  `Run scriv-tools ${words} --help to see its arguments and options.\n`;

// The command line loads a group's module only when it reaches it. The file loads the list commands
// once, before the tests, so no test pays for it.
beforeAll(async () => {
  await import('./lists.ts');
});

describe('the commands of the lists and the stylesheet', () => {
  it.each([
    ['section-type add', 'NAME', 'The name of the section type.'],
    ['section-type remove', 'TYPE', 'The name of the section type.'],
    ['label add', 'NAME', 'The name of the label.'],
    ['status remove', 'ENTRY', 'The name of the status.'],
    ['label title', 'TITLE', 'The new title of the list.'],
    ['field remove', 'FIELD', 'The ID of the custom field.'],
    ['style set', 'STYLE', 'The name of the style.'],
  ])('%s needs its project and %s, as its schema says, and exits 2', async (words, name, usage) => {
    expect(await told(tool, words.split(' '))).toBe(
      `scriv-tools ${words} needs PROJECT and ${name}.\n\n${PROJECT_USAGE}  ${name}  ${usage}\n\n${helpLine(words)}`,
    );
  });

  it('section-type level refuses --remove with --add, and with a section type, and exits 2', async () => {
    const words = ['section-type', 'level', PROJECT, 'folders', '0'];
    expect(await told(tool, [...words, '--add', '--remove'])).toBe(
      '--remove is wrong: give --add or --remove, not both.\n\n' +
        '  --remove  Remove this level.\n\n' +
        helpLine('section-type level'),
    );
    expect(await told(tool, [...words, 'Heading', '--remove'])).toBe(
      'TYPE is wrong: it does not go with --remove.\n\n' +
        '  TYPE  The name of the section type.\n\n' +
        helpLine('section-type level'),
    );
  });

  it('section-type level refuses no section type, --add or --remove, before it opens the project, and exits 2', async () => {
    expect(await told(tool, ['section-type', 'level', PROJECT, 'folders', '0'])).toBe(
      'Give a section type, --add or --remove.\n\n' +
        '  TYPE  The name of the section type.\n' +
        '  --add  Add a level below this level.\n' +
        '  --remove  Remove this level.\n\n' +
        helpLine('section-type level'),
    );
  });

  it('field choice refuses what --add and --remove would drop, and exits 2', async () => {
    const words = ['field', 'choice', PROJECT, 'source', 'Interview'];
    expect(await told(tool, [...words, '--add', '--remove'])).toBe(
      '--remove is wrong: give --add or --remove, not both.\n\n' +
        '  --remove  Remove the choice.\n\n' +
        helpLine('field choice'),
    );
    expect(await told(tool, [...words, '--add', '--name', 'Talk'])).toBe(
      '--name is wrong: it does not go with --add, since CHOICE names the new choice.\n\n' +
        '  --name  The new name of the choice.\n\n' +
        helpLine('field choice'),
    );
    expect(await told(tool, [...words, '--remove', '--name', 'Talk', '--index', '0'])).toBe(
      '--name is wrong: it does not go with --remove. --index is wrong: it does not go with --remove.\n\n' +
        '  --name  The new name of the choice.\n' +
        '  --index  The place in the list, as the project lists command prints it, from 0. If you do not give it, a new choice goes last, and a choice stays where it is.\n\n' +
        helpLine('field choice'),
    );
    expect(await told(tool, [...words, '--add', '--remove', '--name', 'Talk'])).toBe(
      '--remove is wrong: give --add or --remove, not both. ' +
        '--name is wrong: it does not go with --add, since CHOICE names the new choice. ' +
        '--name is wrong: it does not go with --remove.\n\n' +
        '  --remove  Remove the choice.\n' +
        '  --name  The new name of the choice.\n\n' +
        helpLine('field choice'),
    );
  });

  it('style add refuses a type that a style does not have, and names the nearest, and exits 2', async () => {
    expect(await told(tool, ['style', 'add', PROJECT, 'Aside', '--type', 'Chars'])).toBe(
      '--type takes Para, Char, or Para+Char, not Chars. The nearest value is Char.\n\n' +
        '  --type  The type of the style: Para, Char or Para+Char.\n\n' +
        helpLine('style add'),
    );
  });
});
