import { expect } from 'vite-plus/test';
import { fixtureFiles } from './fixture.ts';
import type { FixtureFiles, FixtureOptions } from './fixture.ts';
import { table } from './rtf-builder.ts';
import { typedForms } from './typed-forms.ts';
import { compileModel } from '../src/compile/compile.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { applyEdits } from '../src/edit/editable.ts';
import type { ItemEdit } from '../src/edit/editable.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import { readModel } from '../src/project/model.ts';
import { saveProject } from '../src/project/save.ts';
import { findItem, indexBinder, openInMemory } from '../src/project/project.ts';

/** A three-row, two-column table's RTF. */
export const GRID = table([
  [{ text: 'head' }, { text: 'more' }],
  [{ text: 'left' }, { text: 'right' }],
  [{ text: 'low' }, { text: 'end' }],
]);

/** A project in memory whose item A holds `text`. Gives its files, its model and A's typed forms. */
export async function opened(text: string, options: Partial<FixtureOptions> = {}) {
  const fixture = fixtureFiles({ ...options, items: [{ id: 'A', title: 'A', text }] });
  const model = await readModel(await openInMemory(fixture.dir, fixture.files));
  const found = [findItem(indexBinder(model.project.binder), 'A')];
  return { fixture, model, ...(await typedForms(model, found)) };
}

/**
 * What a project's document reads after it is saved: the rows of its tables, its text, and each
 * table row's layout.
 */
export async function after({ dir, files }: FixtureFiles) {
  const model = await readModel(await openInMemory(dir, files));
  const document = await model.documents.promises.text('A');
  const read = readParagraphs(model.project, document);
  const layouts = document.paragraphs.flatMap(({ row }) => (row ? [row] : []));
  const rows: string[][] = [];
  for (const { text, cell } of read) {
    if (!cell) {
      continue;
    }
    const row = (rows[cell.row] ??= []);
    const words = text.map((piece) => piece.text).join('');
    row[cell.column] = cell.part > 0 ? `${row[cell.column]}/${words}` : words;
  }
  const words = read.map(({ text }) => text.map((piece) => piece.text).join(''));
  const compiled = await compileModel(model, { onLeftAsWritten: () => {} });
  return { rows, words, read, layouts, compiled };
}

/** Saves edits, which nothing stops, and gives what the document reads after them. */
async function saved(
  fixture: FixtureFiles,
  made: { edits: ItemEdit[]; problems: string[]; refused: unknown[] },
) {
  expect({ problems: made.problems, refused: made.refused }).toEqual({ problems: [], refused: [] });
  const model = await readModel(await openInMemory(fixture.dir, fixture.files));
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, made.edits),
  });
  return await after(fixture);
}

/** Item A's own Markdown, its words and notes, without the comments a form puts round them. */
export const ownMarkdown = (form: string) =>
  form.replace(/^<!-- item A -->\n\n/, '').replace(/<!-- compiled A: [^>]*-->\n\n?/, '');

/** Saves what a change to item A's own Markdown comes to. */
export async function markdown(text: string, change: (written: string) => string) {
  const forms = await opened(text);
  return await saved(
    forms.fixture,
    await forms.itemEdits('A', change(ownMarkdown(forms.markdown))),
  );
}

/** Saves what a change to the structured form comes to. */
export async function structured(
  text: string,
  change: (paragraphs: WrittenParagraph[]) => WrittenParagraph[],
) {
  const forms = await opened(text);
  const paragraphs = change(structuredClone(forms.structured[0]!.paragraphs));
  return await saved(forms.fixture, await forms.paragraphEdits([{ item: 'A', paragraphs }]));
}

/** A new cell in the structured form. */
export const cell = (text: string, row: number, column: number, at = 9): WrittenParagraph => ({
  text: [{ text }],
  cell: { table: at, row, column, part: 0 },
});
