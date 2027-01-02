import { describe, expect, it } from 'vite-plus/test';
import { blank, fromFolder } from '../../test/ingested-folder.ts';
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

/** What is said of an edit of the first text of a project, whose format or settings `change` changes. */
async function said(
  make: typeof blank,
  edit: DocumentEdit,
  change: (project: Project) => void | Promise<void> = () => undefined,
) {
  const { dir, files } = await make({});
  const project = await openInMemory(dir, files);
  await change(project);
  const { id } = project.binder.find(({ type }) => type === 'DraftFolder')!;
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

describe('quoteSpaces', () => {
  it('names an item that gets a quote with text after it', async () => {
    const [line, ...more] = await said(blank, BROUGHT);
    expect(line).toContain('the format "GitHub" gives the style "Block Quote" a space after it');
    expect(more).toEqual([]);
  });

  it('names nothing of a quote that ends its item', async () => {
    const paragraphs = BROUGHT.paragraphs.slice(0, 1);
    expect(await said(blank, { ...BROUGHT, paragraphs })).toEqual([]);
  });

  it.each<[string, typeof blank, ((project: Project) => void | Promise<void>)?]>([
    ['gives quotes no space', fromFolder],
    ['writes no empty lines for a space', blank, design({ plainTextConversion: 'Off' })],
    ['names no style for quotes', blank, design({ blockQuoteStyle: '' })],
    ['is not there', blank, withoutFormat],
  ])('names nothing where the format %s', async (_, make, change) => {
    expect(await said(make, BROUGHT, change)).toEqual([]);
  });
});
