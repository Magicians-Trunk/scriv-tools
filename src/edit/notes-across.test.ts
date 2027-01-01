import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { compileModel } from '../compile/compile.ts';
import { documentRichText, projectDocuments } from '../document/document.ts';
import { insertParagraphs, removeParagraphs, setParagraphStyle } from './edit.ts';
import { readParagraphs } from './edit-pieces.ts';
import { replaceInlines, replaceNoteText, replaceRange } from './edit-text.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { readModel } from '../project/model.ts';
import { saveProject } from '../project/save.ts';
import { findItems } from '../binder/selector.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { writeRichText } from '../rtf/rich-text-writer.ts';
import { openInMemory } from '../project/project.ts';

/** Markup as an RTF body writes it, its braces and backslashes escaped. */
const rtf = (written: string) => written.replaceAll(/[\\{}]/g, String.raw`\$&`);

const ACROSS = rtf(String.raw`before{\Scrv_fn=first`)
  .concat(PARA, 'middle', PARA)
  .concat(rtf(String.raw`last\end_Scrv_fn}after`), PARA, 'more');

const STOP = 'An annotation that runs across paragraphs changes only as a whole.';

async function opened(text: string) {
  const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  const model = await readModel(await openInMemory(fixture.dir, fixture.files));
  return {
    fixture,
    model,
    document: await projectDocuments(fixture.dir, fixture.files).promises.text('A'),
  };
}

/** Item A's words in each paragraph, as the project reads anew. */
const words = async ({ dir, files }: FixtureFiles) =>
  readParagraphs(
    await openInMemory(dir, files),
    await projectDocuments(dir, files).promises.text('A'),
  ).map(({ text }) => text);

describe('a note across paragraphs', () => {
  it('reads a part in each paragraph', async () => {
    const { fixture } = await opened(ACROSS);
    expect((await words(fixture)).slice(0, 3)).toEqual([
      [{ text: 'before' }, { text: 'first', note: 'footnote' }],
      [{ text: 'middle', note: 'footnote' }],
      [{ text: 'last', note: 'footnote' }, { text: 'after' }],
    ]);
  });

  it('writes back what it read', async () => {
    const { document } = await opened(ACROSS);
    const written = writeRichText(documentRichText(document));
    expect(written).toContain('\\{\\\\Scrv_fn=first');
    expect(written).toContain('last\\\\end_Scrv_fn\\}after');
    expect(written.match(/Scrv_fn=/g)).toHaveLength(1);
  });

  it('reads an annotation on as typed, and a note in a note', async () => {
    const annotated = rtf(String.raw`{\Scrv_annot \color={\R=1\G=0\B=0} \text=a`)
      .concat(PARA)
      .concat(rtf(String.raw`<$Scr_Cs::0>b\end_Scrv_annot}c`));
    expect(await words((await opened(annotated)).fixture)).toEqual([
      [{ text: 'a', note: 'annotation' }],
      [{ text: '<$Scr_Cs::0>b', note: 'annotation' }, { text: 'c' }],
    ]);
    const nested = rtf(String.raw`{\Scrv_fn=a{\Scrv_ps=b`)
      .concat(PARA)
      .concat(rtf(String.raw`c\end_Scrv_ps}d\end_Scrv_fn}e`));
    expect(await words((await opened(nested)).fixture)).toEqual([
      [{ text: 'a', note: 'footnote' }],
      [{ text: 'd', note: 'footnote' }, { text: 'e' }],
    ]);
  });

  it('reads one that never ends to the end of the document', async () => {
    const { document } = await opened(`${rtf(String.raw`a{\Scrv_fn=b`)}${PARA}c`);
    expect(writeRichText(documentRichText(document))).toContain('Scrv_fn=b');
  });

  it('leaves nothing in a compile without its footnotes, and saves with no change', async () => {
    const { model, fixture } = await opened(ACROSS);
    expect(await compileModel(model)).toContain('\n\nbeforeafter\nmore\n');
    const editing = await readForEditing(await openInMemory(fixture.dir, fixture.files));
    const items = await findItems(editing.project, editing.documents.promises, {
      kind: 'id',
      id: 'A',
    });
    const { markdown } = await typedForms(editing, items);
    expect(markdown).toContain('before[^1]');
    expect(markdown).toContain('[^1]: first');
  });

  it('changes the text of a part', async () => {
    const { fixture, model } = await opened(ACROSS);
    const edits = [
      { item: 'A', edit: { kind: 'note' as const, paragraph: 1, piece: 0, text: 'x' } },
    ];
    await saveProject(model.project, {
      documents: await applyEdits(model.project, model.documents.promises, edits),
    });
    expect((await words(fixture))[1]).toEqual([{ text: 'x', note: 'footnote' }]);
    expect((await words(fixture))[0]).toEqual([
      { text: 'before' },
      { text: 'first', note: 'footnote' },
    ]);
  });

  it('changes the text beside it', async () => {
    const { fixture, model, document } = await opened(ACROSS);
    await replaceRange(model.project, document, 2, { start: 0, end: 5 }, 'later');
    await saveProject(model.project, { documents: new Map([['A', { content: document }]]) });
    expect((await words(fixture))[2]).toEqual([
      { text: 'last', note: 'footnote' },
      { text: 'later' },
    ]);
  });

  it('goes with all its paragraphs', async () => {
    const { fixture, model, document } = await opened(ACROSS);
    removeParagraphs(document, 0, 3);
    await saveProject(model.project, { documents: new Map([['A', { content: document }]]) });
    expect(await words(fixture)).toEqual([[{ text: 'more' }]]);
  });

  it('stops on what would cut it', async () => {
    const { model, document } = await opened(ACROSS);
    const { project } = model;
    expect(() => removeParagraphs(document, 0, 1)).toThrow(STOP);
    expect(() => removeParagraphs(document, 1, 1)).toThrow(STOP);
    await expect(insertParagraphs(project, document, 1, [{ text: 'x' }])).rejects.toThrow(STOP);
    expect(() => setParagraphStyle(project, document, 1, 'Block Quote')).toThrow(STOP);
    await expect(replaceInlines(project, document, 0, 1, 1, [])).rejects.toThrow(STOP);
    await expect(replaceInlines(project, document, 1, 0, 0, [{ text: 'x' }])).rejects.toThrow(STOP);
    await expect(replaceInlines(project, document, 2, 0, 0, [{ text: 'x' }])).rejects.toThrow(STOP);
    await expect(replaceRange(project, document, 1, { start: 0, end: 0 }, 'x')).rejects.toThrow(
      STOP,
    );
  });

  it('keeps a note whole beside it, and its note text', async () => {
    const { model, document } = await opened(ACROSS);
    await replaceNoteText(model.project, document, 1, 0, 'mid');
    await replaceInlines(model.project, document, 3, 0, 1, [{ text: 'all' }]);
    expect(writeRichText(documentRichText(document))).toContain('mid');
  });
});
