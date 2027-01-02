import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, beforeEach } from 'vite-plus/test';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from './cli-streams.ts';
import { DISK_FOLDER } from './memory-node-fs.ts';
import { heldFolder } from './held-fixture.ts';
import type { HeldFolder } from './held-fixture.ts';
import type { StructureItem } from '../src/binder/structure.ts';
import type { FormatDesign } from '../src/compile/format-design.ts';
import type { StyleClash } from '../src/compile/style-clashes.ts';
import { NEW_PROJECT_FORMAT } from '../src/project/new-project.ts';

let command: () => Tool;

/** What the CLI wrote for these arguments, and its exit code. */
const ran = (...rawArgs: string[]) => streams(command(), rawArgs);

/** The CLI's standard output for these arguments. */
export const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

/** The compile format the tests use. */
export const FORMAT = NEW_PROJECT_FORMAT;

/** The page each test's project holds: a heading, a paragraph and code. */
const PAGE = '# Page\n\nBody\n\n```\ncode\n```\n';

/** The project made before the current test. */
export let dir: string;

/**
 * Makes a project once for the test file, its Draft holding only a folder with a page: a heading,
 * a paragraph and code. Each test gets a copy of its own, with the source folder beside it, as
 * making it runs four commands.
 *
 * @param cli - The CLI's main command, as the test file's mock of `citty` caught it.
 */
export function newProjectEachTest(cli: () => Tool) {
  command = cli;
  let made: HeldFolder;
  let name: string;
  beforeAll(async () => {
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'formats-'));
    const project = (await stdout('project', 'new', 'Docs', '--folder', folder)).trim();
    // The tests go by one format, the one a new project compiles with.
    for (const other of ['Default', 'MultiMarkdown']) {
      await stdout('format', 'delete', project, other, '--yes');
    }
    // A project in use keeps the empty line that its format has between sections.
    await stdout('item', 'add', project, 'path:Research', '--title', 'A note');
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', project));
    await stdout('item', 'trash', project, `id:${draft!.children[0]!.id}`);
    const source = path.join(folder, 'source');
    fs.mkdirSync(path.join(source, 'Guide'), { recursive: true });
    fs.writeFileSync(path.join(source, 'Guide', 'Page.md'), PAGE);
    await stdout('item', 'ingest', project, `id:${draft!.id}`, source);
    made = heldFolder(folder);
    name = path.relative(folder, project);
  });
  beforeEach(() => {
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'formats-'));
    made.writeTo(folder);
    dir = path.join(folder, name);
  });
}

interface Shown {
  file: string;
  sectionTypes: Record<string, string>;
  design: FormatDesign;
  clashes: StyleClash[];
}

/** What `format show` prints for the project, read as JSON. */
export const shown = async (...rest: string[]): Promise<Shown> =>
  JSON.parse(await stdout('format', 'show', dir, ...rest));

/** The standard output of `format` with these arguments. */
export const format = (...rest: string[]) => stdout('format', ...rest);

/** What `format` with these arguments wrote, and its exit code. */
export const formatRan = (...rest: string[]) => ran('format', ...rest);

/** The project's compile, as the CLI prints it. */
export const compiled = () => stdout('project', 'compile', dir);

/** The names of the project's compile formats, as `formats` lists them. */
export const formats = async () =>
  (await stdout('format', 'list', dir))
    .trim()
    .split('\n')
    .map((line) => line.split('\t')[0]);
