import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/** The check-editor fixture, Scrivener's own RTF with only its words swapped, read once. */
const { dir, held } = heldFixture('check-editor.scriv');

/** An item with a Heading 2, whose style's sample has Scrivener's heading tag at level 2. */
const ITEM = '08A18D14-370A-4182-87D3-961C10E1F631';

/** A body paragraph of the item, in no style. */
const BODY = 'Namti litora a odioin animo, par namti build adp arcuvul dor TortORT advu.';

/** Exports the item as JSON, changes its paragraphs, imports it, and saves what it takes. */
async function importedJson(files: MemoryFiles, change: (paragraphs: WrittenParagraph[]) => void) {
  const project = await openInMemory(dir, files);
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

/** The item's paragraph with these words, as its files read now. */
async function paragraphOf(files: MemoryFiles, words: string) {
  const project = await openInMemory(dir, files);
  const document = await (await readForEditing(project)).documents.promises.text(ITEM);
  return readParagraphs(project, document).find(({ text }) => plainText(text) === words);
}

describe('an import of JSON that moves a paragraph into a heading style, with no level', () => {
  it("writes the page, and the paragraph takes the new style's level", async () => {
    const files = held();
    const taken = await importedJson(files, (paragraphs) => {
      const body = paragraphs.find(({ text }) => plainText(text) === BODY)!;
      Object.assign(body, { style: 'Heading 2' });
    });
    expect(taken.refused).toEqual([]);
    expect(await paragraphOf(files, BODY)).toMatchObject({ style: 'Heading 2', level: 2 });
  });
});
