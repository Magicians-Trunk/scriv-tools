import { describe, expect, it } from 'vite-plus/test';
import { addBinderItem } from '../binder/binder-edit.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { createProject } from '../project/new-project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import type { ItemParagraphs } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import type { ImportOptions } from './import-refusals.ts';
import { styleRoles } from './style-mapping.ts';
import { MACHINE } from '../../test/written-on.ts';

/** A new project whose first document says "first" and holds a child that says "one". */
async function made() {
  const project = await createProject('/work', 'Docs', MACHINE, memoryFiles(), {
    now: new Date(2026, 10, 6, 12),
  });
  const parent = project.binder[0]!.children[0]!;
  const child = addBinderItem(project, parent, { type: 'Text', title: 'Child' });
  await saveProject(project);
  const structured: ItemParagraphs[] = JSON.parse(await exported(project, parent, 'structured'));
  const said = new Map([
    [parent.id, 'first'],
    [child.id, 'one'],
  ]);
  for (const item of structured) {
    item.paragraphs = [{ text: [{ text: said.get(item.item)! }] }];
  }
  expect(await imported(project, parent, 'words.json', JSON.stringify(structured))).toEqual([]);
  return { project, parent, child };
}

/** An item, with the items under it, as export writes it to a file of this form. */
async function exported(project: Project, item: BinderItem, form: 'markdown' | 'structured') {
  const written = await exportItems(await readForEditing(project), [item], {
    roles: styleRoles(project),
  });
  return form === 'markdown' ? written.markdown : JSON.stringify(written.structured);
}

/** Imports a file over an item, saves what it takes, and gives the items it refused. */
async function imported(
  project: Project,
  item: BinderItem,
  file: string,
  content: string,
  options?: ImportOptions,
) {
  const model = await readForEditing(project);
  const form = { roles: styleRoles(project) };
  const taken = await importItems(model, [item], { file, content }, form, options);
  expect(taken.problems).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  return taken.refused;
}

/** An item's words, paragraph by paragraph. */
const words = async (project: Project, item: BinderItem) =>
  readParagraphs(
    project,
    await (await readForEditing(project)).documents.promises.text(item.id),
  ).map(({ text }) => plainText(text));

const CHANGED = expect.stringContaining(
  'It changed after the export, so the file would undo that change. Export it again and make the edit there.',
);

describe('an import of a file exported before the item changed', () => {
  it("refuses that item, keeping its change, and takes the file's other items", async () => {
    const { project, parent, child } = await made();
    const early = await exported(project, parent, 'markdown');
    const childOnly = (await exported(project, child, 'markdown')).replace('one', 'changed');
    expect(await imported(project, child, 'child.md', childOnly)).toEqual([]);
    expect(await words(project, child)).toEqual(['changed']);
    const refused = await imported(project, parent, 'early.md', early.replace('first', 'second'));
    expect(refused).toEqual([{ item: child.id, reason: CHANGED }]);
    expect(await words(project, parent)).toEqual(['second']);
    expect(await words(project, child)).toEqual(['changed']);
  });

  it('refuses it in the structured form too, and an item whose seal is gone', async () => {
    const { project, parent, child } = await made();
    const early: ItemParagraphs[] = JSON.parse(await exported(project, parent, 'structured'));
    const childOnly = (await exported(project, child, 'structured')).replace('"one"', '"changed"');
    expect(await imported(project, child, 'child.json', childOnly)).toEqual([]);
    const [first, second] = early;
    const { seal: _seal, ...unsealed } = first!;
    const refused = await imported(
      project,
      parent,
      'early.json',
      JSON.stringify([unsealed, second]),
    );
    expect(refused).toEqual([
      { item: parent.id, reason: expect.stringContaining('It has no seal') },
      { item: child.id, reason: CHANGED },
    ]);
    expect(await words(project, child)).toEqual(['changed']);
  });
});

describe('an import with force', () => {
  const force = { force: true };

  it('takes an item that changed after the export, writing over that change', async () => {
    const { project, parent, child } = await made();
    const early = await exported(project, parent, 'markdown');
    const childOnly = (await exported(project, child, 'markdown')).replace('one', 'changed');
    expect(await imported(project, child, 'child.md', childOnly)).toEqual([]);
    const edited = early.replace('first', 'second').replace('one', 'uno');
    expect(await imported(project, parent, 'early.md', edited, force)).toEqual([]);
    expect(await words(project, parent)).toEqual(['second']);
    expect(await words(project, child)).toEqual(['uno']);
  });

  it('takes an item with no seal, in the structured form too', async () => {
    const { project, parent, child } = await made();
    const early: ItemParagraphs[] = JSON.parse(await exported(project, parent, 'structured'));
    const childOnly = (await exported(project, child, 'structured')).replace('"one"', '"changed"');
    expect(await imported(project, child, 'child.json', childOnly)).toEqual([]);
    const [first, second] = early;
    const { seal: _seal, ...unsealed } = first!;
    unsealed.paragraphs = [{ text: [{ text: 'second' }] }];
    second!.paragraphs = [{ text: [{ text: 'uno' }] }];
    const file = JSON.stringify([unsealed, second]);
    expect(await imported(project, parent, 'early.json', file, force)).toEqual([]);
    expect(await words(project, parent)).toEqual(['second']);
    expect(await words(project, child)).toEqual(['uno']);
  });

  it('still refuses an item whose compiled text was changed', async () => {
    const { project, parent, child } = await made();
    const early = await exported(project, child, 'markdown');
    const [own = '', compiled = ''] = early.split('<!-- compiled');
    const edited = `${own.replace('one', 'uno')}<!-- compiled${compiled.replace('one', 'eins')}`;
    expect(await imported(project, child, 'child.md', edited, force)).toEqual([
      {
        item: child.id,
        reason: expect.stringContaining('Its compiled text is not as export wrote it'),
      },
    ]);
    expect(await words(project, parent)).toEqual(['first']);
    expect(await words(project, child)).toEqual(['one']);
  });
});
