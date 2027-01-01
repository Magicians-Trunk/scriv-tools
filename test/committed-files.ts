/**
 * A project in a git repository with its compiled files beside it, for the tests that run a command
 * on both. A test file that uses it puts the disk in memory first.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { EXIT } from '@magicians/command-line/exit-codes';
import { expect } from 'vite-plus/test';
import type { StructureItem } from '../src/binder/structure.ts';
import type { ItemParagraphs } from '../src/markdown/item-forms.ts';
import type { ItemSpec } from './binder-items.ts';
import { streams } from './cli-streams.ts';
import { layouts, withTargetFile } from './compile-project.ts';
import { initRepo, scratchFolder } from './disk-repos.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { bare } from './round-trip.ts';

/** Two items, each with a paragraph of text. */
export const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'First words' },
  { id: 'B', title: 'Beta', text: 'Bee words' },
];

/** Runs scriv-tools with `rawArgs`. */
export async function scrivTools(...rawArgs: string[]) {
  const { tool } = await import('../src/cli/main.ts');
  return await streams(tool, rawArgs);
}

/** The items of ITEMS, each compiled by its TargetFile to a file of its own. */
export const FILED: ItemSpec[] = [
  { ...ITEMS[0]!, custom: { targetfile: 'a.md' } },
  { ...ITEMS[1]!, custom: { targetfile: 'b.md' } },
];

/**
 * A git repository that holds a project of `items` at its last commit, and its compile beside it:
 * the project's folder and the compiled file, `out.md`. With `filed`, the project has a TargetFile
 * field, and the compile writes the files that it names in the folder `docs`. `fixture` gives the
 * fixture's other options.
 */
export async function committed(
  items: ItemSpec[] = ITEMS,
  { filed = false, fixture = {} }: { filed?: boolean; fixture?: Partial<FixtureOptions> } = {},
) {
  const folder = scratchFolder('scriv-uncompile');
  await initRepo(folder);
  const dir = path.join(folder, 'Notes.scriv');
  const { files } = fixtureFiles(
    { items, ...(filed ? { scrivx: withTargetFile } : {}), ...fixture },
    dir,
  );
  const text = new TextDecoder();
  const record = Object.fromEntries(
    [...files.all()].map(([file, bytes]) => [path.relative(folder, file), text.decode(bytes)]),
  );
  await commitFiles(folder, record, 'The project');
  const output = path.join(folder, filed ? 'docs' : 'out.md');
  await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
  return { dir, output };
}

/** The project's compile now. */
export const compiledNow = async (dir: string) =>
  (await scrivTools('project', 'compile', dir, '--quiet-placeholders')).stdout;

/** The Draft folder's items, by title, as `binder show` prints them. */
export async function draftTitles(dir: string) {
  const shown: StructureItem[] = JSON.parse((await scrivTools('binder', 'show', dir)).stdout);
  return shown.find(({ type }) => type === 'DraftFolder')!.children.map(({ title }) => title);
}

/** The titles of the items in the Trash, as `binder show` prints them. */
export async function trashTitles(dir: string) {
  const shown: StructureItem[] = JSON.parse((await scrivTools('binder', 'show', dir)).stdout);
  return shown.find(({ type }) => type === 'TrashFolder')!.children.map(({ title }) => title);
}

/** Changes the compiled file: `piece` becomes `put`, once. */
export function edit(output: string, piece: string, put: string): void {
  const text = fs.readFileSync(output, 'utf8');
  expect(text).toContain(piece);
  fs.writeFileSync(output, text.replace(piece, put));
}

/** Each paragraph of an item, by its style and its plain text, as `item export` writes them. */
export async function paragraphsOf(dir: string, id: string) {
  const name = path.join(scratchFolder('scriv-uncompile-export'), 'item');
  expect((await scrivTools('item', 'export', dir, `id:${id}`, '-o', name)).exit).toBe(EXIT.done);
  const [item]: ItemParagraphs[] = JSON.parse(fs.readFileSync(`${name}.json`, 'utf8'));
  return item!.paragraphs.map(({ style, text }) => ({
    style,
    text: text.map((piece) => piece.text).join(''),
  }));
}

/** The JSON that a command prints. */
export async function parsed(running: ReturnType<typeof scrivTools>) {
  const json: Record<string, unknown> = JSON.parse((await running).stdout);
  return json;
}

/** Titled sections in capitals, with one hash at every level. */
export const lossy: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1, titleCase: 'Uppercase' };
};
