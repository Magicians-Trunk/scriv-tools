import { describe, expect, it } from 'vite-plus/test';
import { applyEdits, readForEditing } from './editable.ts';
import { addMissingStyles, addProjectStyle } from '../compile/format-manage.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { shownPiece } from './paragraph-cells.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { headingLevel, styleRoles } from '../markdown/style-mapping.ts';
import { opened, held } from '../../test/paragraph-project.ts';

/** A project with styles for bold and italic, and one that means neither. */
async function withMarks(text: string) {
  const project = await opened(text);
  addProjectStyle(project, 'Strong', 'Char');
  addProjectStyle(project, 'Emphasis', 'Char');
  addProjectStyle(project, 'Mark', 'Char');
  return project;
}

describe('bold and italic in a project with styles for them', () => {
  const marks = { strong: 'Strong', emphasis: 'Emphasis' };

  /** The stored paragraphs once `after` is saved. */
  async function written(project: Project, after: WrittenParagraph[]) {
    const { documents } = await readForEditing(project);
    const edits = paragraphEdits('A', await held(project), after, marks);
    await saveProject(project, { documents: await applyEdits(project, documents.promises, edits) });
    return (await held(project)).map(({ text }) => text);
  }

  const shown = async (project: Project) =>
    (await held(project)).map(({ text }) => ({
      text: text.map((piece) => shownPiece(piece, marks)),
    }));

  it('writes the style, shows it as the look, and takes it off', async () => {
    const project = await withMarks('one words');
    const bold: WrittenParagraph[] = [{ text: [{ text: 'one ' }, { text: 'words', bold: true }] }];
    expect((await written(project, bold))[0]).toMatchObject([
      { text: 'one ' },
      { text: 'words', style: 'Strong' },
    ]);
    expect((await shown(project))[0]!.text[1]).toEqual({ text: 'words', bold: true });
    expect(paragraphEdits('A', await held(project), await shown(project), marks)).toEqual([]);
    expect((await written(project, [{ text: [{ text: 'one words' }] }]))[0]).toEqual([
      { text: 'one words' },
    ]);
  });

  it('does the same for italics', async () => {
    const project = await withMarks('one words');
    const italic: WrittenParagraph[] = [
      { text: [{ text: 'one ' }, { text: 'words', italic: true }] },
    ];
    expect((await written(project, italic))[0]![1]).toMatchObject({
      text: 'words',
      style: 'Emphasis',
    });
    expect((await shown(project))[0]!.text[1]).toEqual({ text: 'words', italic: true });
    expect((await written(project, [{ text: [{ text: 'one words' }] }]))[0]).toEqual([
      { text: 'one words' },
    ]);
  });

  it('leaves a look already there, and takes it off as a look', async () => {
    const project = await withMarks(String.raw`one \b two\b0  three`);
    const before = await shown(project);
    expect(paragraphEdits('A', await held(project), before, marks)).toEqual([]);
    const read = (await written(project, [{ text: [{ text: 'one two three' }] }]))[0]!;
    expect(read.map(({ text }) => text).join('')).toBe('one two three');
    expect(read.some(({ bold }) => bold)).toBe(false);
  });

  it('keeps a look on text in another style, or with no style for it', async () => {
    const project = await withMarks('one words');
    const inMark = [{ text: [{ text: 'one words', style: 'Mark' }] }];
    await written(project, inMark);
    const both: WrittenParagraph[] = [
      { text: [{ text: 'one words', style: 'Mark', bold: true, italic: true }] },
    ];
    expect((await written(project, both))[0]![0]).toMatchObject({
      style: 'Mark',
      bold: true,
      italic: true,
    });
    const plain = await opened('one');
    const edits = paragraphEdits('A', await held(plain), [{ text: [{ text: 'one', bold: true }] }]);
    expect(edits.map(({ edit }) => edit)).toMatchObject([{ kind: 'look', bold: true }]);
  });

  it('adds a look to text whose style means the other, and keeps the style', async () => {
    const project = await withMarks('one');
    await written(project, [{ text: [{ text: 'one', bold: true }] }]);
    const both: WrittenParagraph[] = [{ text: [{ text: 'one', bold: true, italic: true }] }];
    expect((await written(project, both))[0]![0]).toMatchObject({ style: 'Strong', italic: true });
    expect((await written(project, [{ text: [{ text: 'one', bold: true }] }]))[0]![0]).toEqual({
      text: 'one',
      style: 'Strong',
    });
  });

  it('writes new text and new paragraphs in the style', async () => {
    const project = await withMarks('one');
    const [first, second, third] = await written(project, [
      { text: [{ text: 'one' }, { text: ' more', bold: true }] },
      { text: [{ text: 'two', bold: true, italic: true }] },
      { text: [{ text: 'three', italic: true }, { text: ' four' }] },
    ]);
    expect(first![1]).toMatchObject({ text: ' more', style: 'Strong' });
    expect(second![0]).toMatchObject({ text: 'two', style: 'Strong', italic: true });
    expect(third![0]).toMatchObject({ text: 'three', style: 'Emphasis' });
  });

  it('keeps new text in its own style, and the other look where only one has a style', async () => {
    const project = await withMarks('one');
    const added: WrittenParagraph[] = [
      { text: [{ text: 'one' }] },
      { text: [{ text: 'two', style: 'Mark', bold: true }] },
      { text: [{ text: 'three', bold: true, italic: true }] },
    ];
    const edits = paragraphEdits('A', await held(project), added, { emphasis: 'Emphasis' });
    expect(edits.map(({ edit }) => edit)).toMatchObject([
      {
        kind: 'insert',
        paragraphs: [
          { text: [{ text: 'two', style: 'Mark', bold: true }] },
          { text: [{ text: 'three', style: 'Emphasis', bold: true }] },
        ],
      },
    ]);
  });

  it('holds a styled and a bare look apart in one stretch', async () => {
    const project = await withMarks(String.raw`\b one\b0  two`);
    await written(project, [
      {
        text: [
          { text: 'one', bold: true },
          { text: ' two', bold: true },
        ],
      },
    ]);
    // Both lose their look alike, bold off, and so are one run, as Scrivener writes them.
    const read = await written(project, [{ text: [{ text: 'one two' }] }]);
    expect(read[0]).toEqual([{ text: 'one two' }]);
  });

  it('takes a style off text that replaces what was in it', async () => {
    const project = await withMarks('one words');
    await written(project, [{ text: [{ text: 'one ' }, { text: 'words', style: 'Mark' }] }]);
    const read = await written(project, [{ text: [{ text: 'one plain' }] }]);
    expect(read[0]).toEqual([{ text: 'one plain' }]);
  });

  it('gives a project the roles only for styles it has', async () => {
    expect(styleRoles(await withMarks('one'))).toMatchObject(marks);
    expect(styleRoles(await opened('one'))).not.toHaveProperty('strong');
  });
});

describe('style roles', () => {
  it("goes by Scrivener's names, a sample's heading level, and then what it is told", async () => {
    const project = await opened('one');
    project.styles = [];
    expect(styleRoles(project)).toMatchObject({
      headings: { 1: 'Heading 1', 6: 'Heading 6' },
      quote: 'Block Quote',
      code: 'Code Block',
      codeSpan: 'Code Span',
    });
    expect(styleRoles(project, { quote: 'Aside' })).toMatchObject({
      headings: { 1: 'Heading 1', 2: 'Heading 2' },
      quote: 'Aside',
    });
  });

  it('adds only a style a role means, with a heading level for a heading', async () => {
    const project = await opened('one');
    project.styles = [];
    const roles = styleRoles(project);
    addMissingStyles(
      project,
      ['Heading 3', 'Code Span', 'Code Block', 'Block Quote', 'Nothing', 'Heading 3'],
      roles,
    );
    const types = project.styles.map(({ name, type }) => [name, type]);
    expect(types).toEqual([
      ['Heading 3', 'Para+Char'],
      ['Code Span', 'Char'],
      ['Code Block', 'Para+Char'],
      ['Block Quote', 'Para'],
    ]);
    expect(headingLevel(project.styles[0]!)).toBe(3);
    expect(styleRoles(project).headings[3]).toBe('Heading 3');
  });
});
