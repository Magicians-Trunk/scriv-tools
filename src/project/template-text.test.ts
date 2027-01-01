import { describe, expect, it } from 'vite-plus/test';
import { addItem, addTopItem } from '../binder/binder-place.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import { firstDocumentText, readTemplate, writeTemplate } from './template.ts';
import { MACHINE } from '../../test/written-on.ts';

/** Writes Markdown into an item of a project. */
async function write(project: Project, id: string, markdown: string) {
  const model = await readForEditing(project);
  const item = flatten(project.binder).find((each) => each.id === id)!;
  const { edits } = await (await typedForms(model, [item])).itemEdits(id, markdown);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, edits),
  });
}

/** A new project, changed by `change`, saved as a template and read back. */
async function templateOf(change: (project: Project) => unknown) {
  const files = memoryFiles();
  const project = await createProject('/work', 'Source', MACHINE, files);
  await change(project);
  const info = { title: 'T', category: 'Tests', icon: { preset: 'TemplateBlank' } };
  await writeTemplate(
    project,
    '/t.scrivtemplate',
    { ...info, includeStyles: true },
    files.promises,
  );
  return await readTemplate('/t.scrivtemplate', files.promises);
}

describe("a template's first document", () => {
  it('is its first text item in binder order, read a paragraph to a line', async () => {
    const template = await templateOf(async (project) => {
      const draft = project.binder[0]!;
      await write(project, draft.children[0]!.id, 'Not this one.');
      const top = addTopItem(project, 'Text', 'About');
      const later = addItem(project, 'Text', 'Later', { parent: draft });
      await saveProject(project);
      await write(project, top.id, 'What it is for, *in* <$template_projectName>.\n\nAnd more.');
      await write(project, later.id, 'Nor this.');
    });
    expect(await firstDocumentText(template)).toBe(
      'What it is for, in <$template_projectName>.\nAnd more.',
    );
  });

  it('reads empty when it has no text, or the template has no text item', async () => {
    expect(await firstDocumentText(await templateOf(() => {}))).toBe('');
    const foldersOnly = await templateOf(async (project) => {
      project.binder[0]!.children = [];
      await saveProject(project);
    });
    expect(await firstDocumentText(foldersOnly)).toBe('');
  });

  it('is refused for a template that holds no project', async () => {
    const template = await templateOf(() => {});
    template.files.delete(`${template.name}.scrivx`);
    await expect(firstDocumentText(template)).rejects.toThrow('The template "T" holds no project.');
  });
});
