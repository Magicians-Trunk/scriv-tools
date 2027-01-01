/**
 * A line feed in the text of an edit. Scrivener writes a line break in a paragraph as `\uc0\u8232 `,
 * as `followups.scriv` and `leftovers.scriv` hold it, and never writes a line feed there.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { footnote, PARA } from '../../test/rtf-builder.ts';
import { GRID, opened } from '../../test/table-edits.ts';
import { latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readModel } from '../project/model.ts';
import { readParagraphs } from './edit-pieces.ts';
import type { DocumentEdit } from './editable.ts';
import { applyEdits } from './editable.ts';
import { insertParagraphs } from './edit.ts';
import { replaceInlines, replaceNoteText, replaceRange } from './edit-text.ts';

/** Item A's RTF, and what it reads as again, after these edits to `text` through the library. */
async function edited(text: string, ...edits: DocumentEdit[]) {
  const { fixture, model } = await opened(text);
  const { project, documents } = model;
  const all = edits.map((edit) => ({ item: 'A', edit }));
  await saveProject(project, { documents: await applyEdits(project, documents.promises, all) });
  const file = path.join(fixture.dir, 'Files', 'Data', 'A', 'content.rtf');
  const rtf = latin1Text(await fixture.files.promises.readFile(file));
  const again = await readModel(await openInMemory(fixture.dir, fixture.files));
  const read = readParagraphs(again.project, await again.documents.promises.text('A'));
  return { rtf, read, words: read.map((each) => each.text.map((piece) => piece.text).join('')) };
}

describe('a line feed in the text of an edit', () => {
  it('starts a paragraph of the same style and list in a paragraph that the edit adds', async () => {
    const list = { ordered: false, level: 0 };
    const { rtf, read, words } = await edited(
      'one',
      { kind: 'insert', at: 1, paragraphs: [{ style: 'Code Block', text: 'a\n\nb' }] },
      { kind: 'insert', at: 0, paragraphs: [{ list, text: [{ text: 'x\ny', bold: true }] }] },
    );
    expect(rtf).not.toContain('\\u10 ');
    expect(words).toEqual(['x', 'y', 'one', 'a', '', 'b']);
    expect(read.map(({ style }) => style)).toEqual([
      undefined,
      undefined,
      undefined,
      'Code Block',
      'Code Block',
      'Code Block',
    ]);
    expect(read.map((each) => each.list !== undefined).slice(0, 3)).toEqual([true, true, false]);
  });

  it('drops the empty piece at the edge of a line, and keeps a note whole', async () => {
    const text = [
      { text: 'a\n', bold: true as const },
      { text: 'n\nm', note: 'footnote' as const },
    ];
    const { read } = await edited('one', { kind: 'insert', at: 1, paragraphs: [{ text }] });
    expect(read.slice(1).map((each) => each.text)).toEqual([
      [{ text: 'a', bold: true }],
      [{ text: 'n\u2028m', note: 'footnote' }],
    ]);
  });

  it('is a line break in words that go inside a paragraph', async () => {
    const typed = await edited('one two', {
      kind: 'replace',
      paragraph: 0,
      start: 3,
      end: 4,
      text: '\n',
    });
    expect(typed.rtf).toMatch(/one(?:\\uc0)?\\u8232 \??two/);
    expect(typed.words).toEqual(['one\u2028two']);
    const pieces = await edited('one two', {
      kind: 'inlines',
      paragraph: 0,
      first: 0,
      count: 1,
      text: [{ text: 'a\nb', bold: true }],
    });
    expect(pieces.words).toEqual(['a\u2028b']);
  });

  it('is a line break in the text of a note', async () => {
    const edit: DocumentEdit = { kind: 'note', paragraph: 0, piece: 1, text: 'a\nb' };
    const { rtf, words } = await edited(`one${footnote('a b')} two`, edit);
    expect(rtf).toMatch(/a(?:\\uc0)?\\u8232 \??b/);
    expect(words).toEqual(['onea\u2028b two']);
  });

  it('starts a paragraph in a new paragraph of a cell, which keeps its alignment', async () => {
    const { read } = await edited(GRID, {
      kind: 'table',
      first: 0,
      count: 6,
      rows: [
        [[0], [{ text: 'a\nb' }, 1]],
        [[2], [3]],
        [[4], [5]],
      ],
      alignments: [[[undefined], ['center', 'right']]],
    });
    const second = read.filter(({ cell }) => cell?.row === 0 && cell.column === 1);
    expect(second.map((each) => [each.text[0]!.text, each.alignment])).toEqual([
      ['a', 'center'],
      ['b', 'center'],
      ['more', 'right'],
    ]);
  });

  it('stays where the text that an edit replaces holds one already', async () => {
    const held = 'one\\uc0\\u10 two';
    const pieces = await edited(held, {
      kind: 'inlines',
      paragraph: 0,
      first: 0,
      count: 1,
      text: [{ text: 'one\ntwo more' }],
    });
    expect(pieces.words).toEqual(['one\ntwo more']);
    const note = await edited(`x${footnote(held)}${PARA}y`, {
      kind: 'note',
      paragraph: 0,
      piece: 1,
      text: 'one\ntwo more',
    });
    expect(note.words).toEqual(['xone\ntwo more', 'y']);
  });

  it('is no part of a document that the edit functions of the library change', async () => {
    const { model } = await opened(`one${footnote('a b')} two`);
    const { project } = model;
    const document = await model.documents.promises.text('A');
    await replaceNoteText(project, document, 0, 1, 'a\nb');
    await replaceRange(project, document, 0, { start: 0, end: 3 }, 'x\ny');
    await replaceInlines(project, document, 0, 2, 1, [{ text: ' z\nw' }]);
    await insertParagraphs(project, document, 1, [{ text: 'p\nq' }]);
    const words = readParagraphs(project, document).map((each) =>
      each.text.map(({ text }) => text).join(''),
    );
    expect(words).toEqual(['x\u2028ya\u2028b z\u2028w', 'p', 'q']);
  });
});

describe('a line break in a paragraph', () => {
  it.each([
    ['after it', { start: 3, end: 5 }, 'onexwo'],
    ['before it', { start: 2, end: 4 }, 'onxtwo'],
  ])('goes where new text replaces it with words %s', async (_name, range, words) => {
    const { model } = await opened(String.raw`one\uc0\u8232 two`);
    const document = await model.documents.promises.text('A');
    await replaceRange(model.project, document, 0, range, 'x');
    const [paragraph] = readParagraphs(model.project, document);
    expect(paragraph!.text.map(({ text }) => text).join('')).toBe(words);
  });
});
