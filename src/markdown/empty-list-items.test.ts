/** A list with an item that has no words, through the intake of files and through the uncompile. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { layouts, mmd, titled } from '../../test/compile-project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { plainText } from '../compare/text-compare.ts';
import { applyChangeSet } from '../compile/apply-change-set.ts';
import { compileModel } from '../compile/compile.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { uncompile } from '../compile/uncompile.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { findItem, flatten, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { ingestMarkdown } from './ingest.ts';
import { styleRoles } from './style-mapping.ts';

const bullet = (level: number) => ({ ordered: false, level });
const number = { ordered: true, level: 0 };

/** Lists as the compile writes them, and the list and words of each of their items. */
const LISTS = [
  {
    list: '* a\n*\n* b',
    items: [
      [bullet(0), 'a'],
      [bullet(0), ''],
      [bullet(0), 'b'],
    ],
  },
  {
    list: '1. a\n2.',
    items: [
      [number, 'a'],
      [number, ''],
    ],
  },
  {
    list: '* a\n    * b\n    *',
    items: [
      [bullet(0), 'a'],
      [bullet(1), 'b'],
      [bullet(1), ''],
    ],
  },
  { list: '*', items: [[bullet(0), '']] },
];

/** Sections of their title and text alone. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

const opened = () =>
  fixtureFiles({ format: bare, items: [{ id: 'B', title: 'Beta', text: 'Bee text' }] });

const reopened = async ({ dir, files }: FixtureFiles) =>
  await readModel(await openInMemory(dir, files));

/** The list and words of each list item in the document with this title, as the files hold it. */
async function itemsOf(project: FixtureFiles, title: string) {
  const model = await reopened(project);
  const { id } = flatten(model.project.binder).find((item) => item.title === title)!;
  return readParagraphs(model.project, await model.documents.promises.text(id)).flatMap(
    ({ list, text }) => (list ? [[list, plainText(text)]] : []),
  );
}

/** Markdown with no spaces at the ends of its lines: the compile writes one after an empty item's mark. */
const withoutLineEnds = (markdown: string) => markdown.replaceAll(/ +$/gm, '');

/** Takes in a folder of Markdown files, and saves the project. */
async function ingest({ dir, files }: FixtureFiles, root: string) {
  const model = await readForEditing(await openInMemory(dir, files));
  const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
  const result = await ingestMarkdown(model, draft, root, styleRoles(model.project));
  expect(result.problems).toEqual([]);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, result.edits),
  });
  for (const { from, to } of result.renames) {
    await files.promises.rename(from, to);
  }
  return result;
}

describe('a list with an empty item', () => {
  it.each(LISTS)(
    'comes in from a file, compiles the same, and comes in once: $list',
    async ({ list, items }) => {
      const project = opened();
      const root = path.join(MEMORY_FOLDER, 'markdown');
      await project.files.writeAll([[path.join(root, 'two.md'), textBytes(`${list}\n`)]]);
      await ingest(project, root);
      expect(await itemsOf(project, 'two')).toEqual(items);
      expect(withoutLineEnds(await compileModel(await reopened(project)))).toContain(`\n\n${list}`);
      expect(await ingest(project, root)).toMatchObject({ edits: [], added: [], renames: [] });
    },
  );

  it.each(LISTS)(
    'comes back from a compiled file, and comes back once: $list',
    async ({ list, items }) => {
      const project = opened();
      const committed = await reopened(project);
      const compiled = await compileModel(committed);
      const edited = compiled.replace('Bee text', `Bee text\n\n${list}`);
      const input = { output: 'out.md', read: async () => edited };
      const now = await reopened(project);
      const set = await uncompile({ ...input, committed, project: now });
      await saveProject(now.project, { documents: applyChangeSet(now, set, committed.project) });
      expect(await itemsOf(project, 'Beta')).toEqual(items);
      const after = await reopened(project);
      expect(withoutLineEnds(await compileModel(after))).toContain(`\n\n${list}`);
      const again = await uncompile({ ...input, committed, project: after });
      const documents = applyChangeSet(after, again, committed.project);
      const { written } = await saveProject(after.project, { documents });
      expect(written).toEqual([]);
    },
  );
});
