/**
 * A project in a git repository with its compiled files beside it, on a file system in memory of its
 * own, for the tests of the library's calls that take a file system. None of it is on node's disk.
 */
import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { add, commit as commitTo, init, remove } from 'isomorphic-git';
import { expect } from 'vite-plus/test';
import { compiledTexts } from '../src/compile/recompile.ts';
import { SCRIVENER_ORDER_READER } from '../src/compile/order-reader.ts';
import { readModel } from '../src/project/model.ts';
import { openProject } from '../src/project/open-project.ts';
import type { UncompileFiles } from '../src/uncompile/uncompile-models.ts';
import type { ItemSpec } from './binder-items.ts';
import { ITEMS } from './committed-files.ts';
import { withTargetFile } from './compile-project.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';

/** How the project is made. */
interface MadeOptions extends Partial<FixtureOptions> {
  /** The compile writes the file that each item's TargetFile names, in the folder `docs`. */
  filed?: boolean;
  /** What is under git: the project, a repository with no commit of it, or nothing. */
  git?: 'committed' | 'no-commit' | 'none';
}

/** Who commits. */
const AUTHOR = { name: 'A Person', email: 'person@example.com' };

/** The project, compiled to its files. */
export async function inMemory(
  items: ItemSpec[] = ITEMS,
  { filed = false, git = 'committed', ...fixture }: MadeOptions = {},
) {
  const { promises: fileSystem, sync } = memoryFileSystem();
  const folder = path.resolve('/work');
  const repo = { fs: { promises: fileSystem }, dir: folder };
  const write = (file: string, held: string) => {
    sync.mkdirSync(path.dirname(file), { recursive: true });
    sync.writeFileSync(file, held);
  };
  /** Writes files, by their paths in the repository, and commits them. */
  const commit = async (changed: Record<string, string>) => {
    for (const [file, held] of Object.entries(changed)) {
      write(path.join(folder, file), held);
      await add({ ...repo, filepath: file });
    }
    await commitTo({ ...repo, message: 'The project', author: AUTHOR });
  };
  if (git !== 'none') {
    await init(repo);
  }
  const dir = path.join(folder, 'Notes.scriv');
  const { files } = fixtureFiles(
    { items, ...(filed ? { scrivx: withTargetFile } : {}), ...fixture },
    dir,
  );
  const utf8 = new TextDecoder();
  const record = Object.fromEntries(
    [...files.all()].map(([file, bytes]) => [path.relative(folder, file), utf8.decode(bytes)]),
  );
  if (git === 'committed') {
    await commit({ 'README.txt': 'Read', ...record });
  } else {
    for (const [file, held] of Object.entries({ 'README.txt': 'Read', ...record })) {
      write(path.join(folder, file), held);
    }
  }
  const output = path.join(folder, filed ? 'docs' : 'out.md');
  const model = async () => await readModel(await openProject(dir, fileSystem));
  const compiled = async () => await compiledTexts(await model(), output);
  const compile = async () => {
    for (const { file, text: held } of await compiled()) {
      write(file, held);
    }
  };
  await compile();
  if (git === 'committed') {
    const texts = (await compiled()).map(({ file, text: held }) => [
      path.relative(folder, file),
      held,
    ]);
    await commit(Object.fromEntries(texts));
  }
  const given: UncompileFiles = {
    project: dir,
    output,
    fileSystem,
    order: SCRIVENER_ORDER_READER,
  };
  return {
    write,
    /** The text of a file. */
    text: (file: string) => sync.readFileSync(file, 'utf8'),
    remove: (file: string) => sync.unlinkSync(file),
    folder,
    dir,
    output,
    given,
    model,
    compiled,
    compile,
    commit,
    /** Moves a file, by its path in the repository, as `git mv` does. */
    move: async (from: string, to: string) => {
      sync.renameSync(path.join(folder, from), path.join(folder, to));
      await remove({ ...repo, filepath: from });
      await add({ ...repo, filepath: to });
    },
    /** The compile's text of each file, by its path from the output's folder. */
    texts: async () =>
      Object.fromEntries(
        (await compiled()).map(({ file, text: held }) => [path.relative(folder, file), held]),
      ),
    /** Changes a compiled file: `piece` becomes `put`, once. */
    edit: (piece: string, put: string, file = output) => {
      const held = sync.readFileSync(file, 'utf8');
      expect(held).toContain(piece);
      write(file, held.replace(piece, put));
    },
  };
}
