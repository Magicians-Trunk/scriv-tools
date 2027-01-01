import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { orderWith } from '../../test/compile-orders.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, mmd, titled, withTargetFile } from '../../test/compile-project.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import { compileFiles } from '../compile/compile-files.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { uncompile } from '../compile/uncompile.ts';
import { readForEditing } from '../edit/editable.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { findItem, flatten, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestMarkdown } from './ingest.ts';
import { styleRoles } from './style-mapping.ts';

/** The folder of Markdown files beside the project, in its files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'markdown');

/** Titles as headings by the item's level, with nothing of the layout's around them, and no metadata. */
function headings(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** A project with a TargetFile field, whose Draft holds `items`, with the files in its folder. */
async function projectWith(items: ItemSpec[], held: Record<string, string>): Promise<FixtureFiles> {
  const project = fixtureFiles({ items, scrivx: withTargetFile, format: headings });
  for (const [name, text] of Object.entries(held)) {
    await project.files.writeAll([[path.join(ROOT, name), textBytes(text)]]);
  }
  return project;
}

/** The project as its files hold it now, whose Source step ignores the files of `ignore`. */
async function modelOf({ dir, files }: FixtureFiles, ignore: string[]): Promise<ScrivenerModel> {
  const model = await readModel(await openInMemory(dir, files));
  return { ...model, order: await orderWith(model, { rules: {}, ignore }) };
}

/** The folder classified, with the Source step ignoring the files of `ignore`. */
async function classified(project: FixtureFiles, ignore: string[]) {
  const model = await modelOf(project, ignore);
  return await classifyFolder(model, ROOT, styleRoles(model.project));
}

/** The folder taken in under the Draft by the TargetFile field, with its classification, and saved. */
async function ingested(project: FixtureFiles, ignore: string[]) {
  const model = await modelOf(project, ignore);
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
  const roles = styleRoles(editing.project);
  const result = await ingestMarkdown(editing, draft, ROOT, roles, 'targetfile', {
    classification,
    model,
  });
  expect(result.problems).toEqual([]);
  const documents = await withEdits(editing, result.documents ?? new Map(), result.edits);
  await saveProject(editing.project, { documents });
  return result;
}

/** The TargetFile of each item in the project's Draft, in binder order. */
async function targetFiles({ dir, files }: FixtureFiles): Promise<unknown[]> {
  const draft = findItem(
    indexBinder((await readModel(await openInMemory(dir, files))).project.binder),
    'DRAFT',
  );
  return flatten(draft.children).map((item) => item.metadata?.custom.targetfile ?? item.title);
}

/** Items that compile to `a.md` and `b.md`. */
const FILED: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'First.', custom: { targetfile: 'a.md' } },
  { id: 'B', title: 'Beta', text: 'Second.', custom: { targetfile: 'b.md' } },
];

/** What the compile of FILED writes to each file, by its path in the folder. */
async function filedFiles(): Promise<Map<string, string>> {
  const { dir, files } = await projectWith(FILED, {});
  return new Map(
    (await compileFiles(await readModel(await openInMemory(dir, files)), 'targetfile')).files.map(
      ({ name, text }) => [path.join(ROOT, name), text],
    ),
  );
}

describe('the ignore setting of the Source step: the classification', () => {
  it('leaves out each file that a pattern matches, dot folders and files in folders too, and lists it', async () => {
    const project = await projectWith([], {
      'README.md': 'Read me.\n',
      '_sidebar.md': '* one\n',
      '.github/notes.md': 'Notes.\n',
      'drafts/a.md': 'A.\n',
      'guide/index.md': 'Index.\n',
      'guide/one.md': 'One.\n',
      'two.md': 'Two.\n',
    });
    const result = await classified(project, [
      'README.md',
      '_sidebar.md',
      '**/index.md',
      'drafts/**',
      '.github/**',
    ]);
    expect(result.files.map(({ file }) => file)).toEqual(['guide/one.md', 'two.md']);
    expect(result.ignored).toEqual([
      '_sidebar.md',
      '.github/notes.md',
      'drafts/a.md',
      'guide/index.md',
      'README.md',
    ]);
  });

  it('lists no ignored file where no pattern matches one', async () => {
    const result = await classified(await projectWith([], { 'one.md': 'One.\n' }), ['README.md']);
    expect(result.files.map(({ file }) => file)).toEqual(['one.md']);
    expect(result).not.toHaveProperty('ignored');
  });
});

describe('the ignore setting of the Source step: the ingest', () => {
  it('takes no ignored file in, and makes no item for a folder whose files it all ignores', async () => {
    const project = await projectWith([], {
      'README.md': '# Read me\n\nWords.',
      'drafts/a.md': '# A\n\nAy.',
      'guide/index.md': '# Index\n\nList.',
      'guide/two.md': '# Two\n\nToo.',
      'one.md': '# One\n\nWon.',
    });
    await ingested(project, ['README.md', 'drafts/**', '**/index.md']);
    expect(await targetFiles(project)).toEqual(['guide', 'guide/two.md', 'one.md']);
  });

  it('takes no ignored file in where it gets only the ignored files, and applies no classification', async () => {
    const project = await projectWith([], {
      'README.md': '# Read me\n\nWords.',
      'drafts/a.md': '# A\n\nAy.',
      'guide/two.md': '# Two\n\nToo.',
    });
    const model = await modelOf(project, ['README.md', 'drafts/**']);
    const { ignored } = await classifyFolder(model, ROOT, styleRoles(model.project));
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
    const result = await ingestMarkdown(
      editing,
      draft,
      ROOT,
      styleRoles(editing.project),
      'targetfile',
      {
        ignored,
        model,
      },
    );
    expect(result.problems).toEqual([]);
    expect(result).not.toHaveProperty('uncompiled');
    await saveProject(editing.project, {
      documents: await withEdits(editing, new Map(), result.edits),
    });
    expect(await targetFiles(project)).toEqual(['guide', 'guide/two.md']);
  });

  it('takes every file in where the ignored files are none', async () => {
    const project = await projectWith([], { 'one.md': '# One\n\nWon.' });
    const model = await modelOf(project, []);
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
    const result = await ingestMarkdown(
      editing,
      draft,
      ROOT,
      styleRoles(editing.project),
      'targetfile',
      {
        model,
      },
    );
    await saveProject(editing.project, {
      documents: await withEdits(editing, new Map(), result.edits),
    });
    expect(await targetFiles(project)).toEqual(['one.md']);
  });

  it('takes a file that the project compiles in to its item, given only the ignored files, where a pattern matches it', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: 'First.', custom: { targetfile: 'README.md' } },
    ];
    const project = await projectWith(items, { 'README.md': 'First, now.', 'drafts/a.md': 'Ay.' });
    const model = await modelOf(project, ['README.md', 'drafts/**']);
    const { ignored } = await classifyFolder(model, ROOT, styleRoles(model.project));
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
    const result = await ingestMarkdown(
      editing,
      draft,
      ROOT,
      styleRoles(editing.project),
      'targetfile',
      {
        ignored,
        model,
      },
    );
    expect(result.problems).toEqual([]);
    expect([...new Set(result.edits.map(({ item }) => item))]).toEqual(['A']);
    expect(result.added).toEqual([]);
  });

  it('takes a change to a file that the project compiles back, where a pattern matches the file', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: 'First.', custom: { targetfile: 'README.md' } },
    ];
    const project = await projectWith(items, { 'README.md': '# Alpha\n\nFirst, now.' });
    const result = await ingested(project, ['README.md']);
    expect(result.uncompiled!.items.map(({ item }) => item)).toEqual(['A']);
    expect(await targetFiles(project)).toEqual(['README.md']);
  });

  it('takes a change back to the one file of a folder, where the project compiles it and a pattern matches it', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: 'First.', custom: { targetfile: 'guide/index.md' } },
    ];
    const project = await projectWith(items, { 'guide/index.md': '# Alpha\n\nFirst, now.' });
    const result = await ingested(project, ['**/index.md']);
    expect(result.uncompiled!.items.map(({ item }) => item)).toEqual(['A']);
  });
});

describe('the ignore setting of the Source step: the uncompile', () => {
  it('lists no ignored file as new, and still brings back a change to a compiled file that a pattern matches', async () => {
    const project = await projectWith(FILED, {});
    const files = await filedFiles();
    files.set(
      path.join(ROOT, 'b.md'),
      files.get(path.join(ROOT, 'b.md'))!.replace('Second.', 'Second, now.'),
    );
    files.set(path.join(ROOT, 'README.md'), '# Read me\n\nWords.');
    files.set(path.join(ROOT, 'guide/new.md'), '# New\n\nFresh.');
    for (const [file, text] of files) {
      await project.files.writeAll([[file, textBytes(text)]]);
    }
    const model = await modelOf(project, ['README.md', 'b.md']);
    const set = await uncompile({
      committed: model,
      project: model,
      output: ROOT,
      read: async (file) => files.get(file),
    });
    expect(set.newFiles.map(({ file }) => file)).toEqual([path.join(ROOT, 'guide/new.md')]);
    expect(set.items.map(({ item }) => item)).toEqual(['B']);
  });

  it('moves the items of a file that went to the Trash where only an ignored file may be it', async () => {
    const project = await projectWith(FILED, {});
    const files = await filedFiles();
    const far = path.join(ROOT, 'guide/far.md');
    files.set(far, `${files.get(path.join(ROOT, 'b.md'))!}\nMore of its own text.\n`);
    files.delete(path.join(ROOT, 'b.md'));
    for (const [file, text] of files) {
      await project.files.writeAll([[file, textBytes(text)]]);
    }
    const model = await modelOf(project, ['guide/**']);
    const set = await uncompile({
      committed: model,
      project: model,
      output: ROOT,
      read: async (file) => files.get(file),
    });
    expect(set.newFiles).toEqual([]);
    expect(set.gone).toEqual([{ file: path.join(ROOT, 'b.md'), items: ['B'], moves: [] }]);
  });
});
