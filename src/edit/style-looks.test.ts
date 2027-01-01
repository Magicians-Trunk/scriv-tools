import { describe, expect, it } from 'vite-plus/test';
import { projectDocuments, readDocumentText, withFont } from '../document/document.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { insertParagraphs, setParagraphStyle } from './edit.ts';
import { namedStyle, readParagraphs, sampleOf, styledLook } from './edit-pieces.ts';
import { openInMemory } from '../project/project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { styleRange } from './edit-styles.ts';
import { replaceRange } from './edit-text.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { createProject } from '../project/new-project.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { MACHINE } from '../../test/written-on.ts';

/** A new project's one document, which holds one paragraph: plain text with one italic word. */
async function opened() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Looks', MACHINE, files, {
    now: new Date(2026, 10, 7, 12),
  });
  const [item] = project.binder[0]!.children;
  const document = await projectDocuments(project.dir, project.files).promises.text(item!.id);
  await insertParagraphs(project, document, document.paragraphs.length, [
    { text: [{ text: 'plain ' }, { text: 'word', italic: true }, { text: ' code' }] },
  ]);
  const at = document.paragraphs.length - 1;
  const texts = () =>
    document.paragraphs[at]!.content.flatMap((node) => (node.kind === 'text' ? [node] : []));
  return { project, document, at, texts };
}

const BODY: CharacterFormat = { font: { name: 'Body', family: 'swiss' }, size: 13, bold: true };

describe('a style applied, as Scrivener applies its type and font choices', () => {
  it('gives a Paragraph style no character attribute, and the font only as FontChange says', async () => {
    const { project } = await opened();
    const quote = namedStyle(project, 'Block Quote');
    expect(sampleOf(quote).character.font?.name).toMatch(/Oblique/);
    expect(styledLook(quote, BODY)).toEqual(BODY);
    const sized = { ...quote, fontChange: 'Size' };
    expect(styledLook(sized, BODY)).toEqual({ ...BODY, size: sampleOf(quote).character.size });
  });

  it('gives a Character or Paragraph+Character style its own attributes, but the font only as FontChange says', async () => {
    const { project } = await opened();
    const heading = namedStyle(project, 'Heading 1');
    const { font: _font, size, ...own } = sampleOf(heading).character;
    expect(styledLook(heading, BODY)).toEqual({ ...own, font: BODY.font, size });
    const code = namedStyle(project, 'Code Span');
    expect(styledLook(code, BODY).font).toEqual(sampleOf(code).character.font);
    expect(styledLook({ ...code, fontChange: undefined }, BODY).font).toEqual(BODY.font);
  });

  it('keeps Block Quote upright, and the italic word italic', async () => {
    const { project, document, at, texts } = await opened();
    const before = texts().map(({ format }) => format);
    setParagraphStyle(project, document, at, 'Block Quote');
    expect(texts().map(({ format }) => format)).toEqual(before);
    expect(texts().some(({ format }) => /Oblique/.test(format.font?.name ?? ''))).toBe(false);
  });

  it('makes a Paragraph+Character paragraph alike, but for text in a character style', async () => {
    const { project, document, at, texts } = await opened();
    styleRange(project, document, at, { start: 11, end: 15 }, 'Code Span');
    const coded = texts().at(-1)!.format;
    setParagraphStyle(project, document, at, 'Heading 1');
    const looks = texts().map(({ format }) => format);
    expect(looks.some((format) => format.italic)).toBe(false);
    // The code span keeps its look, its bold off after the heading's bold, as RTF reads it.
    expect(texts().at(-1)!.format).toEqual({ ...coded, bold: false });
    expect(looks[0]).toEqual(styledLook(namedStyle(project, 'Heading 1'), before(looks[0]!)));
  });

  it('puts text out of a style in the plain look given, in a document with no plain text', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Looks', MACHINE, files, {
      now: new Date(2026, 10, 7, 12),
    });
    const [item] = project.binder[0]!.children;
    const document = await projectDocuments(project.dir, project.files).promises.text(item!.id);
    const plain = { format: {}, character: BODY };
    await insertParagraphs(project, document, 0, [{ style: 'Heading 1', text: 'title' }], plain);
    const heading = document.paragraphs[0]!.content.find((node) => node.kind === 'text');
    expect(heading?.format.font).toEqual(BODY.font);
    setParagraphStyle(project, document, 0, undefined, undefined, undefined, plain);
    const text = document.paragraphs[0]!.content.find((node) => node.kind === 'text');
    expect(text).toMatchObject({ text: 'title', format: BODY });
  });

  it('takes the look of a style off text that a save put in the bold face of its font', async () => {
    const { project, document, at } = await opened();
    await insertParagraphs(project, document, at + 1, [{ style: 'Heading 1', text: 'title' }]);
    const saved = withFont(document);
    const formatOf = () =>
      saved.paragraphs[at + 1]!.content.find((node) => node.kind === 'text')!.format;
    expect(formatOf().font?.name).toBe('Helvetica-Bold');
    setParagraphStyle(project, saved, at + 1, undefined);
    expect(formatOf().bold).toBeFalsy();
    expect(formatOf().font?.name).toBe('Helvetica');
  });

  it("gives typed text a Paragraph+Character style's look, and plain text none", async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'plain words' }] });
    const fixture = await openInMemory(dir, files);
    const plain = await projectDocuments(dir, files).promises.text('A');
    await replaceRange(fixture, plain, 0, { start: 0, end: 5 }, [{ text: 'PLAIN', italic: true }]);
    expect(readParagraphs(fixture, plain)[0]!.text[0]).toEqual({ text: 'PLAIN', italic: true });
    const quote = namedStyle(fixture, 'Block Quote');
    quote.type = 'Para+Char';
    quote.format = readDocumentText(rtfDocument(String.raw`\i sample`));
    setParagraphStyle(fixture, plain, 0, 'Block Quote');
    await replaceRange(fixture, plain, 0, { start: 0, end: 5 }, [{ text: 'QUOTE' }]);
    const typed = plain.paragraphs[0]!.content.find(
      (node) => node.kind === 'text' && node.text.includes('QUOTE'),
    );
    expect(typed).toMatchObject({ format: { italic: true } });
    const { project, document, at, texts } = await opened();
    setParagraphStyle(project, document, at, 'Heading 1');
    await replaceRange(project, document, at, { start: 0, end: 5 }, [{ text: 'TITLE' }]);
    const { bold } = styledLook(namedStyle(project, 'Heading 1'), {});
    expect(!!texts()[0]!.format.bold).toBe(!!bold);
  });

  it('keeps a look the text has turned off for words typed after it, in its run', async () => {
    const text = String.raw`\i a\i0  \ul b\ulnone  \strike c\strike0  plain`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
    const document = await projectDocuments(dir, files).promises.text('A');
    await replaceRange(await openInMemory(dir, files), document, 0, { start: 11, end: 11 }, [
      { text: ', typed' },
    ]);
    const [plain, typed] = document.paragraphs[0]!.content.slice(-2);
    expect(typed).toEqual({ ...plain, text: ', typed' });
  });
});

/** A look as it was before a style: only the font and size a style may leave stay. */
const before = ({ font, size }: CharacterFormat): CharacterFormat => ({
  ...(font ? { font } : {}),
  ...(size === undefined ? {} : { size }),
});
