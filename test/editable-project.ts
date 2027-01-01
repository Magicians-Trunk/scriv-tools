import * as path from 'node:path';
import { expect } from 'vite-plus/test';
import { fixtureFiles, STYLES } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { listItem } from './rtf-builder.ts';
import { compileModel } from '../src/compile/compile.ts';
import { applyEdits } from '../src/edit/editable.ts';
import type { EditingModel, ItemEdit } from '../src/edit/editable.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import type { ImportEdits } from '../src/markdown/item-forms.ts';
import { textBytes } from '../src/project/files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import type { ItemSpec } from './binder-items.ts';
import { readModel } from '../src/project/model.ts';
import { findItem, indexBinder, openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import type { TextPlace } from '../src/binder/selector.ts';
import { typedForms } from './typed-forms.ts';
import { heldProject } from './held-fixture.ts';

const BLANK = path.join(import.meta.dirname, 'fixtures', 'blank.scriv');

const REAL_STYLES = (await heldProject(BLANK)).styles;

/** The project in `dir` read anew from `files`, as it is now. */
export const reread = async (dir: string, files: MemoryFiles) =>
  readModel(await openInMemory(dir, files));

/** A project of these items in memory, read with the real styles Scrivener writes. */
export async function read(items: ItemSpec[], options: Partial<FixtureOptions> = {}) {
  const { dir, files } = fixtureFiles({ ...options, items });
  const model = await reread(dir, files);
  for (const style of model.project.styles) {
    const real = REAL_STYLES.find(({ name }) => name === style.name);
    if (real) {
      style.format = real.format;
    }
  }
  return { dir, files, model };
}

/** The typed forms of the items with these IDs. */
export async function formsOf(model: EditingModel, ids = ['A'], places?: TextPlace[]) {
  const index = indexBinder(model.project.binder);
  const found = ids.map((id) => findItem(index, id));
  return await typedForms(model, found, places);
}

/** The Markdown of one item, these lines added after its own words, before its compiled block. */
export const atEnd = (markdown: string, lines: string) =>
  markdown.replace('<!-- compiled ', `${lines}\n\n<!-- compiled `);

/** The edits a form comes to, with nothing that stops or refuses them. */
export function made({ edits, problems, refused }: ImportEdits): ItemEdit[] {
  expect(problems).toEqual([]);
  expect(refused).toEqual([]);
  return edits;
}

/** Makes and saves the edits. */
export async function save(model: EditingModel, edits: ItemEdit[]) {
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, edits),
  });
}

/** The project's compile, as saved. */
export const compiled = async (dir: string, files: MemoryFiles) =>
  await compileModel(await reread(dir, files), { onLeftAsWritten: () => {} });

/** Makes the edit the Markdown's change comes to, and gives the project's compile after it. */
export async function changed(
  items: ItemSpec[],
  change: (markdown: string) => string,
  ids = ['A'],
) {
  const { dir, files, model } = await read(items);
  const forms = await formsOf(model, ids);
  await save(model, made(await forms.markdownEdits(change(forms.markdown))));
  return await compiled(dir, files);
}

/** Makes and saves the change to item A's structured paragraphs. */
export async function restructure(
  model: EditingModel,
  edit: (paragraphs: WrittenParagraph[]) => void,
) {
  const forms = await formsOf(model);
  const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
  edit(paragraphs);
  await save(model, made(await forms.paragraphEdits([{ item: 'A', paragraphs }])));
}

/** Item A, which holds `text`, in these styles if any are named. */
export const A = (text: string, styles?: string[]): ItemSpec => ({
  id: 'A',
  title: 'A',
  text,
  ...(styles ? { styles } : {}),
});

/** A first-level bulleted list item's RTF. */
export const bullet = (text: string) => listItem(1, 0, '•', text);

/** The font of text added to the empty item `E`, beside these items. */
export async function fontAdded(others: ItemSpec[], preferences?: string) {
  const items = [{ id: 'E', title: 'E' }, ...others];
  const { dir, files, model } = await read(items);
  if (preferences !== undefined) {
    await files.writeAll([
      [path.join(dir, 'Settings', 'projectpreferences.xml'), textBytes(preferences)],
    ]);
  }
  const forms = await formsOf(model, ['E']);
  const edits = made(await forms.markdownEdits(atEnd(forms.markdown, 'new')));
  const documents = await applyEdits(model.project, model.documents.promises, edits);
  const [paragraph] = documents.get('E')!.content.paragraphs;
  return paragraph!.content.find((node) => node.kind === 'text');
}

/** Makes the edit to the structured form, and gives the project's compile after it. */
export async function restructured(text: string, edit: (paragraphs: WrittenParagraph[]) => void) {
  const { dir, files, model } = await read([A(text, [STYLES.codeSpan])]);
  await restructure(model, edit);
  return await compiled(dir, files);
}
