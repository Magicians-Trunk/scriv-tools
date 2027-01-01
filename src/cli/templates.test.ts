import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams, told } from '../../test/cli-streams.ts';
import { writtenOn } from '../../test/written-on.ts';
import { readTemplate } from '../project/template.ts';
import { TEMPLATE_AUTHOR_FIELDS } from '../project/template-placeholders.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import type { Tool } from '@magicians/command-line/tool';
import { heldProject } from '../../test/held-fixture.ts';
import { WRITING } from '../project/sitting-files.ts';
import { diskCalls } from '../project/local-files.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);
const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

let folder: string;
let template: string;
const TEXT = 'By <$template_firstName> <$template_lastName>, <$template_phoneNumber>.';
const save = ['--title', 'Test Novel', '--category', 'Tests'];

/** The usage line of `--author-file`, and the line that ends each usage error of `project new`. */
const AUTHOR_FILE =
  '  --author-file  A JSON file with the details of the author, in place of the --author options: ' +
  `${TEMPLATE_AUTHOR_FIELDS.join(', ')}.\n\n` +
  'Run scriv-tools project new --help to see its arguments and options.\n';

/** What the usage line of `--words` says. */
const WORDS_HELP =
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
  'If a style marker cuts a word, the command replaces the whole word when the map has it, and each part if not.';

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-templates-'));
  template = path.join(folder, 'Test Novel.scrivtemplate');
  const source = (await stdout('project', 'new', 'Source', '--folder', folder)).trim();
  const markdown = path.join(folder, 'text.md');
  fs.writeFileSync(markdown, TEXT);
  await stdout('item', 'ingest', source, 'path:Draft', markdown);
  await stdout('template', 'save', source, '-o', template, ...save, '--icon', 'TemplateBlank');
});

/** The text of every document in a project made from the template. */
async function made(name: string, ...options: string[]) {
  const dir = (
    await stdout('project', 'new', name, '--folder', folder, '--template', template, ...options)
  ).trim();
  const data = path.join(dir, 'Files', 'Data');
  return fs
    .readdirSync(data, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('content.rtf'))
    .map((file) => fs.readFileSync(path.join(data, file), 'utf8'))
    .join('');
}

describe('templates', () => {
  it('lists the templates in a folder', async () => {
    expect(await stdout('template', 'list', folder)).toBe(
      `Test Novel\tTests\t${template}\tTemplateBlank\tno\n`,
    );
  });

  it('lists the templates as JSON with --json', async () => {
    expect(JSON.parse(await stdout('template', 'list', folder, '--json'))).toEqual([
      {
        title: 'Test Novel',
        category: 'Tests',
        file: template,
        icon: 'TemplateBlank',
        styles: false,
      },
    ]);
  });

  it('lists each one with its icon and styles, as template save takes them', async () => {
    const listed = path.join(folder, 'listed');
    const source = path.join(folder, 'Source.scriv');
    const first = path.join(listed, 'A.scrivtemplate');
    const second = path.join(listed, 'B.scrivtemplate');
    const image = path.join(folder, 'listed-icon.png');
    fs.writeFileSync(image, Uint8Array.from([1, 2, 3]));
    await stdout(
      'template',
      'save',
      source,
      '-o',
      first,
      ...save,
      '--icon',
      'TemplateNovel',
      '--styles',
      'yes',
    );
    await stdout('template', 'save', source, '-o', second, ...save, '--icon-image', image);
    expect(await stdout('template', 'list', listed)).toBe(
      `Test Novel\tTests\t${first}\tTemplateNovel\tyes\n` +
        `Test Novel\tTests\t${second}\tcustom image\tno\n`,
    );
  });

  it('saves one with an image as its icon and its styles', async () => {
    const image = path.join(folder, 'icon.png');
    const file = path.join(folder, 'image', 'Image.scrivtemplate');
    fs.writeFileSync(image, Uint8Array.from([1, 2, 3]));
    const source = path.join(folder, 'Source.scriv');
    await stdout(
      'template',
      'save',
      source,
      '-o',
      file,
      ...save,
      '--icon-image',
      image,
      '--styles',
      'yes',
    );
    expect(await readTemplate(file)).toMatchObject({
      icon: { image: Uint8Array.from([1, 2, 3]) },
      includeStyles: true,
    });
    expect((await readTemplate(template)).includeStyles).toBe(false);
  });

  it('needs its title and category, as its schema says, before it opens the project', async () => {
    const source = path.join(folder, 'Source.scriv');
    expect(
      await told(run.command!, ['template', 'save', source, '-o', 'Notes.scrivtemplate']),
    ).toBe(
      'scriv-tools template save needs --title and --category.\n\n' +
        '  --title  The title of the template.\n' +
        '  --category  The category of the template: Fiction, NonFiction, Scriptwriting, Miscellaneous or a new category.\n\n' +
        'Run scriv-tools template save --help to see its arguments and options.\n',
    );
  });
});

describe('new --template', () => {
  it('fills the placeholders from the options', async () => {
    const text = await made(
      'Options',
      '--author-first-name',
      'Ada',
      '--author-phone-number',
      '123',
    );
    expect(text).toContain('By Ada <$template_lastName>, 123.');
  });

  it('fills them from a file', async () => {
    const author = path.join(folder, 'author.json');
    fs.writeFileSync(author, JSON.stringify({ firstName: 'Ada', lastName: 'Byron' }));
    expect(await made('File', '--author-file', author)).toContain(
      'By Ada Byron, <$template_phoneNumber>.',
    );
  });

  it('refuses a file that is not the author fields as text, and options beside a file', async () => {
    const author = path.join(folder, 'author-bad.json');
    const authored = (text: string, ...options: string[]) => {
      fs.writeFileSync(author, text);
      const args = ['project', 'new', 'Refused', '--folder', folder, '--template', template];
      return told(run.command!, [...args, '--author-file', author, ...options]);
    };
    expect(await authored('{')).toBe(
      `${author} does not hold valid JSON. --author-file takes a JSON file.\n\n${AUTHOR_FILE}`,
    );
    expect(await authored('["Ada"]')).toBe(
      `--author-file takes an object, not ["Ada"].\n\n${AUTHOR_FILE}`,
    );
    expect(await authored('{"firstName": 1, "nickname": "Ada"}')).toBe(
      'firstName in --author-file takes a string, not 1. ' +
        `--author-file is wrong: an author has no nickname.\n\n${AUTHOR_FILE}`,
    );
    expect(await authored('{}', '--author-first-name', 'Ada')).toBe(
      '--author-file replaces --author-first-name. Give the file or the options, not both.\n\n' +
        AUTHOR_FILE.replace(
          '\n\n',
          '\n  --author-first-name  The text for <$template_firstName>.\n\n',
        ),
    );
  });

  it('refuses the options that fill a template without --template, and makes nothing', async () => {
    const author = path.join(folder, 'author-untemplated.json');
    fs.writeFileSync(author, '{');
    const args = ['project', 'new', 'Untemplated', '--folder', folder];
    expect(
      await told(run.command!, [...args, '--author-file', author, '--author-first-name', 'Ada']),
    ).toBe(
      '--author-first-name is wrong: it takes --template. ' +
        '--author-file is wrong: it takes --template.\n\n' +
        `  --author-first-name  The text for <$template_firstName>.\n${AUTHOR_FILE}`,
    );
    expect(await told(run.command!, [...args, '--keep-placeholders'])).toBe(
      '--keep-placeholders is wrong: it takes --template.\n\n' +
        '  --keep-placeholders  Do not fill the placeholders of the template. They stay as they are.\n\n' +
        'Run scriv-tools project new --help to see its arguments and options.\n',
    );
    expect(fs.existsSync(path.join(folder, 'Untemplated.scriv'))).toBe(false);
  });

  it('leaves them as written when told to', async () => {
    expect(await made('Kept', '--author-first-name', 'Ada', '--keep-placeholders')).toContain(TEXT);
  });

  it('names the machine it is made on, as a blank one does', async () => {
    const blank = await stdout('project', 'new', 'Blank Here', '--folder', folder);
    const from = await stdout(
      'project',
      'new',
      'Made Here',
      '--folder',
      folder,
      '--template',
      template,
    );
    expect(
      await Promise.all([blank, from].map(async (dir) => (await heldProject(dir.trim())).device)),
    ).toEqual(['Adas-MacBook-Pro', 'Adas-MacBook-Pro']);
  });
});

describe('project new, blank', () => {
  it('compiles a link to its words until the compile choices convert links', async () => {
    const dir = (await stdout('project', 'new', 'Linked', '--folder', folder)).trim();
    const markdown = path.join(folder, 'linked.md');
    fs.writeFileSync(markdown, 'See [the page](https://example.com).\n');
    await stdout('item', 'ingest', dir, 'path:Draft', markdown);
    expect(await stdout('project', 'compile', dir)).toContain('See the page.\n');
    const choices = path.join(folder, 'choices.json');
    fs.writeFileSync(choices, JSON.stringify({ convertLinks: true }));
    await stdout('project', 'choices', dir, '--set', choices);
    expect(await stdout('project', 'compile', dir)).toContain(
      'See [the page](https://example.com).\n',
    );
  });

  it('writes each file to a temporary file beside the .scriv, which then takes its place', async () => {
    const renamed: string[] = [];
    const from: string[] = [];
    const rename = diskCalls.rename.bind(diskCalls);
    vi.spyOn(diskCalls, 'rename').mockImplementation((temporary, to) => {
      renamed.push(path.basename(to));
      from.push(temporary);
      return rename(temporary, to);
    });
    const dir = (await stdout('project', 'new', 'Safely', '--folder', folder)).trim();
    expect(renamed).toContain('Safely.scrivx');
    expect(from.filter((temporary) => path.dirname(temporary) !== folder)).toEqual([]);
    expect(from.filter((temporary) => !temporary.endsWith(WRITING))).toEqual([]);
    expect((await heldProject(dir)).binder.length).toBeGreaterThan(0);
  });

  it('makes nothing where the project is there already', async () => {
    await stdout('project', 'new', 'Twice', '--folder', folder);
    expect(
      await told(run.command!, ['project', 'new', 'Twice', '--folder', folder], EXIT.alreadyThere),
    ).toContain('Twice.scriv');
  });
});

describe('project new, with --dry-run and --json', () => {
  it('prints the folder that a blank project would take, and writes nothing', async () => {
    const dir = path.join(folder, 'Planned.scriv');
    expect(await ran('project', 'new', 'Planned', '--folder', folder, '--dry-run')).toEqual({
      stdout: `${dir}\n`,
      stderr: 'The command wrote nothing, because --dry-run was given.\n',
      exit: EXIT.done,
    });
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('takes a folder relative to the current one', async () => {
    const relative = path.relative(process.cwd(), folder);
    const dir = path.join(folder, 'Planned Here.scriv');
    const { stdout: printed } = await ran(
      'project',
      'new',
      'Planned Here',
      '--folder',
      relative,
      '--dry-run',
    );
    expect(printed).toBe(`${dir}\n`);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('writes nothing from a template either', async () => {
    const dir = path.join(folder, 'Planned From.scriv');
    const { stdout: printed } = await ran(
      'project',
      'new',
      'Planned From',
      '--folder',
      folder,
      '--template',
      template,
      '--dry-run',
    );
    expect(printed).toBe(`${dir}\n`);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('stops where the project from a template is there already', async () => {
    await stdout('project', 'new', 'Taken', '--folder', folder);
    const again = ['project', 'new', 'Taken', '--folder', folder, '--template', template];
    expect(await told(run.command!, [...again, '--dry-run'], EXIT.alreadyThere)).toContain(
      'Taken.scriv',
    );
  });

  it('prints the project it made as JSON', async () => {
    const dir = path.join(folder, 'As Json.scriv');
    const { stdout: printed } = await ran(
      'project',
      'new',
      'As Json',
      '--folder',
      folder,
      '--json',
    );
    expect(JSON.parse(printed)).toEqual({
      dryRun: false,
      written: [dir],
      removed: [],
      warnings: [],
    });
    expect((await heldProject(dir)).device).toBe('Adas-MacBook-Pro');
  });
});

describe('scrub', () => {
  it('with --dry-run, prints the copy it would write, and writes nothing', async () => {
    const source = (await stdout('project', 'new', 'Scrub Planned', '--folder', folder)).trim();
    const copy = path.join(folder, 'planned-fixture.scriv');
    const { stdout: printed, stderr } = await ran(
      'project',
      'scrub',
      source,
      copy,
      '--dry-run',
      '--json',
    );
    expect(JSON.parse(printed)).toEqual({
      dryRun: true,
      written: [copy],
      removed: [],
      warnings: [],
    });
    expect(stderr).toBe('');
    expect(fs.existsSync(copy)).toBe(false);
  });

  it('writes a copy for a test fixture, which the rest of the commands can read', async () => {
    const source = (await stdout('project', 'new', 'Scrubbed', '--folder', folder)).trim();
    const copy = path.join(folder, 'fixture.scriv');
    expect(await stdout('project', 'scrub', source, copy)).toBe(`${copy}\n`);
    expect(fs.existsSync(path.join(copy, 'Settings', 'ui.plist'))).toBe(false);
    expect((await heldProject(copy)).device).toBe('Mac');
    expect((await heldProject(source)).device).toBe('Adas-MacBook-Pro');
  });

  it('swaps the words of the documents and binder through a word map, and refuses one that is not', async () => {
    const source = (await stdout('project', 'new', 'Swapped', '--folder', folder)).trim();
    const words = path.join(folder, 'words.json');
    const binder = { draft: 'lorem', research: 'ipsumdol', trash: 'sitam' };
    fs.writeFileSync(words, JSON.stringify({ swapped: 'loremip', ...binder }));
    const copy = path.join(folder, 'swapped-fixture.scriv');
    expect(await stdout('project', 'scrub', source, copy, '--words', words)).toBe(`${copy}\n`);
    expect((await heldProject(copy)).binder.map(({ title }) => title)).toEqual([
      'Lorem',
      'Ipsumdol',
      'Sitam',
    ]);
    fs.writeFileSync(words, JSON.stringify({ Swapped: 'loremip' }));
    const unmade = path.join(folder, 'refused.scriv');
    expect(await told(run.command!, ['project', 'scrub', source, unmade, '--words', words])).toBe(
      'Swapped in --words is wrong: a word map takes a lower case word and letters of its length.\n\n' +
        `  --words  ${WORDS_HELP}\n\n` +
        'Run scriv-tools project scrub --help to see its arguments and options.\n',
    );
    fs.writeFileSync(words, JSON.stringify({ my: 1, My: 'la' }));
    expect(await told(run.command!, ['project', 'scrub', source, unmade, '--words', words])).toBe(
      'my in --words takes a string, not 1. ' +
        'My in --words is wrong: a word map takes a lower case word and letters of its length.\n\n' +
        `  --words  ${WORDS_HELP}\n\n` +
        'Run scriv-tools project scrub --help to see its arguments and options.\n',
    );
    expect(fs.existsSync(unmade)).toBe(false);
  });
});

describe('mac-device', () => {
  it('has each project file it is given say Mac, listing those it wrote', async () => {
    const onMachine = (await stdout('project', 'new', 'On A Machine', '--folder', folder)).trim();
    const onMac = (await stdout('project', 'new', 'On Mac', '--folder', folder)).trim();
    const mac = path.join(onMac, 'On Mac.scrivx');
    fs.writeFileSync(mac, writtenOn(await heldProject(mac), 'Mac'));
    const file = path.join(onMachine, 'On A Machine.scrivx');
    fs.writeFileSync(file, writtenOn(await heldProject(file), 'Adas-MacBook-Pro'));
    expect(await stdout('project', 'mac-device', file, onMac)).toBe(`${file}\n`);
    expect(
      await Promise.all([onMachine, onMac].map(async (dir) => (await heldProject(dir)).device)),
    ).toEqual(['Mac', 'Mac']);
  });
});
