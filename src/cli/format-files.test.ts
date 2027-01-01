import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { OTHER_FORMAT, secondFormat } from '../../test/fence-languages-project.ts';
import { fixtureOnDisk, STYLES } from '../../test/fixture.ts';
import { listFormats, PROJECT_FORMATS, readFormatFile } from '../compile/compile-format.ts';
import { itemCompiles } from '../compile/item-compile.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { Tool } from '@magicians/command-line/tool';
import { openProject } from '../project/open-project.ts';
import { heldProject } from '../../test/held-fixture.ts';
import { takeInFormat } from '../compile/take-in.ts';

const run = vi.hoisted(() => ({
  command: undefined as Tool | undefined,
  /** The `.scriv` folder of the test's project, on the disk in memory. */
  dir: '',
}));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/**
 * A fixture project on the disk in memory, which the commands open and save there, its format
 * changed as given. Returns its folder.
 */
function held(format?: (format: Scrformat) => void): string {
  run.dir = fixtureOnDisk({ items: [], ...(format ? { format } : {}) });
  return run.dir;
}

/** A file's path on the disk in memory, beside the test's project and outside it. */
const outside = (name: string) => path.join(path.dirname(run.dir), 'Out', name);

/** Writes a file on the disk in memory, with the folders it is in. */
function put(file: string, bytes: Uint8Array) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

/** Runs the command line, and gives what it wrote to stdout. */
const stdout = async (...rawArgs: string[]) => (await streams(run.command!, rawArgs)).stdout;

/** Every file beside the test's project and in it, by its path, with its bytes. */
function snapshot(): Map<string, Uint8Array> {
  const folder = path.dirname(run.dir);
  const found = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' });
  return new Map(
    found
      .map((file) => path.join(folder, file))
      .filter((file) => fs.statSync(file).isFile())
      .map((file): [string, Uint8Array] => [file, fs.readFileSync(file)]),
  );
}

describe('format export', () => {
  it("refuses to write into the project's own formats, and writes nothing", async () => {
    const dir = held();
    const before = snapshot();
    const into = path.join(dir, ...PROJECT_FORMATS, 'Other.scrformat');
    const said = await refused(
      streams(run.command!, ['format', 'export', dir, 'Fixture Format', '-o', into]),
    );
    expect(said).toContain(
      `${into} is in the project's compile formats. Export the format to a file outside them.`,
    );
    expect(snapshot()).toEqual(before);
  });

  it("refuses the project's own formats in other capitals, as one folder on a Mac's disk", async () => {
    const dir = held();
    const before = snapshot();
    const formats = PROJECT_FORMATS.map((folder) => folder.toUpperCase());
    const into = path.join(dir, ...formats, 'Other.scrformat');
    const said = await refused(
      streams(run.command!, ['format', 'export', dir, 'Fixture Format', '-o', into]),
    );
    expect(said).toContain(`${into} is in the project's compile formats.`);
    expect(snapshot()).toEqual(before);
  });

  it('writes a format of the project to a .scrformat file, and says where', async () => {
    const dir = held();
    const file = outside('Fixture.scrformat');
    expect(await stdout('format', 'export', dir, 'Fixture Format', '-o', file)).toBe(`${file}\n`);
    const own = path.join(dir, ...PROJECT_FORMATS, 'Fixture-Format.scrformat');
    expect(fs.readFileSync(file)).toEqual(fs.readFileSync(own));
  });

  it('keeps a file that is there already, also in a dry run, and replaces it with --replace', async () => {
    const dir = held();
    const file = outside('Fixture.scrformat');
    const command = ['format', 'export', dir, 'Fixture Format', '-o', file];
    await stdout(...command);
    fs.writeFileSync(file, 'mine');
    for (const line of [command, [...command, '--dry-run']]) {
      expect(await refused(streams(run.command!, line), EXIT.alreadyThere)).toContain(
        `${file} is there already, so the command wrote nothing. Give another path, or add --replace to replace the file.`,
      );
    }
    expect(fs.readFileSync(file, 'utf8')).toBe('mine');
    await stdout(...command, '--replace');
    expect(fs.readFileSync(file, 'utf8')).not.toBe('mine');
  });

  it('writes the last format used where the command line names none', async () => {
    const dir = held();
    const [named, last] = [outside('Named.scrformat'), outside('Last.scrformat')];
    await stdout('format', 'export', dir, 'Fixture Format', '-o', named);
    await stdout('format', 'export', dir, '-o', last);
    expect(fs.readFileSync(last)).toEqual(fs.readFileSync(named));
  });

  it('stops on a format the project does not have, and writes nothing', async () => {
    const dir = held();
    const before = snapshot();
    const said = await refused(
      streams(run.command!, ['format', 'export', dir, 'Gone', '-o', outside('x.scrformat')]),
      EXIT.notFound,
    );
    expect(said).toContain('Compile format not found: Gone');
    expect(snapshot()).toEqual(before);
  });
});

/** The project's format, exported, and the project it went from. */
async function exportedFixture(format?: (format: Scrformat) => void) {
  const dir = held(format);
  const file = outside('Fixture.scrformat');
  await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
  return { dir, file };
}

describe('format import', () => {
  it('fails on a name the project already has, and leaves the project as it was', async () => {
    const { dir, file } = await exportedFixture();
    const before = snapshot();
    const said = await refused(streams(run.command!, ['format', 'import', dir, file]));
    expect(said).toContain(
      'The project already has a format "Fixture Format". Give the format a free name with --name.',
    );
    expect(snapshot()).toEqual(before);
  });

  it('takes the format in under a free name that --name gives, with a new ID', async () => {
    const { dir, file } = await exportedFixture();
    const id = (await readFormatFile(file)).id;
    const written = await stdout('format', 'import', dir, file, '--name', 'Second');
    const target = path.join(dir, ...PROJECT_FORMATS, 'Second.scrformat');
    expect(written).toContain(target);
    const formats = await listFormats(await openProject(dir));
    expect(formats.map(({ name }) => name)).toEqual(['Fixture Format', 'Second']);
    expect(formats[1]!.id).not.toBe(id);
  });

  it('takes a format under its own name, and a dry run writes nothing', async () => {
    const { dir, file } = await exportedFixture();
    await stdout('format', 'set', dir, 'Fixture Format', '--name', 'Renamed');
    const before = snapshot();
    await stdout('format', 'import', dir, file, '--dry-run');
    expect(snapshot()).toEqual(before);
    await stdout('format', 'import', dir, file);
    expect((await listFormats(await openProject(dir))).map(({ name }) => name)).toEqual([
      'Fixture Format',
      'Renamed',
    ]);
  });

  it('takes --name FILE=NAME for its one file, as well as --name NAME', async () => {
    const { dir, file } = await exportedFixture();
    await stdout('format', 'import', dir, file, '--name', `${file}=Second`);
    expect((await listFormats(await openProject(dir))).map(({ name }) => name)).toEqual([
      'Fixture Format',
      'Second',
    ]);
  });
});

/** The project's format, exported to two files, and the project it went from. */
async function exportedTwice() {
  const { dir, file: first } = await exportedFixture();
  const second = outside('Again.scrformat');
  await stdout('format', 'export', dir, 'Fixture Format', '-o', second);
  return { dir, first, second };
}

/** The names of the project's formats. */
const names = async (dir: string) =>
  (await listFormats(await heldProject(dir))).map(({ name }) => name);

describe('format import of a format whose fenced Code Block is its code blocks style', () => {
  it('takes the setting off, and says so on stderr', async () => {
    const { dir, file } = await exportedFixture((format) => {
      const code = format.styles!.find(({ name }) => name === 'Code Block')!;
      code.prefix = '```\n';
      code.suffix = '\n```';
    });
    const { stderr } = await streams(run.command!, ['format', 'import', dir, file, '--name', 'In']);
    expect(stderr).toBe(
      'The compile format "In" fences its "Code Block" style, so the format\'s code blocks setting is now off. That setting puts a tab before each line, which turns a fence into code.\n',
    );
    const imported = (await listFormats(await openProject(dir))).find(({ name }) => name === 'In')!;
    expect(imported.model.mmd?.codeBlockStyleId).toBeUndefined();
  });

  it('gives the warning in the JSON of an import of several files, once for that format', async () => {
    const { dir, file } = await exportedFixture((format) => {
      const code = format.styles!.find(({ name }) => name === 'Code Block')!;
      code.prefix = '```\n';
      code.suffix = '\n```';
    });
    const plain = outside('Plain.scrformat');
    await stdout('format', 'set', dir, '--code-block', '');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', plain);
    const args = ['--name', `${file}=Fenced`, '--name', `${plain}=Plain`, '--json'];
    const { warnings } = JSON.parse(await stdout('format', 'import', dir, file, plain, ...args));
    expect(warnings).toEqual([
      'The compile format "Fenced" fences its "Code Block" style, so the format\'s code blocks setting is now off. That setting puts a tab before each line, which turns a fence into code.',
    ]);
  });

  it('gives no warning for a format whose code blocks setting is already off', async () => {
    const dir = held();
    const file = outside('Plain.scrformat');
    await stdout('format', 'set', dir, '--code-block', '');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
    const { stderr } = await streams(run.command!, ['format', 'import', dir, file, '--name', 'In']);
    expect(stderr).toBe('');
    const json = await stdout('format', 'import', dir, file, '--name', 'Again', '--json');
    expect(JSON.parse(json).warnings).toEqual([]);
  });
});

describe('format import of several files', () => {
  it('takes every file, each under its own new ID and the name --name FILE=NAME gives it', async () => {
    const { dir, first, second } = await exportedTwice();
    const id = (await readFormatFile(first)).id;
    await stdout(
      'format',
      'import',
      dir,
      first,
      second,
      `--name=${first}=One`,
      '--name',
      `${second}=Two`,
    );
    const formats = await listFormats(await openProject(dir));
    expect(formats.map(({ name }) => name)).toEqual(['Fixture Format', 'One', 'Two']);
    expect(new Set([id, formats[1]!.id, formats[2]!.id]).size).toBe(3);
  });

  it('refuses them all for each name the project has, and writes nothing', async () => {
    const { dir, first, second } = await exportedTwice();
    const before = snapshot();
    const said = await refused(
      streams(run.command!, ['format', 'import', dir, first, second, '--name', `${first}=One`]),
    );
    expect(said).toContain(
      `${second}: The project already has a format "Fixture Format".\nGive each of those files a free name with --name FILE=NAME.`,
    );
    expect(said).not.toContain(`${first}:`);
    expect(snapshot()).toEqual(before);
  });

  it('refuses them all for a name that two of the files take', async () => {
    const { dir, first, second } = await exportedTwice();
    await stdout('format', 'set', dir, 'Fixture Format', '--name', 'Renamed');
    const before = snapshot();
    const said = await refused(streams(run.command!, ['format', 'import', dir, first, second]));
    expect(said).toContain(
      `${second}: Another file of this import takes the name "Fixture Format".`,
    );
    expect(snapshot()).toEqual(before);
    expect(await names(dir)).toEqual(['Renamed']);
  });

  it('refuses --name for a file not on the line, and a second name for one file', async () => {
    const { dir, first, second } = await exportedTwice();
    const before = snapshot();
    const said = await told(run.command!, [
      'format',
      'import',
      dir,
      first,
      second,
      '--name',
      'Gone.scrformat=One',
      '--name',
      `${second}=Two`,
      '--name',
      `${second}=Three`,
      '--',
    ]);
    expect(said).toContain('--name Gone.scrformat=One names no file of the import.');
    expect(said).toContain(`--name gives ${second} two names.`);
    expect(said).toContain(
      "Give each file at most one name, as --name FILE=NAME, with FILE the file's path.",
    );
    expect(snapshot()).toEqual(before);
  });

  it('refuses a --name with no value, and writes nothing', async () => {
    const { dir, file } = await exportedFixture();
    const before = snapshot();
    const said = await refused(streams(run.command!, ['format', 'import', dir, file, '--name=']));
    expect(said).toContain('A format needs a name.');
    expect(snapshot()).toEqual(before);
  });

  it('stops on a file of them that is no compile format, and writes nothing', async () => {
    const { dir, first } = await exportedTwice();
    const other = outside('Other.scrformat');
    put(other, new TextEncoder().encode('<Other/>'));
    const before = snapshot();
    const said = await refused(
      streams(run.command!, ['format', 'import', dir, first, other, '--name', `${first}=One`]),
    );
    expect(said).toContain('has no <CompileFormat> element.');
    expect(snapshot()).toEqual(before);
  });

  it('takes FILE as the command line gives it or in full, as the error names it', async () => {
    const { dir, first, second } = await exportedTwice();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.dirname(first));
    const typed = path.basename(first);
    const said = await refused(streams(run.command!, ['format', 'import', dir, typed, second]));
    expect(said).toContain(`${first}: The project already has a format "Fixture Format".`);
    await stdout(
      'format',
      'import',
      dir,
      typed,
      second,
      '--name',
      `${first}=One`,
      '--name',
      `./Again.scrformat=Two`,
    );
    cwd.mockRestore();
    expect(await names(dir)).toEqual(['Fixture Format', 'One', 'Two']);
  });

  it('takes FILE=NAME for its one file given another way, and a name with = in it', async () => {
    const { dir, file } = await exportedFixture();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.dirname(file));
    await stdout(
      'format',
      'import',
      dir,
      `./${path.basename(file)}`,
      '--name',
      `${path.basename(file)}=A=B`,
    );
    cwd.mockRestore();
    expect(await names(dir)).toEqual(['A=B', 'Fixture Format']);
  });

  it('refuses a file given twice, as two files of one name', async () => {
    const { dir, file } = await exportedFixture();
    await stdout('format', 'set', dir, 'Fixture Format', '--name', 'Renamed');
    const said = await refused(streams(run.command!, ['format', 'import', dir, file, file]));
    expect(said).toContain(`${file}: Another file of this import takes the name "Fixture Format".`);
    expect(await names(dir)).toEqual(['Renamed']);
  });

  it('refuses two names for its one file', async () => {
    const { dir, file } = await exportedFixture();
    const said = await told(run.command!, [
      'format',
      'import',
      dir,
      file,
      '--name',
      'One',
      '--name',
      'Two',
    ]);
    expect(said).toContain(`--name gives ${file} two names.`);
    expect(await names(dir)).toEqual(['Fixture Format']);
  });
});

/** The fixture's format with its Code Block fenced, and that style its code blocks style. */
function fenceCode(format: Scrformat) {
  const code = format.styles!.find(({ name }) => name === 'Code Block')!;
  code.prefix = '```\n';
  code.suffix = '\n```';
}

/** A project in memory with one item of two lines of code, its format's Code Block fenced. */
function heldCode(): string {
  const text = '<$Scr_Ps::0>let x;\\\nlet y;<!$Scr_Ps::0>';
  const items = [{ id: 'A', title: 'A', text, styles: [STYLES.codeBlock] }];
  run.dir = fixtureOnDisk({ items, format: fenceCode });
  return run.dir;
}

describe('an import of code in a new language, beside a format that can take none', () => {
  it.each([
    [
      'has no fence',
      false,
      /^The compile format "Other" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow\. So it has no "Code Block ts", and code in that style compiles with no fence\.$/,
    ],
    [
      'is damaged',
      true,
      /Other\.scrformat is not well-formed XML, .* So it takes no "Code Block ts" style\.$/s,
    ],
  ])('imports the code, and warns where the other format %s', async (_, damaged, said) => {
    const dir = heldCode();
    const other = await secondFormat(await openProject(dir), (style) => void (style.prefix = ''));
    const text = damaged ? other.replace('</CompileFormat>', '') : other;
    const file = path.join(dir, OTHER_FORMAT);
    fs.writeFileSync(file, text);
    const markdown = outside('a.md');
    fs.mkdirSync(path.dirname(markdown));
    await stdout('item', 'export', dir, 'id:A', '-o', outside('a'));
    const exported = fs.readFileSync(markdown, 'utf8');
    expect(exported).toContain('```\nlet x;');
    fs.writeFileSync(markdown, exported.replace('```\n', '```ts\n'));
    const words = ['item', 'import', dir, 'id:A', markdown, '--json'];
    const { stdout: printed } = await streams(run.command!, words);
    expect(JSON.parse(printed).warnings).toEqual([expect.stringMatching(said)]);
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
    const compiled = await stdout('project', 'compile', dir, '--format', 'Fixture Format');
    expect(compiled).toContain('```ts\nlet x;\nlet y;\n```');
  });
});

describe('a compile through a format whose fenced Code Block is its code blocks style', () => {
  it('compiles with that setting off, says so on stderr, and leaves the file as it is', async () => {
    const dir = heldCode();
    const file = outside('Fenced.scrformat');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
    const before = snapshot();
    const { stdout: text, stderr } = await streams(run.command!, [
      'project',
      'compile',
      dir,
      '--format',
      file,
    ]);
    expect(text).toContain('```\nlet x;\nlet y;\n```');
    expect(stderr).toBe(
      `The compile format "Fixture Format" fences its "Code Block" style, so this compile turns the format's code blocks setting off. That setting puts a tab before each line, which turns a fence into code. The file ${file} stays as it is.\n`,
    );
    expect(snapshot()).toEqual(before);
  });

  it('reads an item with that setting off, and says so on stderr', async () => {
    const dir = heldCode();
    const file = outside('Fenced.scrformat');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
    const { stdout: text, stderr } = await streams(run.command!, [
      'item',
      'read',
      dir,
      'id:A',
      '--format',
      file,
    ]);
    expect(text).toContain('```\nlet x;\nlet y;\n```');
    expect(stderr).toContain("so this compile turns the format's code blocks setting off.");
  });

  it("compiles the project's own format, by its name or its path, with that setting off", async () => {
    const dir = heldCode();
    const own = (await listFormats(await openProject(dir)))[0]!.file;
    const before = snapshot();
    for (const format of ['Fixture Format', own]) {
      const { stdout: text, stderr } = await streams(run.command!, [
        'project',
        'compile',
        dir,
        '--format',
        format,
      ]);
      expect(text).toContain('```\nlet x;\nlet y;\n```');
      expect(stderr).toBe(
        `The compile format "Fixture Format" fences its "Code Block" style, so this compile turns the format's code blocks setting off. That setting puts a tab before each line, which turns a fence into code. The file ${own} stays as it is.\n`,
      );
    }
    expect(snapshot()).toEqual(before);
  });

  it('compiles the format the project last used with that setting off too', async () => {
    const dir = heldCode();
    const { stdout: text, stderr } = await streams(run.command!, ['project', 'compile', dir]);
    expect(text).toContain('```\nlet x;\nlet y;\n```');
    expect(stderr).toContain("so this compile turns the format's code blocks setting off.");
  });

  it("gives each item's compiled text, as an export shows it, with that setting off", async () => {
    const dir = heldCode();
    const file = outside('Fenced.scrformat');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
    const warnings: string[] = [];
    const project = await openProject(dir);
    await takeInFormat(project, file);
    const compiles = await itemCompiles(project, file, {
      onWarning: ({ message }) => warnings.push(message),
    });
    expect('pieces' in compiles && compiles.pieces.get('A')!.join('')).toContain(
      '```\nlet x;\nlet y;\n```',
    );
    expect(warnings).toEqual([expect.stringContaining('so this compile turns')]);
  });

  it('says nothing of a format file whose code blocks setting is already off', async () => {
    const dir = heldCode();
    const file = outside('Plain.scrformat');
    await stdout('format', 'set', dir, '--code-block', '');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', file);
    const { stderr } = await streams(run.command!, ['project', 'compile', dir, '--format', file]);
    expect(stderr).toBe('');
  });
});

describe("format import and the project's language styles", () => {
  it('gives the imported format a style for each language the project has', async () => {
    const { dir, file } = await exportedFixture((format) => {
      const code = format.styles!.find(({ name }) => name === 'Code Block')!;
      code.prefix = '```\n';
      code.suffix = '\n```';
    });
    const markdown = outside('Code.md');
    put(markdown, new TextEncoder().encode('```ts\nlet x;\n```\n'));
    await stdout('item', 'ingest', dir, 'path:Draft', markdown);
    await stdout('format', 'set', dir, '--code-block', '');
    const plain = outside('Plain.scrformat');
    await stdout('format', 'export', dir, 'Fixture Format', '-o', plain);
    await stdout('format', 'style', dir, 'Code Block ts', '--remove', '--yes');
    await stdout('format', 'import', dir, file, '--name', 'In');
    const imported = (await listFormats(await openProject(dir))).find(({ name }) => name === 'In')!;
    const ts = imported.model.styles!.find(({ name }) => name === 'Code Block ts');
    expect(ts?.prefix).toBe('```ts\n');
  });
});
