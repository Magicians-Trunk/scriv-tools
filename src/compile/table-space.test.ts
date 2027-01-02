import { describe, expect, it } from 'vite-plus/test';
import { formsOf, made } from '../../test/editable-project.ts';
import { exclude } from '../../test/ingest-again.ts';
import { blank, fromFolder, ingested } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readForEditing } from '../edit/editable.ts';
import type { EditingModel } from '../edit/editable.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { tableSpaces } from './table-space.ts';

const PAGE = '# One\n\nText.\n\n# Two\n\nEnd.\n';
const TABLE = '| a |\n| :----- |\n| b |';

/** The first item that holds a word. */
async function itemWith({ project, documents }: EditingModel, word: string): Promise<BinderItem> {
  for (const item of flatten(project.binder)) {
    const document = await documents.promises.text(item.id);
    if (readParagraphs(project, document).some(({ text }) => plainText(text) === word)) {
      return item;
    }
  }
  throw new Error(`No item holds "${word}".`);
}

/** What is said of an import that puts Markdown after a paragraph of the file. */
async function said(
  held: Blank,
  word: string,
  markdown: string,
  change: (project: Project, item: BinderItem) => void = () => undefined,
) {
  const project = await openInMemory(held.dir, held.files);
  const model = await readForEditing(project);
  const item = await itemWith(model, word);
  const forms = await formsOf(model, [item.id]);
  const edits = made(
    await forms.markdownEdits(forms.markdown.replace(word, `${word}\n\n${markdown}`)),
  );
  change(project, item);
  return { item: item.id, lines: await tableSpaces(model, edits) };
}

/** A project that took a file in. */
async function holding(text: string, make: typeof blank = blank): Promise<Blank> {
  const held = await make({ 'a.md': text });
  await ingested(held);
  return held;
}

describe('tableSpaces', () => {
  it.each([blank, fromFolder])('names a new table with the next section under it', async (make) => {
    const { item, lines } = await said(await holding(PAGE, make), 'Text.', TABLE);
    expect(lines).toEqual([
      expect.stringContaining(
        `The compile writes the next section right under the table that ends ${item}`,
      ),
    ]);
  });

  it('says nothing of other text, or of a table at the end of a file', async () => {
    const held = await holding(PAGE);
    expect((await said(held, 'Text.', 'More.')).lines).toEqual([]);
    expect((await said(held, 'End.', TABLE)).lines).toEqual([]);
  });

  it('says nothing of a table that empty paragraphs set apart already', async () => {
    const held = await holding(PAGE.replace('Text.', `Text.\n\n${TABLE}`));
    expect((await said(held, 'Text.', 'More.')).lines).toEqual([]);
  });

  it.each<[string, (project: Project, item: BinderItem) => void]>([
    ['has no format', (project) => delete project.compileSettings],
    ['leaves the item out', (_project, item) => exclude(item)],
    [
      'stops at a picture',
      ({ binder }) =>
        void binder
          .find(({ type }) => type === 'DraftFolder')!
          .children.push(newBinderItem('Image', 'p')),
    ],
  ])('says nothing where the compile %s', async (_, change) => {
    expect((await said(await holding(PAGE), 'Text.', TABLE, change)).lines).toEqual([]);
  });
});
