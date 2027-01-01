import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { footnote, link, LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import { compareDocument } from './document-compare.ts';
import type { ChangedLine } from './document-compare.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';

/** A project whose items hold each text, by the letters A, B and so on. */
async function versions(...texts: string[]) {
  const items = texts.map((text, at) => {
    const id = String.fromCharCode(65 + at);
    return { id, title: id, text, styles: [STYLES.heading, STYLES.codeSpan] };
  });
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  return { project, read: (id: string) => documents.promises.text(id) };
}

const imageLink = (file: string) => `see \\{$SCRImageLink[]=${file}\\} here`;

async function compared(was: string, now: string) {
  const { project, read } = await versions(was, now);
  return compareDocument(project, await read('A'), await read('B'));
}

const changedLine = async (was: string, now: string) =>
  (await compared(was, now)).lines.find((line): line is ChangedLine => line.kind === 'changed')!;

const comment = (id: string, words: string) => ({
  id,
  color: [1, 0, 0],
  text: readDocumentText(`{\\rtf1\\ansi ${words}}`),
});

const picture = (bytes: string) =>
  String.raw`{\*\shppict{\pict {\*\nisusfilename shot_1}\picw1\pich1\jpegblip ${bytes}}}`;

/** A document of one bullet paragraph at `level`, and one after the list. */
const listed = (level: number, marker: string) =>
  `${LIST}${listItem(1, level, marker, 'one')}${PLAIN}after`;

describe('comparing documents', () => {
  it('says where a paragraph sits in a list, when only that changed', async () => {
    const line = await changedLine(listed(0, '•'), listed(1, '◦'));
    expect(line.words).toEqual([]);
    expect(line.list).toEqual({ was: line.was.list, now: line.now.list });
    expect(line.was.list).not.toEqual(line.now.list);
  });

  it('sees an image linked in the text, by what it links', async () => {
    expect((await compared(imageLink('one.png'), imageLink('one.png'))).changed).toBe(false);
    expect((await compared(imageLink('one.png'), imageLink('two.png'))).changed).toBe(true);
  });

  it('finds nothing in the same text, and shows it as the same', async () => {
    const { lines, changed } = await compared('one', 'one');
    expect(changed).toBe(false);
    expect(lines.map(({ kind }) => kind)).toEqual(['same']);
  });

  it('shows words changed, added and removed paragraphs', async () => {
    const was = `the quick brown fox${PARA}gone entirely now`;
    const now = `the quick red fox${PARA}fresh text here`;
    const { lines } = await compared(was, now);
    expect(lines.map(({ kind }) => kind)).toEqual(['changed', 'removed', 'added']);
    expect(lines[0]).toMatchObject({ words: [{ start: 10, end: 15, was: 'brown', now: 'red' }] });
  });

  it('reads a restyle as a restyle, with no words changed', async () => {
    const line = await changedLine('heading text', '<$Scr_Ps::0>heading text<!$Scr_Ps::0>');
    expect(line.words).toEqual([]);
    expect(line.style).toEqual({ was: undefined, now: 'Heading 1' });
    expect(line.formatting).toEqual([]);
  });

  it('reads a character style, bold or a link on text that stayed as its look', async () => {
    expect((await changedLine('one two', 'one <$Scr_Cs::1>two<!$Scr_Cs::1>')).looks).toEqual([
      { start: 4, end: 7, text: 'two', was: {}, now: { style: 'Code Span' } },
    ]);
    expect((await changedLine('one two', String.raw`one \b two\b0 `)).looks[0]?.now).toEqual({
      bold: true,
    });
    const linked = await changedLine('one two', `one ${link('https://example.org', 'two')}`);
    expect(linked.looks[0]?.now.link).toEqual({ kind: 'address', address: 'https://example.org' });
  });

  it('keeps apart two looks side by side', async () => {
    const line = await changedLine('ab cd', String.raw`\b ab\b0  \i cd\i0 `);
    expect(line.looks.map(({ text }) => text)).toEqual(['ab', 'cd']);
  });

  it('shows notes that came, went and changed', async () => {
    const add = await changedLine('words here', `words here${footnote('a note')}`);
    expect(add.words).toEqual([]);
    expect(add.notes).toEqual([{ note: 'footnote', now: 'a note' }]);
    const gone = await changedLine(`words here${footnote('a note')}`, 'words here');
    expect(gone.notes).toEqual([{ note: 'footnote', was: 'a note' }]);
    const both = await changedLine(`words here${footnote('old')}`, `words here${footnote('new')}`);
    expect(both.notes).toEqual([{ note: 'footnote', was: 'old', now: 'new' }]);
    const kept = await changedLine(
      `words here${footnote('kept')}${footnote('old')}`,
      `words here${footnote('kept')}${footnote('new')}`,
    );
    expect(kept.notes).toHaveLength(1);
  });

  it('shows direct formatting a reader sees, by name, and never the style markers', async () => {
    const { project, read } = await versions('same words', 'same words');
    const was = await read('A');
    const now = await read('B');
    now.paragraphs[0]!.format.alignment = 'center';
    expect(compareDocument(project, was, now).lines[0]).toMatchObject({
      kind: 'changed',
      formatting: ['alignment'],
    });
    const sized = await read('B');
    const [node] = sized.paragraphs[0]!.content;
    if (node?.kind === 'text') {
      node.format = { ...node.format, size: 40 };
    }
    expect(compareDocument(project, was, sized).lines[0]).toMatchObject({
      formatting: ['size'],
    });
  });

  it('compares the look of pictures, images, annotations, breaks and placeholders', async () => {
    const texts = [
      String.raw`{\Scrv_annot \color={\R=1.0\G=0.0\B=0.0} \text=note\end_Scrv_annot}`,
      String.raw`{\Scrv_annot \color={\R=0.0\G=1.0\B=0.0} \text=note\end_Scrv_annot}`,
    ];
    const line = await changedLine(texts[0]!, texts[1]!);
    expect(line.notes).toEqual([]);
    expect((await compared('<$n> one', '<$n> one')).changed).toBe(false);
    expect((await compared(String.raw`one\line two`, String.raw`one\line two`)).changed).toBe(
      false,
    );
    expect(
      (await compared('{$SCRImageLink[w:1;h:1]=a.png}', '{$SCRImageLink[w:2;h:2]=a.png}')).changed,
    ).toBe(true);
  });

  it('sees a picture, and which one', async () => {
    const { project, read } = await versions(`one ${picture('ffd8')}`, `one ${picture('ffd9')}`);
    expect(compareDocument(project, await read('A'), await read('A')).changed).toBe(false);
    expect(compareDocument(project, await read('A'), await read('B')).changed).toBe(true);
  });

  it('shows comments that came, went and changed', async () => {
    const { project, read } = await versions('text', 'text');
    const was = {
      ...(await read('A')),
      comments: [comment('X', 'one'), comment('Y', 'two'), comment('Z', 'same')],
    };
    const now = {
      ...(await read('A')),
      comments: [comment('Y', 'changed'), comment('Z', 'same'), comment('W', 'new')],
    };
    const { comments, changed } = compareDocument(project, was, now);
    expect(changed).toBe(true);
    expect(comments).toEqual([
      { id: 'X', was: 'one' },
      { id: 'Y', was: 'two', now: 'changed' },
      { id: 'W', now: 'new' },
    ]);
  });

  it('says which linked notes are footnotes', async () => {
    const { project, read } = await versions('text', 'text');
    const note = { ...comment('F', 'gone'), footnote: true };
    const was = {
      ...(await read('A')),
      comments: [note, { ...comment('K', 'a'), footnote: false }],
    };
    const now = { ...(await read('A')), comments: [{ ...comment('K', 'b'), footnote: true }] };
    expect(compareDocument(project, was, now).comments).toEqual([
      { id: 'F', footnote: true, was: 'gone' },
      { id: 'K', footnote: true, was: 'a', now: 'b' },
    ]);
  });
});
