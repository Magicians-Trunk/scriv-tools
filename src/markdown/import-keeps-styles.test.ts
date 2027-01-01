import { describe, expect, it } from 'vite-plus/test';
import type { BinderItem } from '../binder/binder-item.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { createProject } from '../project/new-project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';
import { MACHINE } from '../../test/written-on.ts';

const OPENING = 'Stitch shows several documents as one, each with its own text.';
const NOTE = "Coming from Scrivener: Stitch is Scrivener's Scrivenings, on its key, Command-1.";
const EDITED = 'Coming from Scrivener: Stitch is the Scrivenings view, on its key, Command-1.';
const CLOSING = 'Its settings are in the Project Settings, under Stitch.';

/** Imports a file over an item and saves what it takes, which must be all of it. */
async function imported(project: Project, item: BinderItem, file: string, content: string) {
  const model = await readForEditing(project);
  const taken = await importItems(model, [item], { file, content }, { roles: styleRoles(project) });
  expect(taken.problems).toEqual([]);
  expect(taken.refused).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
}

/** An item as export writes it, Markdown or structured. */
const exported = async (project: Project, item: BinderItem) =>
  exportItems(await readForEditing(project), [item], { roles: styleRoles(project) });

/** A new project's document of three paragraphs, the middle one in the Note style. */
async function page() {
  const project = await createProject('/work', 'Docs', MACHINE, memoryFiles(), {
    now: new Date(2026, 10, 16, 12),
  });
  const item = project.binder[0]!.children[0]!;
  const structured = (await exported(project, item)).structured[0]!;
  structured.paragraphs = [
    { text: [{ text: OPENING }] },
    { style: 'Note', text: [{ text: NOTE }] },
    { text: [{ text: CLOSING }] },
  ];
  await imported(project, item, 'page.json', JSON.stringify([structured]));
  return { project, item };
}

/** Each paragraph's style, or none, and its words. */
const styled = async (project: Project, item: BinderItem) =>
  readParagraphs(
    project,
    await (await readForEditing(project)).documents.promises.text(item.id),
  ).map(({ style, text }) => [style, plainText(text)]);

/** Exports the page as Markdown, changes its words, and imports it again. */
async function edited(change: (markdown: string) => string) {
  const { project, item } = await page();
  await imported(project, item, 'page.md', change((await exported(project, item)).markdown));
  return await styled(project, item);
}

describe('an import of Markdown whose Note paragraph was edited', () => {
  it('starts from a page whose Markdown cannot say the Note', async () => {
    const { project, item } = await page();
    expect(await styled(project, item)).toEqual([
      [undefined, OPENING],
      ['Note', NOTE],
      [undefined, CLOSING],
    ]);
    expect((await exported(project, item)).markdown).toContain(`\n${NOTE}\n`);
  });

  it('keeps the Note on the paragraph whose words changed', async () => {
    expect(await edited((markdown) => markdown.replace(NOTE, EDITED))).toEqual([
      [undefined, OPENING],
      ['Note', EDITED],
      [undefined, CLOSING],
    ]);
  });

  it('keeps it there with a paragraph added before it', async () => {
    const added = 'A paragraph added before the note.';
    expect(await edited((markdown) => markdown.replace(NOTE, `${added}\n\n${EDITED}`))).toEqual([
      [undefined, OPENING],
      [undefined, added],
      ['Note', EDITED],
      [undefined, CLOSING],
    ]);
  });

  it('keeps it there with a paragraph added after it', async () => {
    const added = 'A paragraph added after the note.';
    expect(await edited((markdown) => markdown.replace(NOTE, `${EDITED}\n\n${added}`))).toEqual([
      [undefined, OPENING],
      ['Note', EDITED],
      [undefined, added],
      [undefined, CLOSING],
    ]);
  });

  it('keeps it there with the paragraph before it taken out', async () => {
    const change = (markdown: string) =>
      markdown.replace(`${OPENING}\n\n`, '').replace(NOTE, EDITED);
    expect(await edited(change)).toEqual([
      ['Note', EDITED],
      [undefined, CLOSING],
    ]);
  });

  it('keeps it there with the paragraph after it taken out', async () => {
    const change = (markdown: string) =>
      markdown.replace(`\n\n${CLOSING}`, '').replace(NOTE, EDITED);
    expect(await edited(change)).toEqual([
      [undefined, OPENING],
      ['Note', EDITED],
    ]);
  });

  it('gives no paragraph the Note when the note is taken out and another changed', async () => {
    const change = (markdown: string) =>
      markdown.replace(`${NOTE}\n\n`, '').replace(CLOSING, `${CLOSING}  Open them there.`);
    expect(await edited(change)).toEqual([
      [undefined, OPENING],
      [undefined, `${CLOSING}  Open them there.`],
    ]);
  });
});
