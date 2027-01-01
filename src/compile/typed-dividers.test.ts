/** A dividing line that a person types, as the compile writes it. */
import { describe, expect, it } from 'vite-plus/test';
import { compile, compileProject } from '../../test/compile-project.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { blank, compiled, converting, fromFolder, ingested } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { projectDocuments } from '../document/document.ts';
import { editDocumentAsync } from '../edit/editable.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

/** A document of three paragraphs, with a line of space after each, and the second a divider. */
const items = (divider: string) => [
  {
    id: 'A',
    title: 'A',
    section: 'T-HEADING',
    text: `\\pard\\sa240 before\\\n${divider}\\\nafter`,
    styles: [STYLES.marked],
  },
];

/** A divider in the Marked style. */
const RAW = '<$Scr_Ps::0>---<!$Scr_Ps::0>';

/** Makes the Marked style one of raw markup, as a format's own is. */
function marksRaw(format: Scrformat) {
  const marked = format.styles!.find(({ name }) => name === 'Marked')!;
  Object.assign(marked, { rawMarkup: true, paraPrefix: '' });
}

/** Compile settings that convert rich text. */
const converts = ({ projectSettings }: CompileXml) =>
  void (projectSettings.options.convertRichTextToMmd = { convert: true });

/** A format that turns the space of a paragraph into empty lines. */
function spacedRaw(format: Scrformat) {
  marksRaw(format);
  format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
}

describe('three hyphens in a paragraph of their own', () => {
  it.each([
    ['the paragraphs have space', '---', { format: spacedRaw }],
    ['the paragraphs have space, in raw markup', RAW, { format: spacedRaw }],
    ['the compile converts rich text', '---', { compile: converts }],
    ['the compile converts rich text, in raw markup', RAW, { compile: converts, format: marksRaw }],
  ])('stand between empty lines, and make no heading, where %s', async (_, divider, options) => {
    const output = await compile({ items: items(divider), ...options });
    expect(output).toContain('before\n\n---\n\nafter');
  });
});

/** The warnings of a compile of a document with this text, in a format that sets no space. */
async function warned(text: string, options: Partial<FixtureOptions> = {}) {
  const warnings: CompileWarning[] = [];
  const page = { id: 'A', title: 'A page', section: 'T-HEADING', text, styles: [STYLES.marked] };
  const project = await fixtureProject({ items: [page], ...options });
  await compileProject(project, { onWarning: (warning) => void warnings.push(warning) });
  return warnings.filter(({ message }) => message.includes('hyphens'));
}

describe('a line of hyphens', () => {
  it('has a warning where it stands right under text, once for the page', async () => {
    const message =
      'Put an empty line above the hyphens in "A page", or they make a heading of the text over them.';
    expect(await warned('one\\\n---\\\ntwo\\\n-----')).toEqual([{ message, item: 'A' }]);
  });

  it.each([
    ['an empty line stands above it', 'one\\\n\\\n---\\\ntwo', {}],
    ['nothing stands above it', '---\\\none', {}],
    ['another one stands above it', 'one\\\n\\\n---\\\n---', {}],
    ['it closes front matter', '---\\\ntitle: a\\\n---\\\none', {}],
    ['it is in raw markup', '<$Scr_Ps::0>one\\\n---<!$Scr_Ps::0>', { format: marksRaw }],
    ['the compile sets it apart', 'one\\\n---', { compile: converts }],
    ['it stands in code that the person typed', '```\\\none\\\n---\\\n```', {}],
    ['it stands under a list', '* one\\\n---', {}],
  ])('has none where %s', async (_, text, options) => {
    expect(await warned(text, options)).toEqual([]);
  });
});

/** Types a dividing line above a paragraph of a project's one page, in no style, as Edit mode does. */
async function typeDivider({ dir, files }: Blank, above: string) {
  const project = await openInMemory(dir, files);
  const { id } = flatten(project.binder).find(({ title }) => title === 'a')!;
  const documents = projectDocuments(dir, files).promises;
  const content = await documents.text(id);
  const before = readParagraphs(project, content);
  const after = before.flatMap((each) =>
    each.text.some(({ text }) => text === above) ? [{ text: [{ text: '---' }] }, each] : [each],
  );
  const edits = paragraphEdits(id, before, after).map(({ edit }) => edit);
  await editDocumentAsync(project, documents, id, content, edits);
  await saveProject(project, { documents: new Map([[id, { content }]]) });
}

describe('three hyphens typed in a project from an ingest', () => {
  it.each([
    ['a project from a folder', (texts: Record<string, string>) => fromFolder(texts)],
    ['a project that converts', (texts: Record<string, string>) => blank(texts, converting)],
  ])('stand between empty lines, as those of the file do: %s', async (_, made) => {
    const project = await made({ 'a.md': 'one\n\n---\n\ntwo\n\nthree\n' });
    await ingested(project);
    await typeDivider(project, 'three');
    expect(await compiled(project)).toEqual({
      'a.md': 'one\n\n---\n\ntwo\n\n---\n\nthree\n',
    });
  });
});
