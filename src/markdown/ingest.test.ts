import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { textBytes } from '../project/files.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { ingestMarkdown } from './ingest.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from '../compile/compile.ts';
import { findItem, flatten, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { styleRoles } from './style-mapping.ts';

/** A folder of Markdown files beside the project, in its files in memory. Gives the folder. */
async function folder({ files }: FixtureFiles, held: Record<string, string>) {
  const root = path.join(MEMORY_FOLDER, 'markdown');
  for (const [file, text] of Object.entries(held)) {
    await files.writeAll([[path.join(root, file), textBytes(text)]]);
  }
  return root;
}

/** The project as its files hold it now. */
const reopened = ({ dir, files }: FixtureFiles) => openInMemory(dir, files);

function opened() {
  const project = fixtureFiles({
    items: [{ id: 'A', title: 'one', text: 'old words', custom: { place: 'one.md' } }],
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });
  return project;
}

async function ingest(project: FixtureFiles, source: string, field?: string) {
  const model = await readForEditing(await reopened(project));
  const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
  const result = await ingestMarkdown(model, draft, source, styleRoles(model.project), field);
  expect(result.problems).toEqual([]);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, result.edits),
  });
  for (const { from, to } of result.renames) {
    await model.project.files.promises.rename(from, to);
  }
  return result;
}

/** The text a compile of the project gives. */
const compiled = async (project: FixtureFiles) =>
  await compileModel(await readModel(await reopened(project)), { onLeftAsWritten: () => {} });

describe('ingestMarkdown', () => {
  it('names the comment that starts an item in an export, and takes nothing of its file', async () => {
    const project = opened();
    const root = await folder(project, { 'two.md': 'first\n\n<!-- item A -->\n\nlast\n' });
    const model = await readForEditing(await reopened(project));
    const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
    const result = await ingestMarkdown(model, draft, root, styleRoles(model.project));
    expect(result).toMatchObject({
      edits: [],
      problems: ['two.md: "<!-- item A -->" has no place.'],
    });
  });

  it('makes a new item of a file and a folder with no ID, and names each by its new ID', async () => {
    const project = opened();
    const root = await folder(project, {
      'one.md': 'new words\n',
      'sub/two.md': 'second\n',
      'skip.txt': 'no',
    });
    const { added, renames } = await ingest(project, root);
    expect(added).toEqual(['one', 'sub', 'two']);
    const items = flatten((await reopened(project)).binder);
    const [one, sub, two] = ['one', 'sub', 'two'].map((title) =>
      items.findLast((item) => item.title === title),
    );
    expect(one!.id).not.toBe('A');
    expect(renames).toEqual([
      { from: path.join(root, 'sub', 'two.md'), to: path.join(root, 'sub', `two [${two!.id}].md`) },
      { from: path.join(root, 'one.md'), to: path.join(root, `one [${one!.id}].md`) },
      { from: path.join(root, 'sub'), to: path.join(root, `sub [${sub!.id}]`) },
    ]);
    expect((await project.files.promises.readdir(root)).toSorted()).toEqual([
      `one [${one!.id}].md`,
      'skip.txt',
      `sub [${sub!.id}]`,
    ]);
    expect(await project.files.promises.readdir(path.join(root, `sub [${sub!.id}]`))).toEqual([
      `two [${two!.id}].md`,
    ]);
    expect(await compiled(project)).toContain('old words');
    expect(await compiled(project)).toContain('second');
  });

  it('takes a table of one row under its alignment row', async () => {
    const project = opened();
    const text = '| :----- | -----: |\n| one | two |';
    await ingest(project, await folder(project, { 'two.md': `Before.\n\n${text}\n\nAfter.\n` }));
    expect(await compiled(project)).toContain(`Before.\n\n${text}\n\nAfter.`);
  });

  it.each([
    ['a heading row alone', '| a |\n| --- |'],
    ['two rows under its alignment row', '| --- |\n| a |\n| b |'],
  ])('names a table of %s, which the compile writes otherwise', async (_, text) => {
    const project = opened();
    const root = await folder(project, { 'two.md': `Before.\n\n${text}\n` });
    const model = await readForEditing(await reopened(project));
    const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
    const { edits, problems } = await ingestMarkdown(model, draft, root, styleRoles(model.project));
    expect(edits).toEqual([]);
    expect(problems).toEqual([
      expect.stringContaining('two.md: The compile writes a table of one row'),
    ]);
  });

  it('changes nothing the second time, as each file carries its ID', async () => {
    const project = opened();
    const root = await folder(project, { 'one.md': 'new words\n', 'sub/two.md': 'second\n' });
    await ingest(project, root);
    const again = await ingest(project, root);
    expect(again).toMatchObject({ edits: [], added: [], renames: [] });
  });

  it('ties a file and a folder to their items by ID wherever they are, and retitles them', async () => {
    const project = fixtureFiles({
      items: [
        { id: 'A', title: 'one', text: 'old words' },
        { id: 'F', title: 'Part', type: 'Folder', children: [{ id: 'B', text: 'kept' }] },
      ],
    });
    const root = await folder(project, {
      'Renamed [A].md': 'new words\n',
      'Section [F]/one.md': 'other\n',
      'Section [F]/Named [B].md': 'kept\n',
    });
    const { added } = await ingest(project, root);
    expect(added).toEqual(['one']);
    const items = flatten((await reopened(project)).binder);
    expect(items.map(({ id, title }) => [id, title])).toContainEqual(['A', 'Renamed']);
    expect(items.map(({ id, title }) => [id, title])).toContainEqual(['B', 'Named']);
    expect(items.find(({ id }) => id === 'F')).toMatchObject({ title: 'Section' });
    expect(items.find(({ id }) => id === 'F')!.children.map(({ title }) => title)).toContain('one');
    expect(await compiled(project)).toContain('new words');
    expect(await compiled(project)).not.toContain('old words');
  });

  it('saves and renames nothing when a name gives an ID no item has, or two give the same', async () => {
    const project = opened();
    const root = await folder(project, {
      'one [Z].md': 'x\n',
      'sub [Y]/four.md': 'w\n',
      'two [A].md': 'y\n',
      'three [A].md': 'z\n',
    });
    const model = await readForEditing(await reopened(project));
    const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
    const result = await ingestMarkdown(model, draft, root, styleRoles(model.project));
    expect(result).toMatchObject({ edits: [], renames: [] });
    const lone = await ingestMarkdown(
      model,
      draft,
      path.join(root, 'one [Z].md'),
      styleRoles(model.project),
    );
    expect(lone).toMatchObject({ edits: [], renames: [], problems: [result.problems[0]] });
    expect(result.problems).toEqual([
      `${path.join(root, 'one [Z].md')} names the item Z, which the project does not have. Take " [Z]" off its name, and it becomes a new item.`,
      `${path.join(root, 'sub [Y]')} names the item Y, which the project does not have. Take " [Y]" off its name, and it becomes a new item.`,
      `${path.join(root, 'three [A].md')} and ${path.join(root, 'two [A].md')} both name the item A. Take the ID off the name of the one that is not that item's, and it becomes a new item.`,
    ]);
  });

  it('finds an item by a field wherever it is, records it on a new one, and renames nothing', async () => {
    const project = opened();
    const root = await folder(project, { 'one.md': 'by field\n', 'sub/three.md': 'third\n' });
    expect(await ingest(project, root, 'place')).toMatchObject({
      added: ['sub', 'three'],
      renames: [],
    });
    const items = flatten((await reopened(project)).binder);
    const sub = items.find(({ title }) => title === 'sub')!;
    expect(sub.metadata?.custom.place).toBe('sub');
    expect(sub.children[0]?.metadata?.custom.place).toBe(path.join('sub', 'three.md'));
    expect(await compiled(project)).toContain('by field');
    expect(await ingest(project, root, 'place')).toMatchObject({ edits: [], added: [] });
    expect((await project.files.promises.readdir(root)).toSorted()).toEqual(['one.md', 'sub']);
  });

  it('saves nothing when an item would not say what its file does', async () => {
    const project = opened();
    const root = await folder(project, {
      'one [A].md': 'see <$Scr_H::1>this\n',
      'two.md': 'second\n',
    });
    const model = await readForEditing(await reopened(project));
    const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
    const result = await ingestMarkdown(model, draft, root, styleRoles(model.project));
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([
      'one [A].md: A write of it would not give what the file says: paragraph 1 would read "see this", not what the file says.',
    ]);
  });

  it('saves nothing when a file tags a code fence with a language its format cannot take', async () => {
    const project = opened();
    const root = await folder(project, {
      'one [A].md': '```ts\nlet x;\n```\n',
      'two.md': 'second\n',
    });
    const model = await readForEditing(await reopened(project));
    const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
    const result = await ingestMarkdown(model, draft, root, styleRoles(model.project));
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([
      'one [A].md: The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ``` in the "Code Block" style\'s prefix, and one before ``` in its suffix.',
    ]);
  });

  it('takes one file, by its ID or as a new item', async () => {
    const project = opened();
    const root = await folder(project, { 'one [A].md': 'single\n', 'new.md': 'fresh\n' });
    await ingest(project, path.join(root, 'one [A].md'));
    expect(await compiled(project)).toContain('single');
    const { renames } = await ingest(project, path.join(root, 'new.md'));
    const made = flatten((await reopened(project)).binder).find(({ title }) => title === 'new')!;
    expect(renames).toEqual([
      { from: path.join(root, 'new.md'), to: path.join(root, `new [${made.id}].md`) },
    ]);
    expect(await compiled(project)).toContain('fresh');
  });

  it('reads a child-holding item as one document', async () => {
    const project = fixtureFiles({
      items: [
        {
          id: 'F',
          title: 'one',
          type: 'Text',
          text: 'parent',
          children: [{ id: 'C', title: 'child', text: 'kept' }],
        },
      ],
    });
    await ingest(project, await folder(project, { 'one [F].md': 'changed\n' }));
    expect(await compiled(project)).toContain('changed');
    expect(await compiled(project)).toContain('kept');
  });
});
