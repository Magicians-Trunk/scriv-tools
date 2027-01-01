import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { annotation, footnote } from '../../test/rtf-builder.ts';
import { changeItem, readNotesAsync } from '../binder/binder-edit.ts';
import { placeAt } from '../binder/binder-place.ts';
import { compileModel } from '../compile/compile.ts';
import { isPiece, readParagraphs } from './edit-pieces.ts';
import { styleRange } from './edit-styles.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { DocumentEdit } from './editable.ts';
import { addProjectStyle } from '../compile/format-manage.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { readModel } from '../project/model.ts';
import { derivedTitle, draftFolder, projectName } from '../project/project.ts';
import { isProjectFile, isProjectFolder } from '../project/project-names.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

const BOLD = String.raw`plain \b bold\b0  \ul under\ulnone  rest`;
const LINK = String.raw`see {\field{\*\fldinst{HYPERLINK "https://a.example"}}{\fldrslt linked}} here`;

/** A project with a character and a paragraph style, and one item of this text. */
async function opened(text: string) {
  const project = await fixtureProject({ items: [{ id: 'A', title: 'First', text }] });
  addProjectStyle(project, 'Mark', 'Char');
  addProjectStyle(project, 'Aside', 'Para');
  return project;
}

/** Styles a place, saves, and reads the first paragraph's pieces back. */
async function styled(
  project: Project,
  paragraph: number,
  style: string | undefined,
  range?: { from: number; to: number },
) {
  const model = await readForEditing(project);
  const named = style === undefined ? {} : { style };
  const change: DocumentEdit = range
    ? { kind: 'character', paragraph, start: range.from, end: range.to, ...named }
    : { kind: 'style', paragraph, ...named };
  const edit = { item: 'A', edit: change };
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, [edit]),
  });
  return readParagraphs(
    project,
    await (await readForEditing(project)).documents.promises.text('A'),
  );
}

/** The nodes of the first paragraph, and the link's, once a stretch of text is styled. */
async function linkStyled(
  range: { from: number; to: number },
  style: string | undefined = 'Mark',
  project?: Project,
) {
  const from = project ?? (await opened(LINK));
  await styled(from, 0, style, range);
  const [paragraph] = (await (await readForEditing(from)).documents.promises.text('A')).paragraphs;
  const link = paragraph!.content.find((node) => node.kind === 'link');
  return { content: paragraph!.content, link: link?.kind === 'link' ? link.content : [] };
}

const kinds = (nodes: MarkupNode[]) => nodes.map(({ kind }) => kind);

describe('a style at a place', () => {
  it('styles a paragraph, reads it back, and clears it', async () => {
    const project = await opened(String.raw`one\par two`);
    expect((await styled(project, 1, 'Aside'))[1]?.style).toBe('Aside');
    expect((await styled(project, 1, undefined))[1]?.style).toBeUndefined();
  });

  it('keeps what the text holds, the marks and all, styling only around it', async () => {
    const [paragraph] = await styled(await opened(BOLD), 0, 'Mark', { from: 3, to: 18 });
    expect(paragraph!.text.find(({ text }) => text.includes('bold'))).toMatchObject({
      bold: true,
      style: 'Mark',
    });
    expect(paragraph!.text.map(({ text }) => text).join('')).toBe('plain bold under rest');
  });

  it('keeps a footnote inside what is styled', async () => {
    const text = `one${footnote('the note')} two`;
    const [paragraph] = await styled(await opened(text), 0, 'Mark', { from: 0, to: 7 });
    expect(paragraph!.text.find(({ note }) => note)).toMatchObject({
      text: 'the note',
      note: 'footnote',
    });
  });

  it('takes a link whole, with its markers outside it', async () => {
    const [paragraph] = await styled(await opened(LINK), 0, 'Mark', { from: 0, to: 15 });
    expect(paragraph!.text.find(({ link }) => link)).toMatchObject({ style: 'Mark' });
  });

  it('starts and ends inside a link, which stays one link', async () => {
    const { content, link } = await linkStyled({ from: 6, to: 8 });
    expect(content.filter(({ kind }) => kind === 'link')).toHaveLength(1);
    expect(kinds(link)).toEqual(['text', 'style', 'text', 'style', 'text']);
    expect(link[1]).toMatchObject({ closing: false, format: { field: expect.any(String) } });
  });

  it('starts inside a link and ends after it', async () => {
    const { content, link } = await linkStyled({ from: 6, to: 15 });
    expect(kinds(link)).toEqual(['text', 'style', 'text']);
    expect(content.at(-1)).toMatchObject({ kind: 'style', closing: true });
  });

  it('starts before a link and ends inside it', async () => {
    const { content, link } = await linkStyled({ from: 0, to: 8 });
    expect(content[0]).toMatchObject({ kind: 'style', closing: false });
    expect(kinds(link)).toEqual(['text', 'style', 'text']);
    expect(link[1]).toMatchObject({ closing: true });
  });

  it('ends at the end of a link, inside it, from inside it', async () => {
    const { content, link } = await linkStyled({ from: 6, to: 10 });
    expect(kinds(link)).toEqual(['text', 'style', 'text', 'style']);
    expect(link.at(-1)).toMatchObject({ kind: 'style', closing: true });
    expect(content.at(-2)).toMatchObject({ kind: 'link' });
  });

  it('clears a style that started inside a link', async () => {
    const from = await opened(LINK);
    await linkStyled({ from: 6, to: 8 }, 'Mark', from);
    const { link } = await linkStyled({ from: 0, to: 15 }, undefined, from);
    expect(kinds(link)).toEqual(['text']);
  });

  it('compiles a style that starts inside a link', async () => {
    const project = await opened(LINK);
    await linkStyled({ from: 6, to: 8 }, 'Mark', project);
    expect(await compileModel(await readModel(project))).toContain('see linked here');
  });

  it('stops part of the way through a placeholder', async () => {
    const project = await opened('one <$n> two');
    const document = await (await readForEditing(project)).documents.promises.text('A');
    expect(() => styleRange(project, document, 0, { start: 5, end: 6 }, 'Mark')).toThrow(
      "A style can't start or end partway through a placeholder tag.",
    );
  });

  it('styles text in a footnote, and stops on an annotation or what is no note', async () => {
    const project = await opened(`one${footnote('a word here')}${annotation('kept')}`);
    const document = await (await readForEditing(project)).documents.promises.text('A');
    styleRange(project, document, 0, { start: 2, end: 6, piece: 1 }, 'Mark');
    const [, note] = document.paragraphs[0]!.content.filter(isPiece);
    expect(note?.kind === 'footnote' && kinds(note.content)).toEqual([
      'text',
      'style',
      'text',
      'style',
      'text',
    ]);
    const range = { start: 0, end: 1 };
    expect(() => styleRange(project, document, 0, { ...range, piece: 2 }, 'Mark')).toThrow(
      'An annotation cannot hold a style',
    );
    expect(() => styleRange(project, document, 0, { ...range, piece: 0 }, 'Mark')).toThrow(
      'not a note',
    );
  });

  it('restyles text inside another style, and clears it, whatever is either side', async () => {
    const project = await opened('one words');
    addProjectStyle(project, 'Other', 'Char');
    await styled(project, 0, 'Mark', { from: 0, to: 9 });
    const [inside] = await styled(project, 0, 'Other', { from: 4, to: 6 });
    expect(inside!.text.map(({ text, style }) => [text, style])).toEqual([
      ['one ', 'Mark'],
      ['wo', 'Other'],
      ['rds', 'Mark'],
    ]);
    const [cleared] = await styled(project, 0, undefined, { from: 0, to: 9 });
    expect(cleared!.text.every(({ style }) => style === undefined)).toBe(true);
  });

  it('styles to the end of the text', async () => {
    const [paragraph] = await styled(await opened('one words'), 0, 'Mark', { from: 4, to: 9 });
    expect(paragraph!.text.at(-1)).toMatchObject({ text: 'words', style: 'Mark' });
  });

  it('leaves the compile as it was given no style at all', async () => {
    const project = await opened('one words');
    const before = await compileModel(await readModel(project));
    await styled(project, 0, undefined, { from: 0, to: 3 });
    expect(await compileModel(await readModel(project))).toBe(before);
  });
});

describe('titles and names', () => {
  it('takes a title from the synopsis, then the text, then what the item is', () => {
    expect(derivedTitle('Text', ' \nFrom synopsis', ['text'])).toBe('From synopsis');
    expect(derivedTitle('Text', '', ['', ' text '])).toBe('text');
    expect(derivedTitle('Text', '', [])).toBe('Untitled Document');
    expect(derivedTitle('Folder', '', [])).toBe('Untitled Folder');
  });

  it('knows a project by its folder and file', () => {
    expect(isProjectFolder('a.scriv')).toBe(true);
    expect(isProjectFolder('a.txt')).toBe(false);
    expect(isProjectFile('a.scrivx')).toBe(true);
    expect(projectName({ dir: '/x/a.scriv' })).toBe('a');
  });
});

describe('an item changed whole', () => {
  it('sets metadata, custom fields and documents, and reads notes back', async () => {
    const project = await opened('one');
    project.customFields.push({ id: 'F', title: 'Field', type: 'Text' });
    const model = await readForEditing(project);
    const item = draftFolder(project).children[0]!;
    const change = await changeItem(project, model.documents.promises, item, {
      title: '',
      include: false,
      custom: { F: 'held' },
      synopsis: 'short',
      notes: 'a note\nand more',
    });
    expect(item.title).toBeUndefined();
    expect(item.metadata?.custom.F).toBe('held');
    await saveProject(project, { documents: new Map([['A', change]]) });
    const { documents } = await readForEditing(project);
    expect(await documents.promises.synopsis('A')).toBe('short');
    expect(await readNotesAsync(project, documents.promises, 'A')).toBe('a note\nand more');
    await changeItem(project, documents.promises, item, { custom: { F: '' } });
    expect(item.metadata?.custom.F).toBeUndefined();
  });
});

describe('a place in the binder', () => {
  it('is beside an item, counting without the one moving, or under it', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'A', title: 'A', text: 'a' },
        { id: 'B', title: 'B', text: 'b' },
      ],
    });
    const draft = draftFolder(project);
    const [first, second] = draft.children;
    expect(placeAt(project, second!, 'before')).toEqual({ parent: draft, index: 1 });
    expect(placeAt(project, second!, 'after', first)).toEqual({ parent: draft, index: 1 });
    expect(placeAt(project, first!, 'into')).toEqual({ parent: first });
    expect(placeAt(project, draft, 'before')).toEqual({ index: 0 });
  });
});
