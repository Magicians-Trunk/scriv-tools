import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { itemsOf } from '../../test/ingest-again.ts';
import { compiled, ingested, inOwnStyle } from '../../test/ingested-folder.ts';
import { plainText } from '../compare/text-compare.ts';
import { firstText, readParagraphs } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { textBytes } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems, readItems, shownOf } from './item-forms.ts';
import { itemEdits } from './item-edits.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/** The check-editor fixture, Scrivener's own RTF with only its words swapped, read once. */
const { dir, held } = heldFixture('check-editor.scriv');

/** An item with a Heading 2, "Arcua", which Scrivener wrote. */
const ITEM = '08A18D14-370A-4182-87D3-961C10E1F631';
const HEADING = '## Arcua\n';
const RENAMED = '## Arcua Lorem\n';
const SECOND = 'Heading 2 (2)';
const SECOND_ID = '5E0C0B1D-2C2E-4A43-9B4B-3B6F2D1C0A99';

/**
 * The fixture with a second Heading 2 after its own, with the same look, as an import of another
 * project's styles adds one.
 */
async function withSecondHeading(files: MemoryFiles): Promise<Project> {
  const project = await openInMemory(dir, files);
  const own = project.styles.find(({ name }) => name === 'Heading 2')!;
  const { shortcut: _shortcut, ...look } = structuredClone(own);
  project.styles.push({ ...look, name: SECOND, id: SECOND_ID });
  return project;
}

/** Exports the item as Markdown, changes it, imports it, and saves what it takes. */
async function imported(project: Project, change: (markdown: string) => string) {
  const item = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const { markdown } = await exportItems(await readForEditing(project), [item], form);
  const model = await readForEditing(project);
  const content = change(markdown);
  const taken = await importItems(model, [item], { file: 'page.md', content }, form);
  expect(taken.problems).toEqual([]);
  expect(taken.refused).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
}

/** The item's text, as its files read now. */
async function textOf(files: MemoryFiles) {
  const project = await openInMemory(dir, files);
  return { project, document: await (await readForEditing(project)).documents.promises.text(ITEM) };
}

/** The style of the item's paragraph with these words, as its files read now. */
async function styleOf(files: MemoryFiles, words: string) {
  const { project, document } = await textOf(files);
  const read = readParagraphs(project, document);
  return read.find(({ text }) => plainText(text) === words)?.style;
}

/** The style IDs the item's `content.styles` lists. */
const listed = async (files: MemoryFiles) => (await textOf(files)).document.styleIds;

describe('an import of Markdown whose Heading 2 was renamed', () => {
  it('keeps the heading in the Heading 2 the stylesheet has first, and adds no style', async () => {
    const files = held();
    // Only the item's own text changes: its compiled text, after it, stays as export wrote it.
    await imported(await withSecondHeading(files), (markdown) =>
      markdown.replace(HEADING, RENAMED),
    );
    expect(await styleOf(files, 'Arcua Lorem')).toBe('Heading 2');
    const names = (await textOf(files)).project.styles.map(({ name }) => name);
    expect(names.filter((name) => name.startsWith('Heading 2'))).toEqual(['Heading 2', SECOND]);
    expect(await listed(files)).not.toContain(SECOND_ID);
  });
});

describe('an import into a page whose list of styles names one it does not use', () => {
  it('leaves that style out of the list, and keeps the styles of the text', async () => {
    const files = held();
    const before = await listed(files);
    const styles = path.join(dir, 'Files', 'Data', ITEM, 'content.styles');
    await files.writeAll([[styles, textBytes(`${before.join(',')},${SECOND_ID}`)]]);
    await imported(await withSecondHeading(files), (markdown) =>
      markdown.replace(HEADING, RENAMED),
    );
    expect(await listed(files)).toEqual(before);
    expect(await styleOf(files, 'Arcua Lorem')).toBe('Heading 2');
  });
});

/** A body paragraph of the item that Scrivener wrote in no bold style. */
const BODY = 'Namti litora a odioin animo, par namti build adp arcuvul dor TortORT advu.';

/** Exports the item as JSON, changes its paragraphs, and imports it. */
async function importedJson(project: Project, change: (paragraphs: WrittenParagraph[]) => void) {
  const item = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const { structured } = await exportItems(await readForEditing(project), [item], form);
  change(structured[0]!.paragraphs);
  const content = JSON.stringify(structured);
  const model = await readForEditing(project);
  const taken = await importItems(model, [item], { file: 'page.json', content }, form);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  return taken;
}

describe('an import of JSON that moves bold text into a bold heading style', () => {
  it("takes the bold as the style's own, and writes the heading", async () => {
    const files = held();
    const taken = await importedJson(await openInMemory(dir, files), (paragraphs) => {
      const body = paragraphs.find(({ text }) => plainText(text) === BODY)!;
      Object.assign(body, { style: 'Heading 2', level: 2, text: [{ text: BODY, bold: true }] });
    });
    expect(taken.refused).toEqual([]);
    const { project, document } = await textOf(files);
    const read = readParagraphs(project, document).find(({ text }) => plainText(text) === BODY)!;
    expect(read).toMatchObject({ style: 'Heading 2', level: 2, text: [{ text: BODY }] });
    // Scrivener writes a bold style's bold on its text, as it does for the sample's own heading.
    const written = document.paragraphs[read.paragraph]!.content;
    expect(firstText(written)?.format.bold).toBe(true);
  });
});

describe('an edit of an item whose bold heading has bold text of its own', () => {
  it.each([
    ['of the text under it', 'x', 'z'],
    ['of a word in it', 'b', 'z'],
  ])('keeps the bold after a change %s', async (_, from, to) => {
    const text = '## **a b**\n\nx\n\n## ***c***\n\ny\n';
    const blank = await inOwnStyle({ 'a.md': text });
    await ingested(blank);
    const model = await readForEditing(await openInMemory(blank.dir, blank.files));
    const roles = styleRoles(model.project);
    const read = await readItems(model, await itemsOf(blank, 'a.md'));
    const changed = read.map((each) => ({
      item: each.item,
      paragraphs: shownOf(each, roles).map((paragraph) => ({
        ...paragraph,
        text: paragraph.text.map((piece) => ({ ...piece, text: piece.text.replace(from, to) })),
      })),
    }));
    const { edits, refused } = await itemEdits(model, read, changed, roles);
    expect(refused).toEqual([]);
    await saveProject(model.project, {
      documents: await applyEdits(model.project, model.documents.promises, edits),
    });
    expect((await compiled(blank))['a.md']).toBe(text.replace(from, to));
  });
});
