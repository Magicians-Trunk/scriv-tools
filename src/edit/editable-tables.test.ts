import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { reread } from '../../test/editable-project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { annotation, footnote, PARA, preserved, table } from '../../test/rtf-builder.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { compileModel, compileWithImages } from '../compile/compile.ts';
import { projectDocuments } from '../document/document.ts';
import { insertParagraphs, removeParagraphs } from './edit.ts';
import { readParagraphs } from './edit-pieces.ts';
import { replaceNoteText } from './edit-text.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { ItemEdit } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { markupText } from '../rtf/markup.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { findItems } from '../binder/selector.ts';

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000004000000060806000000', 'hex');

/** Another picture, of another size. */
const OTHER_PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000008000000060806000000', 'hex');

/** A picture file, shot.png, in a made-up folder beside each project. */
const PICTURE_FILE = path.join(path.sep, 'memory', 'one', 'shot.png');

/** Another picture file of the same name, in another folder beside each project. */
const OTHER_PICTURE_FILE = path.join(path.sep, 'memory', 'two', 'shot.png');

const GRID = table([
  [{ text: 'head' }, { text: 'more' }],
  [{ text: 'left' }, { text: 'right' }],
]);

/**
 * A project in memory whose item A holds `text`, read to edit, with the picture files
 * {@link PICTURE_FILE} and {@link OTHER_PICTURE_FILE} beside it.
 */
async function opened(text: string, options: Partial<FixtureOptions> = {}) {
  const { dir, files } = fixtureFiles({ ...options, items: [{ id: 'A', title: 'A', text }] });
  await files.writeAll([[PICTURE_FILE, PNG]]);
  await files.writeAll([[OTHER_PICTURE_FILE, OTHER_PNG]]);
  const model = await reread(dir, files);
  const found = [findItem(indexBinder(model.project.binder), 'A')];
  return { dir, files, model, found, ...(await typedForms(model, found)) };
}

/** Item A's own Markdown, its words and notes, without the comments a form puts round them. */
const ownMarkdown = (form: string) =>
  form.replace(/^<!-- item A -->\n\n/, '').replace(/<!-- compiled A: [^>]*-->\n\n?/, '');

/** The edits a change to item A's own Markdown comes to. */
async function markdownChanged(text: string, change: (markdown: string) => string) {
  const forms = await opened(text);
  return { ...forms, made: await forms.itemEdits('A', change(ownMarkdown(forms.markdown))) };
}

/** Saves edits, which nothing stops, and gives the document's paragraphs after them. */
async function saved(
  dir: string,
  files: MemoryFiles,
  made: { edits: ItemEdit[]; problems: string[]; refused: unknown[] },
) {
  expect({ problems: made.problems, refused: made.refused }).toEqual({ problems: [], refused: [] });
  const model = await reread(dir, files);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, made.edits),
  });
  const after = await reread(dir, files);
  const paragraphs = readParagraphs(after.project, await after.documents.promises.text('A'));
  return {
    dir,
    files,
    paragraphs,
    words: paragraphs.map(({ text: t }) => t.map((p) => p.text).join('')),
  };
}

/** Saves what a change to item A's Markdown comes to. */
async function edited(text: string, change: (markdown: string) => string) {
  const { dir, files, made } = await markdownChanged(text, change);
  return await saved(dir, files, made);
}

/** Gives item A these paragraphs, from those its structured form shows. */
async function restructured(
  text: string,
  change: (paragraphs: WrittenParagraph[]) => WrittenParagraph[],
) {
  const forms = await opened(text);
  const paragraphs = change(structuredClone(forms.structured[0]!.paragraphs));
  return { ...forms, made: await forms.paragraphEdits([{ item: 'A', paragraphs }]) };
}

const linked = (file: string) => `\\{$SCRImageLink[w:1;h:1]=${file}\\}`;

describe('tables in Markdown', () => {
  it('shows a table, and reads back with nothing changed', async () => {
    const { markdown, markdownEdits } = await opened(`before${PARA}${GRID}\\pard after`);
    expect(markdown).toContain('| head | more |');
    expect(markdown).toContain('| left | right |');
    expect(await markdownEdits(markdown)).toEqual({ edits: [], problems: [], refused: [] });
  });

  it('says where each paragraph is in the structured form', async () => {
    const { structured } = await opened(GRID);
    const cells = structured[0]!.paragraphs.flatMap(({ cell }) => (cell ? [cell] : []));
    expect(cells.at(-1)).toEqual({ table: 0, row: 1, column: 1, part: 0 });
  });

  it('counts tables apart', async () => {
    const { structured, markdown } = await opened(`${GRID}\\pard between${PARA}${GRID}`);
    const cells = structured[0]!.paragraphs.flatMap(({ cell }) => (cell ? [cell] : []));
    expect(new Set(cells.map(({ table: at }) => at)).size).toBe(2);
    expect(markdown.split('| head | more |')).toHaveLength(3);
  });

  it('changes a cell', async () => {
    const { words } = await edited(GRID, (text) => text.replace('right', 'changed'));
    expect(words).toContain('changed');
    expect(words).toContain('left');
  });

  it('keeps an empty cell in its place', async () => {
    const text = table([
      [{ text: 'a' }, { text: '' }],
      [{ text: 'b' }, { text: 'c' }],
    ]);
    expect((await edited(text, (markdown) => markdown.replace('| c |', '| d |'))).words).toContain(
      'd',
    );
  });

  it('shows and changes each paragraph of a cell', async () => {
    const text = table([[{ text: `one${PARA}two` }, { text: 'x' }]]);
    expect((await opened(text)).markdown).toContain('one<br>two');
    expect((await edited(text, (markdown) => markdown.replace('two', 'three'))).words).toContain(
      'three',
    );
  });

  it('adds after a table', async () => {
    const { words } = await edited(`${GRID}\\pard after`, (text) =>
      text.replace('after', 'after\n\nmore text'),
    );
    expect(words.at(-1)).toBe('more text');
  });

  // A paragraph style changes only the paragraph that it is on.
  it.each([
    ['takes a style', (text: string) => text.replace('after', '> after')],
    ['becomes a heading', (text: string) => text.replace('after', '# after')],
    ['is taken out', (text: string) => text.replace('after', '')],
  ])('keeps the end of the last row when the paragraph after the table %s', async (_, change) => {
    const { dir, files } = await edited(`${GRID}\\pard after`, change);
    const cells = (await projectDocuments(dir, files).promises.text('A')).paragraphs.filter(
      ({ end }) => end.kind !== 'paragraph' && end.kind !== 'document',
    );
    expect(cells.map(({ end: { kind, lastRow } }) => [kind, lastRow])).toEqual([
      ['cell', undefined],
      ['row', undefined],
      ['cell', undefined],
      ['row', true],
    ]);
  });

  it('takes out a whole table', async () => {
    const { words } = await edited(`before${PARA}${GRID}\\pard after`, (text) =>
      text.replace(/^\|.*\n/gm, ''),
    );
    expect(words.join()).not.toContain('head');
    expect(words).toContain('after');
  });

  it('takes out a table typed over with more paragraphs than one', async () => {
    const { paragraphs, words } = await edited(`before${PARA}${GRID}\\pard after`, (text) =>
      text.replace(/(^\|.*\n)+/m, 'one line\n\nanother line\n'),
    );
    expect(paragraphs.some(({ cell }) => cell)).toBe(false);
    expect(words).toEqual(['before', 'one line', 'another line', 'after']);
  });

  it('reads a whole table when a selection reaches into it', async () => {
    const { model, found } = await opened(`before${PARA}${GRID}`);
    const place = { item: found[0]!, first: 1, count: 1 };
    const { markdown } = await typedForms(model, found, [place]);
    expect(markdown).toContain('| left | right |');
  });

  it('adds plain text after a table outside it, in a document with nothing else', async () => {
    const { paragraphs, words } = await edited(GRID, (text) => `${text}\nnew text\n`);
    expect(words.at(-1)).toBe('new text');
    expect(paragraphs.at(-1)?.cell).toBeUndefined();
  });

  it('keeps a table whole', async () => {
    const { dir, files, model } = await opened(GRID);
    const document = await projectDocuments(dir, files).promises.text('A');
    expect(() => removeParagraphs(document, 0, 1)).toThrow(
      'An edit can remove a whole table, but not part of one.',
    );
    await expect(insertParagraphs(model.project, document, 1, [{ text: 'x' }])).rejects.toThrow(
      'inside a table',
    );
  });

  it('keeps the place of a merged cell, which the compile writes nothing of', async () => {
    const merged = table([
      [{ text: 'wide', merge: 'first' }, { merge: 'rest' }],
      [{ text: 'a' }, { text: 'b' }],
    ]);
    expect((await edited(merged, (text) => text.replace('| b |', '| c |'))).words).toContain('c');
  });

  it('ends a table at the text after it, with no word saying its last row', async () => {
    const open = GRID.replace('\\lastrow', '');
    const { structured } = await opened(`${open}\\pard between${PARA}${open}`);
    const cells = structured[0]!.paragraphs.flatMap(({ cell }) => (cell ? [cell] : []));
    expect(cells.at(-1)?.table).toBe(1);
  });

  it('leaves the compile as it was', async () => {
    const { model } = await opened(GRID);
    expect(await compileModel(model)).toContain('| left | right |');
  });
});

describe('reading with no compile', () => {
  const noLayout: Partial<FixtureOptions> = {
    compile: (settings) => {
      settings.formats = [];
    },
  };

  it('reads both forms of a project the compile stops on', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      format: (format) => {
        format.transformations!.outlineIndent!.state = 'On';
      },
    });
    const model = await readForEditing(await openInMemory(dir, files));
    const items = await findItems(model.project, model.documents.promises, { kind: 'id', id: 'A' });
    const { markdown, structured } = await typedForms(model, items);
    expect(markdown).toContain('one');
    expect(structured[0]?.paragraphs).toHaveLength(1);
  });

  it('reads a project with no compile format', async () => {
    const { dir, files } = fixtureFiles({
      ...noLayout,
      items: [{ id: 'A', title: 'A', text: 'one' }],
    });
    const project = await openInMemory(dir, files);
    project.styles = [];
    const model = await readForEditing(await openInMemory(dir, files));
    const items = await findItems(model.project, model.documents.promises, { kind: 'id', id: 'A' });
    expect((await typedForms(model, items)).markdown).toContain('one');
  });
});

/** Markdown with its first footnote left out. */
const remove = (markdown: string) => markdown.replace(/\[\^1\]:.*\n/, '').replace('[^1]', '');

const PICTURE = String.raw`{\*\shppict{\pict\picw1\pich1\jpegblip ffd8}}`;

describe('notes in Markdown', () => {
  const text = `one${footnote('note')} two`;

  it('removes a footnote and keeps the text around it', async () => {
    const { paragraphs, words } = await edited(text, (markdown) =>
      markdown.replace('[^1]', '').replace(/\[\^1\]:.*\n/, ''),
    );
    expect(paragraphs[0]?.text.some(({ note }) => note)).toBe(false);
    expect(words[0]).toBe('one two');
  });

  it('removes one footnote of two, and a change to the text beside it', async () => {
    const two = `a${footnote('first')} b${footnote('second')} c`;
    const { paragraphs } = await edited(two, (markdown) =>
      markdown.replace('[^1] b', ' changed').replace(/\[\^1\]:.*\n/, ''),
    );
    const pieces = paragraphs[0]!.text;
    expect(pieces.filter(({ note }) => note).map((piece) => piece.text)).toEqual(['second']);
    expect(
      pieces
        .filter(({ note }) => !note)
        .map((piece) => piece.text)
        .join(''),
    ).toContain('changed');
  });

  it('keeps apart what differs either side of a note taken out', async () => {
    const bold = (await edited(`\\b a\\b0 ${footnote('x')}b`, remove)).paragraphs[0]!.text;
    expect(bold.map(({ text: piece }) => piece)).toEqual(['a', 'b']);
    const both = (await edited(`${footnote('x')}${footnote('y')}b`, remove)).paragraphs[0]!.text;
    expect(both.map(({ text: piece }) => piece)).toEqual(['y', 'b']);
    const lines = (await edited(`a\\line ${footnote('x')}\\line b`, remove)).paragraphs[0]!.text;
    expect(lines.map(({ text: piece }) => piece).join('')).toContain('a');
  });

  it('keeps what a footnote holds when its words change', async () => {
    const formatted = `one${footnote('\\b strong\\b0  plain')} two`;
    const { dir, files } = await edited(formatted, (markdown) =>
      markdown.replace(' plain', ' changed'),
    );
    const [note] = (
      await projectDocuments(dir, files).promises.text('A')
    ).paragraphs[0]!.content.filter(({ kind }) => kind === 'footnote');
    const runs = note?.kind === 'footnote' ? note.content : [];
    expect(markupText(runs)).toBe('strong changed');
    expect(
      runs.some((run) => run.kind === 'text' && run.format.bold && run.text === 'strong'),
    ).toBe(true);
  });

  it("keeps an annotation's colour when the structured form changes its words", async () => {
    const { dir, files, model, made } = await restructured(
      `one${annotation('old words')} two`,
      ([first]) => [
        {
          ...first!,
          text: first!.text.map((piece) => (piece.note ? { ...piece, text: 'new words' } : piece)),
        },
      ],
    );
    const before = (await model.documents.promises.text('A')).paragraphs[0]!.content.find(
      ({ kind }) => kind === 'annotation',
    );
    await saved(dir, files, made);
    const after = (
      await projectDocuments(dir, files).promises.text('A')
    ).paragraphs[0]!.content.find(({ kind }) => kind === 'annotation');
    expect(after?.kind === 'annotation' && markupText(after.content)).toBe('new words');
    expect(after?.kind === 'annotation' && after.opening).toBe(
      before?.kind === 'annotation' && before.opening,
    );
  });

  it('stops on a change that cuts a link inside a note, and on a piece that is no note', async () => {
    const link = String.raw`{\field{\*\fldinst{HYPERLINK "https://a.example"}}{\fldrslt linked}}`;
    const { dir, files, model } = await opened(`one${footnote(`x ${link} y`)}`);
    const document = await projectDocuments(dir, files).promises.text('A');
    await expect(
      replaceNoteText(model.project, document, 0, 1, 'x linked z y'),
    ).resolves.toBeUndefined();
    const cut = await projectDocuments(dir, files).promises.text('A');
    await expect(replaceNoteText(model.project, cut, 0, 1, 'xed y')).rejects.toThrow(
      'partway through',
    );
    await expect(replaceNoteText(model.project, cut, 0, 0, 'a')).rejects.toThrow('not a note');
  });

  it('changes Preserve Formatting by its words, and replaces a picture as a whole', async () => {
    const { dir, files, made } = await restructured(
      `one${preserved('old')}${PICTURE}`,
      ([first]) => [
        {
          ...first!,
          text: first!.text.map((piece) => {
            if (piece.note === 'preserved') {
              return { ...piece, text: 'old2' };
            }
            return piece.note === 'picture' ? { ...piece, text: PICTURE_FILE } : piece;
          }),
        },
      ],
    );
    expect((await saved(dir, files, made)).paragraphs[0]?.text).toEqual([
      { text: 'one' },
      { text: 'old2', note: 'preserved' },
      { text: 'shot', note: 'picture' },
    ]);
  });

  it('changes a footnote in its place', async () => {
    const { paragraphs } = await edited(text, (markdown) =>
      markdown.replace(']: note', ']: other'),
    );
    expect(paragraphs[0]?.text.find(({ note }) => note)?.text).toBe('other');
    expect(paragraphs[0]?.text.at(-1)?.text).toBe(' two');
  });

  it('removes such a note in the structured form', async () => {
    const { dir, files, made } = await restructured(`one ${PICTURE} two`, ([first]) => [
      { ...first!, text: first!.text.filter(({ note }) => !note) },
    ]);
    expect((await saved(dir, files, made)).paragraphs[0]?.text).toEqual([{ text: 'one  two' }]);
  });

  it('moves a note by the text around it', async () => {
    const { paragraphs } = await edited(`a${footnote('x')} b`, (markdown) =>
      markdown.replace('a[^1] b', 'a b[^1]'),
    );
    expect(paragraphs[0]?.text.map(({ text: piece }) => piece)).toEqual(['a b', 'x']);
  });
});

describe('pictures in Markdown', () => {
  it('exports a linked image, and one picture used twice once', async () => {
    const link = linked(PICTURE_FILE);
    const { model } = await opened(link);
    expect(Buffer.from((await compileWithImages(model)).images[0]!.bytes).equals(PNG)).toBe(true);
    const twice = await opened(`${link} ${link}`);
    expect((await compileWithImages(twice.model)).images).toHaveLength(1);
  });

  it('stops on two different images of one name', async () => {
    const { model } = await opened(`${linked(PICTURE_FILE)} ${linked(OTHER_PICTURE_FILE)}`);
    await expect(() => compileWithImages(model)).rejects.toThrow(
      'two different images named shot.png in "A" (A). Give one of the two images another name',
    );
  });

  it('embeds a picture inside a paragraph', async () => {
    const { paragraphs } = await edited('one', (text) =>
      text.replace('one', `one ![a](${PICTURE_FILE})`),
    );
    expect(paragraphs[0]?.text.at(-1)).toMatchObject({ text: 'shot', note: 'picture' });
  });

  it('embeds a picture as a paragraph of its own, and exports it from a compile', async () => {
    const { dir, files } = await edited('one', (text) => `${text}\n![a](${PICTURE_FILE})\n`);
    const { text, images } = await compileWithImages(await reread(dir, files));
    expect(text).toContain('one\n![][shot]\n');
    expect(text).toContain('[shot]: shot.png');
    expect(images[0]?.file).toBe('shot.png');
    expect(Buffer.from(images[0]!.bytes).equals(PNG)).toBe(true);
  });
});
