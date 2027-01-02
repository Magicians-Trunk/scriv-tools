import { describe, expect, it } from 'vite-plus/test';
import { exclude } from '../../test/ingest-again.ts';
import { blank, FIELD } from '../../test/ingested-folder.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import { plainDocument } from '../document/document.ts';
import { readForEditing } from '../edit/editable.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { findFormatFile } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign } from './format-design.ts';
import { setDesign } from './format-edit.ts';
import { quoteSpaces } from './quote-space.ts';

const QUOTE = 'Block Quote';

/** A new quote with other text after it. */
const BROUGHT = {
  kind: 'insert',
  at: 0,
  paragraphs: [{ text: 'q', style: QUOTE }, { text: 'x' }],
} satisfies DocumentEdit;

/** What is said of an edit of the one text of a project, `One`, whose format or settings `change` changes. */
async function said(
  make: typeof blank,
  edit: DocumentEdit,
  change: (project: Project) => void | Promise<void> = () => undefined,
) {
  const { dir, files } = await make({});
  const project = await openInMemory(dir, files);
  const [first] = project.binder.find(({ type }) => type === 'DraftFolder')!.children;
  const { id } = first!;
  first!.metadata!.custom[FIELD] = 'a.md';
  await saveProject(project, { documents: new Map([[id, { content: plainDocument('One') }]]) });
  await change(project);
  return await quoteSpaces(await readForEditing(project), [{ item: id, edit }]);
}

/** Gives the format that a project compiles with other settings, in the project's files. */
const design = (changes: Partial<FormatDesign>) => async (project: Project) => {
  const format = await findFormatFile(project);
  setDesign(project, format, { ...readFormatDesign(format), ...changes });
  await saveProject(project, { formats: [format] });
};

/** Takes the compile settings out of a project, so that it compiles with no format. */
function withoutFormat(project: Project): void {
  delete project.compileSettings;
}

/** Takes the one text of a project out of the compile. */
function leftOut(project: Project): void {
  exclude(project.binder.find(({ type }) => type === 'DraftFolder')!.children[0]!);
}

/** Puts a picture in the Draft folder, which stops each compile. */
function withPicture(project: Project): void {
  const draft = project.binder.find(({ type }) => type === 'DraftFolder')!;
  draft.children.push(newBinderItem('Image', 'p'));
}

describe('quoteSpaces', () => {
  it('names an item that gets a quote with text after it', async () => {
    const [line, ...more] = await said(blank, BROUGHT);
    expect(line).toContain('the style "Block Quote" has a space after it in the format "GitHub"');
    expect(more).toEqual([]);
  });

  it('names nothing of a quote that ends its item', async () => {
    const paragraphs = BROUGHT.paragraphs.slice(0, 1);
    expect(await said(blank, { ...BROUGHT, at: 1, paragraphs })).toEqual([]);
  });

  it('names nothing of text that is no quote', async () => {
    expect(await said(blank, { ...BROUGHT, paragraphs: [{ text: 'x' }] })).toEqual([]);
  });

  it.each<[string, typeof blank, ((project: Project) => void | Promise<void>)?]>([
    ['writes no empty lines for a space', blank, design({ plainTextConversion: 'Off' })],
    ['names no style for quotes', blank, design({ blockQuoteStyle: '' })],
    ['is not there', blank, withoutFormat],
    ['does not write the item', blank, leftOut],
    ['cannot compile the project', blank, withPicture],
  ])('names nothing where the format %s', async (_, make, change) => {
    expect(await said(make, BROUGHT, change)).toEqual([]);
  });
});
