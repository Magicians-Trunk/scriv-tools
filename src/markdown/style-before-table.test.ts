/** A paragraph style right before a table, which ends before the table and not in its first cell. */
import { describe, expect, it } from 'vite-plus/test';
import { applyChangeSet } from '../compile/apply-change-set.ts';
import { compileModel } from '../compile/compile.ts';
import { uncompile } from '../compile/uncompile.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { readModel } from '../project/model.ts';
import { createProject } from '../project/new-project.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { MACHINE } from '../../test/written-on.ts';

const CODE = '```\nlet one\n```';
const TABLE = '| a | b |\n|---|---|\n| c | d |';

/** A new project whose first item is these pieces of Markdown, each imported over the last. */
async function imported(...markdowns: string[]) {
  const files = memoryFiles();
  const project = await createProject('/work', 'Docs', MACHINE, files, {
    now: new Date(2026, 11, 17),
  });
  const [item] = project.binder[0]!.children;
  for (const markdown of markdowns) {
    const model = await readForEditing(await openInMemory(project.dir, files));
    const { edits } = await (await typedForms(model, [item!])).itemEdits(item!.id, markdown);
    await saveProject(model.project, {
      documents: await applyEdits(model.project, model.documents.promises, edits),
    });
  }
  const read = async () => readModel(await openInMemory(project.dir, files), 'GitHub');
  return { read, item: item!.id };
}

describe('a paragraph style right before a table', () => {
  it.each([
    ['a table comes in after it', [`${CODE}\n\n${TABLE}\n`]],
    ['it comes in before a table', [`One\n\n${TABLE}\n`, `One\n\n${CODE}\n\n${TABLE}\n`]],
  ])('ends before the table, where %s', async (_name, markdowns) => {
    const { read, item } = await imported(...markdowns);
    const model = await read();
    const cells = readParagraphs(model.project, await model.documents.promises.text(item));
    expect(cells.at(-1)!.style).toBeUndefined();
    expect(await compileModel(model)).toContain(`${CODE}\n\n| a | b |`);
  });

  it("brings a change to the code back, and the table's cells keep no style", async () => {
    const { read, item } = await imported(`${CODE}\n\n${TABLE}\n`);
    const committed = await read();
    const file = (await compileModel(committed)).replace('let one', 'let two');
    const set = await uncompile({
      committed,
      project: await read(),
      output: 'out.md',
      read: async () => file,
    });
    const project = await read();
    await saveProject(project.project, {
      documents: applyChangeSet(project, set, committed.project),
    });
    const again = await read();
    expect(await compileModel(again)).toBe(file);
    const paragraphs = readParagraphs(again.project, await again.documents.promises.text(item));
    expect(paragraphs.map(({ style }) => style)).toEqual([
      'Code Block',
      ...Array(4).fill(undefined),
    ]);
  });
});
