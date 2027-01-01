import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { formatOf, opened } from '../../test/format-design-project.ts';
import { mergeProjects } from '../compare/project-merge.ts';
import { addStyleFromText } from '../binder/styles-from-text.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import { addMissingStyles, addProjectStyle, newFormat } from '../compile/format-manage.ts';
import { scrformat, writeScrformatOver } from '../compile/scrformat.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import {
  newComment,
  plainDocument,
  projectDocuments,
  readDocumentText,
} from '../document/document.ts';
import { inlineNodes } from '../edit/edit-pieces.ts';
import { addRawStyle } from '../markdown/raw-style.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { newTextFont } from '../rtf/text-font.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { textBytes, utf8Text } from './files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { memoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { saveProject } from './save.ts';

/** RTF with no font table, as a style, a comment or a format held it. */
const NO_FONT = String.raw`{\rtf1\ansi\ansicpg1252\uc0`;

/** Each RTF in a file: the file itself, or what its elements hold. */
const RTF_TEXTS = /\{\\rtf1[\s\S]*?(?=\]\]>|$(?![\s\S]))/g;

/** Every RTF of a project's files with no font in its table, by its file. */
async function withoutFont(files: MemoryFiles): Promise<string[]> {
  const found: string[] = [];
  for (const file of files.stamps().keys()) {
    const { text } = utf8Text(await files.promises.readFile(file));
    for (const [rtf] of text.matchAll(RTF_TEXTS)) {
      if (!/\{\\fonttbl\s*\\f0/.test(rtf)) {
        found.push(`${path.basename(file)}: ${rtf}`);
      }
    }
  }
  return found;
}

/** A file of the project as text. */
const textOf = async (files: MemoryFiles, file: string) =>
  utf8Text(await files.promises.readFile(file)).text;

describe('the text that a save writes into a project', () => {
  it('has a font in a new project', async () => {
    const files = memoryFiles();
    await createProject('/work', 'New', 'device', files);
    expect(await withoutFont(files)).toEqual([]);
  });

  it('has a font in each new comment, document and note', async () => {
    const { project, files } = await opened();
    const content = plainDocument('Some text');
    content.comments.push(newComment('C1', 'A comment', false), newComment('F1', 'A note', true));
    await saveProject(project, {
      documents: new Map([['A', { content, notes: plainDocument('A note of the item') }]]),
    });
    expect(await withoutFont(files)).toEqual([]);
  });

  it('has a font in each new style, also one made from the shape of a paragraph', async () => {
    const { project, files } = await opened();
    const { quote, headings } = styleRoles(project);
    addProjectStyle(project, 'Mine', 'Char');
    addMissingStyles(project, [quote, ...Object.values(headings)], styleRoles(project));
    const document = await projectDocuments(project.dir, files).promises.text('A');
    const place = { paragraph: 0, offset: 0 };
    addStyleFromText(project, document, place, { name: 'Shaped', type: 'Para' });
    await saveProject(project);
    expect(await withoutFont(files)).toEqual([]);
  });

  it("has a font in a format's new style, prefix and suffix, and in a new format", async () => {
    const { project, files } = await opened();
    const found = await formatOf(project);
    const design = readFormatDesign(found);
    const layouts = design.layouts.map((layout) => ({
      ...layout,
      prefix: 'Before',
      suffix: 'End',
    }));
    await setFormatDesign(project, found, { ...design, layouts });
    addRawStyle(found, 'Raw');
    await saveProject(project, { formats: [found, await newFormat(project, 'Fresh')] });
    expect(await withoutFont(files)).toEqual([]);
  });
});

/** The settings of a project that stores its own formatting. */
const preferences = (rtf: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<ProjectPreferences Version="1.0"><UseProjectPreferences>No</UseProjectPreferences><TextFormatRTFData><![CDATA[${rtf}]]></TextFormatRTFData></ProjectPreferences>`;

describe('the font that a save gives', () => {
  it("is the project's own for a style, and says that its text keeps its font", async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const stored = String.raw`{\rtf1\ansi{\fonttbl\f0\fswiss\fcharset0 ArialMT;}\pard\f0\fs26 Attributes}`;
    await files.promises.writeFile(
      path.join(dir, 'Settings/projectpreferences.xml'),
      textBytes(preferences(stored)),
    );
    const project = await openInMemory(dir, files);
    addProjectStyle(project, 'Mine', 'Para');
    await saveProject(project);
    const again = await openInMemory(dir, files);
    const made = again.styles.find(({ name }) => name === 'Mine')!;
    expect(made.format.source).toContain(String.raw`{\fonttbl\f0\fswiss\fcharset0 ArialMT;}`);
    expect(made.format.source).toContain(String.raw`\f0\fs26 Attributes`);
    expect(made.fontChange).toBeUndefined();
  });

  it('stays out of new text in a style whose font it does not include', async () => {
    const { project, dir, files } = await opened();
    addProjectStyle(project, 'Span', 'Char');
    addProjectStyle(project, 'Face', 'Char').fontChange = 'Face+Size';
    await saveProject(project);
    const again = await openInMemory(dir, files);
    const menlo = { font: { name: 'Menlo-Regular', family: 'modern', charset: 0 }, size: 11 };
    const document = plainDocument('');
    const fontIn = async (style: string) => {
      const nodes = await inlineNodes(again, document, [{ text: 'word', style }], menlo);
      const word = nodes.find((node) => node.kind === 'text' && node.text === 'word');
      return word?.kind === 'text' ? [word.format.font?.name, word.format.size] : undefined;
    };
    expect(await fontIn('Span')).toEqual(['Menlo-Regular', 11]);
    const { font, size } = newTextFont();
    expect(await fontIn('Face')).toEqual([font.name, size]);
  });

  it('is the font of new text where the project stores none', async () => {
    const { project, files } = await opened();
    addProjectStyle(project, 'Mine', 'Para');
    await saveProject(project);
    const styles = await textOf(files, path.join(project.dir, 'Files/styles.xml'));
    const { font, size } = newTextFont();
    expect(styles).toContain(String.raw`{\fonttbl\f0\fswiss\fcharset0 ${font.name};}`);
    expect(styles).toContain(String.raw`\f0\fs${size * 2} Attributes}`);
  });
});

/** A project with a style and two comments that have no font. */
async function older() {
  const { dir, files, project } = await opened();
  const styles = path.join(dir, 'Files/styles.xml');
  const comments = path.join(dir, 'Files/Data/A/content.comments');
  addProjectStyle(project, 'Mine', 'Para');
  const content = await projectDocuments(dir, files).promises.text('A');
  content.comments.push(newComment('C1', 'One', false), newComment('C2', 'Two', false));
  await saveProject(project, { documents: new Map([['A', { content }]]) });
  for (const file of [styles, comments]) {
    const text = await textOf(files, file);
    const bare = text.replaceAll(
      /\{\\rtf1[^\]]*?Helvetica;\}[^\]]*?\\f0\\fs24 (Attributes|One|Two)\}/g,
      `${NO_FONT}\n$1}`,
    );
    expect(bare).not.toBe(text);
    await files.promises.writeFile(file, textBytes(bare));
  }
  return { dir, files, styles, comments, project: await openInMemory(dir, files) };
}

describe('a project that holds text with no font', () => {
  it('keeps every byte where a save changes nothing of it', async () => {
    const { dir, files, styles, comments, project } = await older();
    const held = [await textOf(files, styles), await textOf(files, comments)];
    const content = await projectDocuments(dir, files).promises.text('A');
    await saveProject(project, { documents: new Map([['A', { content }]]) });
    expect([await textOf(files, styles), await textOf(files, comments)]).toEqual(held);
  });

  it('gets a font in its comments and its styles once one of them changes', async () => {
    const { dir, files, project } = await older();
    // Each style of the project, and the two comments.
    expect(await withoutFont(files)).toHaveLength(project.styles.length + 2);
    const content = await projectDocuments(dir, files).promises.text('A');
    content.comments[0]!.color = [1, 0, 0];
    addProjectStyle(project, 'Another', 'Para');
    await saveProject(project, { documents: new Map([['A', { content }]]) });
    expect(await withoutFont(files)).toEqual([]);
  });

  it('writes a changed file once, and not again at the next save', async () => {
    const { dir, files, project } = await older();
    const content = await projectDocuments(dir, files).promises.text('A');
    content.comments[0]!.color = [1, 0, 0];
    addProjectStyle(project, 'Another', 'Para');
    const documents = new Map([['A', { content }]]);
    await saveProject(project, { documents });
    const { written } = await saveProject(project, { documents });
    expect(written).toEqual([]);
  });

  it('gives a style with no words the word of a sample, so that the font holds', async () => {
    const { project, files } = await opened();
    addProjectStyle(project, 'Tip', 'Para').format = plainDocument('');
    await saveProject(project);
    const { styles } = await openInMemory(project.dir, files);
    const { fonts, source } = styles.find(({ name }) => name === 'Tip')!.format;
    expect(fonts.map(({ name }) => name)).toEqual([newTextFont().font.name]);
    expect(source).toContain('Attributes');
  });
});

/** A version of a project whose item A has words. */
async function worded() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  return { dir, files, documents: projectDocuments(dir, files) };
}

/** A version, as a merge takes it. */
const opening = async ({ dir, files, documents }: Awaited<ReturnType<typeof worded>>) => ({
  project: await openInMemory(dir, files),
  documents,
});

describe('a document with no text', () => {
  it('takes away the file of the text that it is saved over, and writes none again', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = path.join(dir, 'Files/Data/A/content.rtf');
    const project = await openInMemory(dir, files);
    const documents = new Map([['A', { content: readDocumentText('') }]]);
    const { removed } = await saveProject(project, { documents });
    expect(removed).toEqual([file]);
    expect(files.stamps().has(file)).toBe(false);
    expect((await saveProject(project, { documents })).written).toEqual([]);
  });

  it('goes where theirs of a merge took the text away', async () => {
    const [was, mine, other] = [await worded(), await worded(), await worded()];
    const file = path.join(mine.dir, 'Files/Data/A/content.rtf');
    await other.files.promises.rm(file);
    const { project, changes, conflicts } = await mergeProjects(
      await opening(was),
      await opening(mine),
      await opening(other),
    );
    await saveProject(project, changes);
    expect(conflicts).toEqual([]);
    expect(mine.files.stamps().has(file)).toBe(false);
  });
});

describe('a compile format that holds text with no font', () => {
  it('changes in that text alone', async () => {
    const { project } = await opened();
    const { source: text } = await newFormat(project, 'Fresh');
    const [first] = /\{\\rtf1[\s\S]*?(?=\]\]>)/.exec(text)!;
    const source = text.replace(first, `${NO_FONT}\nTitle}`);
    const read: Scrformat = scrformat.read(
      parseXml(source, scrformat.name, scrformat.ordered)!,
      newUnread(),
    );
    const written = writeScrformatOver(source, read);
    const [fixed] = /\{\\rtf1[\s\S]*?(?=\]\]>)/.exec(written)!;
    expect(fixed).toContain(String.raw`{\fonttbl\f0\fswiss\fcharset0 ${newTextFont().font.name};}`);
    expect(written.replace(fixed, first)).toBe(text);
  });
});
