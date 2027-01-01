import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { footnote, PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { setCompileChoices } from '../compile/compile-choices.ts';
import { readParagraphs } from './edit-pieces.ts';
import { applyEdits } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { readTextAsync } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { saveProject } from '../project/save.ts';
import {
  read,
  formsOf,
  made,
  save,
  compiled,
  changed,
  restructure,
  A,
  fontAdded,
  restructured,
  reread,
} from '../../test/editable-project.ts';

describe('plain text in a document with none to copy', () => {
  const ARIAL = `\\f1\\fs30 sample`;

  it('copies the nearest plain text in the binder', async () => {
    const near = { id: 'N', title: 'N', text: ARIAL };
    expect(await fontAdded([near])).toMatchObject({ format: { size: 15 } });
  });

  it('gives text written into an empty paragraph that look too', async () => {
    const { model } = await read([A(PARA), { id: 'N', title: 'N', text: ARIAL }]);
    const paragraphs = [{ text: [{ text: 'filled' }] }];
    const edits = made(await (await formsOf(model)).paragraphEdits([{ item: 'A', paragraphs }]));
    const documents = await applyEdits(model.project, model.documents.promises, edits);
    expect(documents.get('A')?.content.paragraphs[0]?.content).toContainEqual(
      expect.objectContaining({ text: 'filled', format: expect.objectContaining({ size: 15 }) }),
    );
    const direct = await applyEdits(model.project, model.documents.promises, [
      { item: 'A', edit: { kind: 'replace', paragraph: 0, start: 0, end: 0, text: 'typed' } },
    ]);
    expect(direct.get('A')?.content.paragraphs[0]?.content).toContainEqual(
      expect.objectContaining({ text: 'typed', format: expect.objectContaining({ size: 15 }) }),
    );
  });

  it('falls back on the format the project stores, then on none', async () => {
    const stored = rtfDocument(`\\fs40 Attributes`);
    const xml = `<ProjectPreferences Version="1.0"><TextFormatRTFData><![CDATA[${stored}]]></TextFormatRTFData></ProjectPreferences>`;
    expect(await fontAdded([], xml)).toMatchObject({ format: { size: 20 } });
    expect(
      await fontAdded([], '<ProjectPreferences Version="1.0"></ProjectPreferences>'),
    ).toMatchObject({
      format: {},
    });
    expect(await fontAdded([])).toMatchObject({ format: {} });
  });

  it('takes the format the project stores, before the nearest, where the project uses its own', async () => {
    const near = { id: 'N', title: 'N', text: ARIAL };
    const stored = rtfDocument(`\\fs40 Attributes`);
    const preferences = (use: string) =>
      `<ProjectPreferences Version="1.0"><UseProjectPreferences>${use}</UseProjectPreferences><TextFormatRTFData><![CDATA[${stored}]]></TextFormatRTFData></ProjectPreferences>`;
    expect(await fontAdded([near], preferences('Yes'))).toMatchObject({ format: { size: 20 } });
    expect(await fontAdded([near], preferences('No'))).toMatchObject({ format: { size: 15 } });
    const none = `<ProjectPreferences Version="1.0"><UseProjectPreferences>Yes</UseProjectPreferences></ProjectPreferences>`;
    expect(await fontAdded([near], none)).toMatchObject({ format: { size: 15 } });
  });
});

/** The compile, once the first paragraph's pieces are the pieces given. */
const pieces = async (source: string, text: WrittenParagraph['text']) =>
  await restructured(source, (paragraphs) => {
    paragraphs[0]!.text = text;
  });

describe('code that stops being code', () => {
  const OPENING = `<$Scr_Cs::0>old<!$Scr_Cs::0> rest`;
  const WHOLE = `<$Scr_Cs::0>all of it<!$Scr_Cs::0>`;
  const code = [STYLES.codeSpan];

  it('stays plain when the Markdown rewords a paragraph that opens with it', async () => {
    const out = await changed([A(OPENING, code)], (text) =>
      text.replace('`old` rest', 'new words'),
    );
    expect(out).toContain('new words');
    expect(out).not.toContain('`');
  });

  it('applies in the Markdown when only the backticks go', async () => {
    expect(await changed([A(WHOLE, code)], (text) => text.replaceAll('`', ''))).not.toContain('`');
    const out = await changed([A(OPENING, code)], (text) => text.replace('`old`', 'old'));
    expect(out).toContain('old rest');
    expect(out).not.toContain('`');
  });

  it('keeps code the Markdown still has among what it replaces', async () => {
    const out = await changed([A(OPENING, code)], (text) => text.replace('`old` rest', 'a `b` c'));
    expect(out).toContain('a `b` c');
  });

  it('stays plain when the structured form rewords it', async () => {
    const out = await pieces(OPENING, [{ text: 'new words' }]);
    expect(out).toContain('new words');
    expect(out).not.toContain('`');
  });

  it('applies in the structured form when only the style goes', async () => {
    expect(await pieces(WHOLE, [{ text: 'all of it' }])).not.toContain('`');
    const out = await pieces(OPENING, [{ text: 'old' }, { text: ' rest' }]);
    expect(out).toContain('old rest');
    expect(out).not.toContain('`');
  });

  it('leaves a note in a style where it is', async () => {
    const noted = `<$Scr_Cs::0>${footnote('note')}<!$Scr_Cs::0> rest`;
    expect(await pieces(noted, [{ text: ' rest' }])).toContain('rest');
  });

  it('keeps the code either side of what leaves it', async () => {
    const out = await pieces(WHOLE, [
      { text: 'all', style: 'Code Span' },
      { text: ' of ' },
      { text: 'it', style: 'Code Span' },
    ]);
    expect(out).toContain('`all` of `it`');
  });

  it('takes the look of plain text, not of a paragraph that opens with code', async () => {
    const near = `<$Scr_Cs::0>{\\fs44 near}<!$Scr_Cs::0> rest`;
    const source = `{\\fs30 plain}${PARA}${near}${PARA}<$Scr_Cs::0>{\\fs44\\b old}<!$Scr_Cs::0>`;
    const { dir, files, model } = await read([A(source, code)]);
    const forms = await formsOf(model);
    await save(model, made(await forms.markdownEdits(forms.markdown.replace('`old`', 'old'))));
    const nodes = (await (await reread(dir, files)).documents.promises.text('A')).paragraphs[2]!
      .content;
    expect(nodes).toEqual([expect.objectContaining({ text: 'old' })]);
    expect(nodes[0]).toMatchObject({ format: { size: 15, bold: true } });
  });
});

/** The pieces of item A's first paragraph, as saved. */
async function savedPieces(dir: string, files: MemoryFiles) {
  const { project, documents } = await reread(dir, files);
  return readParagraphs(project, await documents.promises.text('A'))[0]!.text;
}

/** The text node of item A's first paragraph that holds these words, as saved. */
const savedNode = async (dir: string, files: MemoryFiles, words: string) =>
  (await (await reread(dir, files)).documents.promises.text('A')).paragraphs[0]!.content.find(
    (node) => node.kind === 'text' && node.text === words,
  );

describe('underline and strikethrough', () => {
  const LINED = String.raw`plain {\uldb\ulc0 under} {\strike gone} end`;
  it('shows both as looks of their pieces', async () => {
    const { dir, files } = await read([A(LINED)]);
    expect(await savedPieces(dir, files)).toEqual([
      { text: 'plain ' },
      { text: 'under', underline: true },
      { text: ' ' },
      { text: 'gone', strike: true },
      { text: ' end' },
    ]);
  });

  it('leaves the lines as written when other text changes', async () => {
    const { dir, files, model } = await read([A(LINED)]);
    const rtf = path.join(dir, 'Files/Data/A/content.rtf');
    const before = await readTextAsync(files.promises, rtf);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.text.at(-1)!.text = ' finish';
    });
    expect(await readTextAsync(files.promises, rtf)).toBe(before.replace('} end', '} finish'));
    expect(await savedNode(dir, files, 'gone')).toMatchObject({
      format: { strike: { style: 'strike' } },
    });
    expect((await savedPieces(dir, files)).at(-1)).toEqual({ text: ' finish' });
  });

  it('draws and removes each line, writing the strike the compile deletes', async () => {
    const { dir, files, model } = await read([A(LINED)]);
    await restructure(model, (paragraphs) => {
      const [plain, under, , gone] = paragraphs[0]!.text;
      plain!.strike = true;
      plain!.underline = true;
      under!.strike = true;
      delete under!.underline;
      delete gone!.strike;
    });
    expect(await savedPieces(dir, files)).toEqual([
      { text: 'plain ', underline: true, strike: true },
      { text: 'under', strike: true },
      { text: ' gone end' },
    ]);
    expect(await savedNode(dir, files, 'plain ')).toMatchObject({
      format: { underline: { style: 'ul' }, strike: { style: 'strike' } },
    });
    expect(
      await readTextAsync(files.promises, path.join(dir, 'Files/Data/A/content.rtf')),
    ).toContain(String.raw`\cf0 \ul \strike plain`);
    expect(await compiled(dir, files)).toContain('plain under gone end');
    const { project } = await reread(dir, files);
    await setCompileChoices(project, { deleteStruckThrough: true });
    await saveProject(project);
    const out = await compiled(dir, files);
    expect(out).toContain(' gone end');
    expect(out).not.toContain('plain');
    expect(out).not.toContain('under');
  });

  it('keeps a line already drawn, its kind and colour, when it is drawn again', async () => {
    const { dir, files, model } = await read([A(LINED)]);
    await save(model, [
      { item: 'A', edit: { kind: 'look', paragraph: 0, start: 0, end: 11, underline: true } },
    ]);
    expect(await savedNode(dir, files, 'under')).toMatchObject({
      format: { underline: { style: 'uldb' } },
    });
    expect((await savedPieces(dir, files)).slice(0, 2)).toEqual([
      { text: 'plain ', underline: true },
      { text: 'under', underline: true },
    ]);
    expect(await savedNode(dir, files, 'plain ')).toMatchObject({
      format: { underline: { style: 'ul' } },
    });
  });

  it('raises text, lowers it and puts it back on the line, with the rest of its look', async () => {
    const { dir, files, model } = await read([A('one {\\b two}')]);
    const raised = [];
    for (const script of ['super', 'sub', 'none'] as const) {
      await save(model, [
        { item: 'A', edit: { kind: 'look', paragraph: 0, start: 4, end: 7, script } },
      ]);
      raised.push((await savedPieces(dir, files)).at(-1));
    }
    expect(raised).toEqual([
      { text: 'two', bold: true, script: 'super' },
      { text: 'two', bold: true, script: 'sub' },
      { text: 'two', bold: true },
    ]);
  });

  it('gives new text both lines, and none it was not given', async () => {
    const { dir, files, model } = await read([A(LINED)]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.text.splice(2, 0, { text: 'new', underline: true, strike: true });
      paragraphs[0]!.text.splice(2, 0, { text: 'bare' });
    });
    expect((await savedPieces(dir, files)).slice(1, 4)).toEqual([
      { text: 'under', underline: true },
      { text: 'bare' },
      { text: 'new', underline: true, strike: true },
    ]);
  });

  it('keeps both through Markdown, which shows strikethrough as ~~ and no underline', async () => {
    const { dir, files, model } = await read([A(LINED)]);
    const forms = await formsOf(model);
    expect(forms.markdown).toContain('plain under ~~gone~~ end');
    await save(
      model,
      made(
        await forms.markdownEdits(forms.markdown.replace('~~gone~~ end', '~~*gone*~~ end, more')),
      ),
    );
    expect(await savedPieces(dir, files)).toEqual([
      { text: 'plain ' },
      { text: 'under', underline: true },
      { text: ' ' },
      { text: 'gone', italic: true, strike: true },
      { text: ' end, more' },
    ]);
  });
});
