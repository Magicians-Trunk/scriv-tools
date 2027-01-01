import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { footnote, LIST, listItem, PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { compareDocument } from '../compare/document-compare.ts';
import { documentEdits, editGroups, makeEdits, reverseEdits } from './document-edits.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { readParagraphs } from './edit-pieces.ts';
import type { ReadParagraph } from './edit-pieces.ts';
import { opensAt } from './edit-markers.ts';
import { stretchOf, wholeStretch } from './edit-stretch.ts';
import { makeEach } from './editable.ts';
import type { DocumentEdit } from './editable.ts';
import { plainText } from '../compare/text-compare.ts';
import type { DocumentText } from '../document/document.ts';

async function versions(...texts: string[]) {
  const items = texts.map((text, at) => {
    const id = 'ABCD'[at]!;
    return { id, title: id, text, styles: [STYLES.heading, STYLES.codeSpan] };
  });
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  return { project, read: (id: string) => documents.promises.text(id) };
}

/** The edits from one text to another, once they have proved to give it. */
async function proved(was: string, now: string) {
  const { project, read } = await versions(was, now);
  const edits = await documentEdits(project, await read('A'), await read('B'));
  const made = await read('A');
  await makeEdits(project, made, edits);
  expect(compareDocument(project, made, await read('B')).changed).toBe(false);
  return { edits, words: readParagraphs(project, made).map(({ text }) => plainText(text)) };
}

const cell = (text: string) => ({ text });

const grid = (...rows: string[][]) => table(rows.map((row) => row.map(cell)));

const across = (a: string, b: string) => footnote(`${a}${PARA}${b}`);

const comment = (id: string, words: string) => ({
  id,
  color: [1, 0, 0],
  text: readDocumentText(`{\\rtf1\\ansi ${words}}`),
});

/** The words and the style of a paragraph, and whether it is a list item. */
const shown = ({ text, style, list }: ReadParagraph) => [
  plainText(text),
  style,
  list !== undefined,
];

describe('the edits between two versions', () => {
  it('says word changes as edits to the words, and restyles of text as such', async () => {
    expect((await proved('one two three', 'one 2 three')).edits.map(({ kind }) => kind)).toEqual([
      'replace',
    ]);
    const styled = await proved('one two', 'one <$Scr_Cs::1>two<!$Scr_Cs::1>');
    expect(styled.edits.map(({ kind }) => kind)).toEqual(['character']);
    expect(
      (await proved('one two', String.raw`one \b two\b0 `)).edits.map(({ kind }) => kind),
    ).toEqual(['look']);
  });

  it('makes none for the same', async () => {
    expect((await proved('one', 'one')).edits).toEqual([]);
  });

  it('adds and removes paragraphs together, and alone', async () => {
    expect((await proved(`one${PARA}two`, 'one')).edits.map(({ kind }) => kind)).toEqual([
      'remove',
    ]);
    expect((await proved('one', `one${PARA}two`)).edits.map(({ kind }) => kind)).toEqual([
      'paragraphs',
    ]);
    const swapped = await proved(
      `keep${PARA}alpha beta${PARA}end`,
      `keep${PARA}gamma delta${PARA}end`,
    );
    expect(swapped.edits).toMatchObject([{ kind: 'paragraphs', first: 1, count: 1 }]);
  });

  it('changes a table by its words, and its shape only as a whole', async () => {
    const words = await proved(
      `${grid(['a', 'b'], ['c', 'd'])}after`,
      `${grid(['a', 'x'], ['c', 'd'])}after`,
    );
    expect(words.edits.map(({ kind }) => kind)).toEqual(['paragraphs']);
    const grown = await proved(
      `before${PARA}${grid(['a', 'b'])}after`,
      `before${PARA}${grid(['a', 'b'], ['c', 'd'])}after`,
    );
    expect(grown.edits).toMatchObject([{ kind: 'paragraphs', first: 1 }]);
    await proved(`${grid(['a', 'b'])}after`, 'after');
    await proved('after', `${grid(['a', 'b'])}after`);
    await proved(`text${PARA}new${PARA}more`, `text${PARA}${grid(['a'])}new words${PARA}more`);
  });

  it('keeps whole a note across paragraphs', async () => {
    const changed = await proved(
      `one${across('a note', 'goes on')} two`,
      `one${across('a note', 'went on')} two`,
    );
    expect(changed.edits.length).toBeGreaterThan(0);
    await proved(`one${across('a', 'b')} two`, 'one two');
    await proved('one two', `one${across('a', 'b')} two`);
    await proved(
      `first${PARA}one${across('a', 'b')} two`,
      `first${PARA}gone${across('a', 'b')} two`,
    );
  });

  it('will not put a stretch inside a note across paragraphs', async () => {
    const { project, read } = await versions(`one${across('a', 'b')} two`);
    const document = await read('A');
    const stretch = stretchOf(document, 0, 1, new Map());
    const edit: DocumentEdit = { kind: 'paragraphs', first: 1, count: 0, stretch };
    await expect(makeEdits(project, document, [edit])).rejects.toThrow('changes only as a whole');
  });

  it('brings lists and styles from the other document, under its own numbers', async () => {
    const list = `${LIST}${listItem(1, 0, '•', 'one')}${listItem(1, 0, '•', 'two')}${PLAIN}`;
    await proved('plain', `plain${PARA}${list}after`);
    await proved(`${list}after`, `${list}more${PARA}after`);
    const { project, read } = await versions('text', '<$Scr_Ps::0>head<!$Scr_Ps::0>');
    const document = await read('A');
    const held = stretchOf(await read('B'), 0, 1, new Map());
    document.styleIds = [];
    await makeEdits(project, document, [{ kind: 'paragraphs', first: 0, count: 1, stretch: held }]);
    expect(document.styleIds).toEqual([STYLES.heading]);
  });

  it('puts a whole document after another, with its list and its style', async () => {
    const list = `${LIST}${listItem(1, 0, '•', 'item')}${PLAIN}`;
    const { project, read } = await versions(
      'text',
      `<$Scr_Ps::0>head<!$Scr_Ps::0>${PARA}${list}end`,
    );
    const document = await read('A');
    const stretch = wholeStretch(await read('B'));
    await makeEdits(project, document, [{ kind: 'paragraphs', first: 1, count: 0, stretch }]);
    const [first, ...added] = readParagraphs(project, document);
    expect(plainText(first!.text)).toBe('text');
    expect(added.map(shown)).toEqual(readParagraphs(project, await read('B')).map(shown));
    expect(added.map(shown)).toContainEqual(['item', undefined, true]);
  });

  it('carries a heading open across paragraphs into what it is put in', async () => {
    const { project, read } = await versions('text', `<$Scr_H::1>one${PARA}two<!$Scr_H::1>`);
    const document = await read('A');
    const stretch = stretchOf(await read('B'), 1, 1, new Map());
    await makeEdits(project, document, [{ kind: 'paragraphs', first: 0, count: 1, stretch }]);
    expect(readParagraphs(project, document).map(({ text }) => plainText(text))).toEqual(['two']);
  });

  it('puts a stretch the same given what is open where each paragraph starts', async () => {
    const { project, read } = await versions(`<$Scr_Ps::0>one${PARA}two<!$Scr_Ps::0>`, 'text');
    const stretch = stretchOf(await read('B'), 0, 1, new Map());
    const edit: DocumentEdit = { kind: 'paragraphs', first: 1, count: 1, stretch };
    const alone = await read('A');
    await makeEdits(project, alone, [edit]);
    const given = await read('A');
    const opens = opensAt(given);
    await makeEach(project, given, [edit], undefined, (paragraph) => opens[paragraph]!);
    expect(compareDocument(project, given, alone).changed).toBe(false);
    expect(readParagraphs(project, given).map(({ text }) => plainText(text))).toEqual([
      'one',
      'text',
    ]);
  });

  it('leaves a list its document never defined as no list', async () => {
    const list = `${LIST}${listItem(1, 0, '•', 'one')}${PLAIN}`;
    const { project, read } = await versions('text', list);
    const source = await read('B');
    source.lists = [];
    const document = await read('A');
    const stretch = stretchOf(source, 0, 1, new Map());
    const lists = structuredClone(document.lists);
    await makeEdits(project, document, [{ kind: 'paragraphs', first: 0, count: 1, stretch }]);
    expect(document.lists).toEqual(lists);
  });

  it('stops on putting paragraphs inside a table', async () => {
    const { project, read } = await versions(table([[cell('a'), cell('b')]]));
    const stretch = stretchOf(await read('A'), 0, 1, new Map());
    const edit = { kind: 'paragraphs', first: 1, count: 0, stretch } as const;
    await expect(makeEdits(project, await read('A'), [edit])).rejects.toThrow('Part of a table');
  });

  it('says a comment that came, changed and went', async () => {
    const { project, read } = await versions('text');
    const was = { ...(await read('A')), comments: [comment('X', 'gone'), comment('Y', 'old')] };
    const now = { ...(await read('A')), comments: [comment('Y', 'new'), comment('Z', 'came')] };
    const edits = await documentEdits(project, was, now);
    expect(edits.map((edit) => edit.kind === 'comment' && edit.id)).toEqual(['X', 'Y', 'Z']);
    const made = structuredClone(was);
    await makeEdits(project, made, edits);
    expect(compareDocument(project, made, now).changed).toBe(false);
  });
});

describe('taking back part of a change', () => {
  it('undoes one edit and keeps the rest, in the document as the change left it', async () => {
    const { project, read } = await versions(
      `one two${PARA}three four${PARA}five`,
      `ONE two${PARA}three FOUR${PARA}five`,
    );
    const edits = await documentEdits(project, await read('A'), await read('B'));
    expect(edits).toHaveLength(2);
    const back = await reverseEdits(project, await read('A'), edits, [edits[1]!]);
    const made = await read('B');
    await makeEdits(project, made, back);
    expect(readParagraphs(project, made).map(({ text }) => plainText(text))).toEqual([
      'ONE two',
      'three four',
      'five',
    ]);
  });
});

/** Each paragraph's words. */
const words = (project: Awaited<ReturnType<typeof versions>>['project'], document: DocumentText) =>
  readParagraphs(project, document).map(({ text }) => plainText(text));

describe('the edits between two versions, by the lines they change', () => {
  it("names the comparison's lines each group changes, and any of them is made without the rest", async () => {
    const { project, read } = await versions(
      `one${PARA}two${PARA}three${PARA}four`,
      `one${PARA}two too${PARA}three${PARA}new${PARA}more${PARA}four`,
    );
    const [was, now] = [await read('A'), await read('B')];
    const groups = await editGroups(project, was, now);
    const { lines } = compareDocument(project, was, now);
    expect(
      groups.map((group) => ('from' in group ? [group.from, group.to] : group.comment)),
    ).toEqual([
      [1, 2],
      [3, 5],
    ]);
    expect(
      groups.flatMap((group) =>
        'from' in group ? lines.slice(group.from, group.to).map(({ kind }) => kind) : [],
      ),
    ).toEqual(['changed', 'added', 'added']);
    const second = await read('A');
    await makeEdits(project, second, groups[1]!.edits);
    expect(words(project, second)).toEqual(['one', 'two', 'three', 'new', 'more', 'four']);
    const first = await read('A');
    await makeEdits(project, first, groups[0]!.edits);
    expect(words(project, first)).toEqual(['one', 'two too', 'three', 'four']);
  });

  it('gives each comment that changed a group of its own, after the lines', async () => {
    const { project, read } = await versions('one');
    const was = { ...(await read('A')), comments: [comment('X', 'gone')] };
    const now = { ...(await read('A')), comments: [comment('Z', 'came')] };
    expect(
      (await editGroups(project, was, now)).map((group) =>
        'comment' in group ? group.comment : group.from,
      ),
    ).toEqual(['X', 'Z']);
  });
});
