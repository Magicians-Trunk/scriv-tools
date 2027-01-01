import { describe, expect, it } from 'vite-plus/test';
import * as path from 'node:path';
import { BULLET, footnote, LIST, listItem, PLAIN } from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import { readParagraphs } from './edit-pieces.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { addMissingStyles, addProjectStyle } from '../compile/format-manage.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { retypedParagraphs } from './paragraph-retype.ts';
import { latin1Text } from '../project/files.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { opened, held } from '../../test/paragraph-project.ts';

/** Saves paragraphs as they now stand, and reads them back. */
async function saved(project: Project, after: WrittenParagraph[]) {
  const { documents } = await readForEditing(project);
  const edits = paragraphEdits('A', await held(project), after);
  await saveProject(project, { documents: await applyEdits(project, documents.promises, edits) });
  return (await held(project)).map(({ paragraph: _paragraph, ...rest }) => rest);
}

const words = (read: WrittenParagraph[]) =>
  read.map(({ text }) => text.map((piece) => piece.text).join(''));

describe('edits from paragraphs as they stand', () => {
  it('makes none for what is the same, however its pieces are split', async () => {
    const project = await opened(String.raw`one \b two\b0  three\par four`);
    expect(paragraphEdits('A', await held(project), await held(project))).toEqual([]);
    const [first, second] = await held(project);
    const split = first!.text.flatMap((piece) =>
      Array.from(piece.text, (text) => ({ ...piece, text })),
    );
    expect(paragraphEdits('A', await held(project), [{ text: split }, second!])).toEqual([]);
  });

  it('changes only the characters that differ', async () => {
    const project = await opened('one words');
    const edits = paragraphEdits('A', await held(project), [{ text: [{ text: 'one word' }] }]);
    expect(edits.map(({ edit }) => edit)).toEqual([
      { kind: 'replace', paragraph: 0, start: 8, end: 9, text: [] },
    ]);
  });

  it('starts a numbered list from 1 where the item before it, with another number, is text now', async () => {
    const list = { ordered: true, level: 0 };
    const [one, two] = [{ text: [{ text: 'one' }] }, { text: [{ text: 'two' }], list }];
    const project = await opened(String.raw`one\par two`);
    await saved(project, [{ ...one, list: { ...list, start: 2 } }, two]);
    const [, last] = await saved(project, [one, two]);
    expect(last!.list).toEqual(list);
  });

  it('sets and takes off bold and italics on part of a paragraph', async () => {
    const project = await opened('one words');
    const marked = await saved(project, [
      { text: [{ text: 'one ' }, { text: 'wo', bold: true, italic: true }, { text: 'rds' }] },
    ]);
    expect(marked[0]!.text.find(({ text }) => text === 'wo')).toMatchObject({
      bold: true,
      italic: true,
    });
    const plain = await saved(project, [{ text: [{ text: 'one words' }] }]);
    expect(plain[0]!.text.some(({ bold, italic }) => bold || italic)).toBe(false);
  });

  it('adds and takes off a character style', async () => {
    const project = await opened('one words');
    addMissingStyles(project, ['Code Span'], styleRoles(project));
    const look = { style: 'Code Span' };
    const styled = await saved(project, [{ text: [{ text: 'one ' }, { text: 'words', ...look }] }]);
    expect(styled[0]!.text.at(-1)).toEqual({ text: 'words', style: 'Code Span' });
    const plain = await saved(project, [{ text: [{ text: 'one words' }] }]);
    expect(plain[0]!.text.some(({ style }) => style)).toBe(false);
  });

  it('adds and takes off a link', async () => {
    const project = await opened('one words');
    const link = { kind: 'address' as const, address: 'https://example.com/' };
    const withLink = await saved(project, [{ text: [{ text: 'one ' }, { text: 'words', link }] }]);
    expect(withLink[0]!.text.at(-1)).toEqual({ text: 'words', link });
    const plain = await saved(project, [{ text: [{ text: 'one words' }] }]);
    expect(plain[0]!.text.some(({ link: linked }) => linked)).toBe(false);
  });

  it('lines paragraphs up by their words, adding and removing around those that stay', async () => {
    const project = await opened(String.raw`one\par two\par three`);
    const result = await saved(project, [
      { text: [{ text: 'new' }] },
      { text: [{ text: 'one' }] },
      { text: [{ text: 'three' }] },
      { text: [{ text: 'end' }] },
    ]);
    expect(words(result)).toEqual(['new', 'one', 'three', 'end']);
  });

  it('types into an empty paragraph, and keeps one that stays empty, in its style', async () => {
    const project = await opened(String.raw`one\par `);
    const style = styleRoles(project).headings[1]!;
    addMissingStyles(project, [style], styleRoles(project));
    const empty = await saved(project, [{ text: [{ text: 'one' }] }, { style, text: [] }]);
    expect(empty.at(-1)).toEqual({ style, text: [] });
    expect(paragraphEdits('A', await held(project), empty)).toEqual([]);
    const typed = await saved(project, [
      { text: [{ text: 'one' }] },
      { style, text: [{ text: 'now' }] },
    ]);
    expect(typed.at(-1)).toMatchObject({ style, text: [{ text: 'now' }] });
  });

  it('keeps a note in place, and takes one out', async () => {
    const text = `one${footnote('the note')} two`;
    const project = await opened(text);
    const [read] = await held(project);
    const edited = read!.text.map((piece) =>
      piece.text === ' two' ? { ...piece, text: ' three' } : piece,
    );
    const kept = await saved(project, [{ text: edited }]);
    expect(kept[0]!.text.find(({ note }) => note)).toMatchObject({ text: 'the note' });
    const gone = await saved(project, [{ text: [{ text: 'one three' }] }]);
    expect(gone[0]!.text.some(({ note }) => note)).toBe(false);
  });

  it('adds a note between words, and words after a note that ends a paragraph', async () => {
    const project = await opened('one two');
    const note = { text: 'the note', note: 'footnote' as const };
    const added = await saved(project, [{ text: [{ text: 'one' }, note, { text: ' two' }] }]);
    expect(words(added)).toEqual(['onethe note two']);
    const ending = await opened(`one${footnote('the note')}`);
    const [read] = await held(ending);
    const more = await saved(ending, [{ text: [...read!.text, { text: ' more' }] }]);
    expect(more[0]!.text.at(-1)).toMatchObject({ text: ' more' });
    const between = await opened(`one${footnote('the note')} two`);
    const [pieces] = await held(between);
    const [start, kept, end] = pieces!.text;
    const typed = await saved(between, [{ text: [start!, kept!, { text: 'more' }, end!] }]);
    expect(typed[0]!.text.map(({ text }) => text)).toEqual(['one', 'the note', 'more two']);
  });

  it('stops on a note moved to another paragraph, when nothing says what it holds', async () => {
    const [from, to] = await held(await opened(`one${footnote('the note')}\\par two`));
    const [one, note] = from!.text;
    const moved = [{ text: [one!] }, { text: [...to!.text, note!] }];
    expect(() => paragraphEdits('A', [from!, to!], moved)).toThrow(
      'The change moves a footnote or annotation to another paragraph.',
    );
  });

  it('makes a list item of a new paragraph', async () => {
    const project = await opened('one');
    const list = { ordered: true, level: 0 };
    const added = await saved(project, [
      { text: [{ text: 'one' }] },
      { text: [{ text: 'two' }], list },
    ]);
    expect(added[1]).toMatchObject({ list });
  });

  it('never leaves a link on words that were not in it', async () => {
    const project = await opened('one words');
    const link = { kind: 'address' as const, address: 'docs/configuration.md' };
    await saved(project, [
      { text: [{ text: 'Configuration', link }] },
      { text: [{ text: 'Next' }] },
    ]);
    const [first] = await saved(project, [{ text: [{ text: '## Documentation' }] }]);
    expect(first!.text).toEqual([{ text: '## Documentation' }]);
  });

  it('keeps a link on new words given it, and takes its words out of others', async () => {
    const project = await opened('one words');
    const link = { kind: 'address' as const, address: 'docs/a.md' };
    await saved(project, [
      { text: [{ text: 'See ' }, { text: 'one word', link }, { text: ' now' }] },
    ]);
    const [changed] = await saved(project, [
      { text: [{ text: 'See ' }, { text: 'one more word', link }, { text: ' now' }] },
    ]);
    expect(changed!.text[1]).toEqual({ text: 'one more word', link });
    const [plain] = await saved(project, [
      { text: [{ text: 'See [one more word](docs/a.md) now' }] },
    ]);
    expect(plain!.text).toEqual([{ text: 'See [one more word](docs/a.md) now' }]);
  });

  it('makes a link bold, whole', async () => {
    const project = await opened('one words');
    const link = { kind: 'address' as const, address: 'https://example.com/' };
    await saved(project, [{ text: [{ text: 'one ' }, { text: 'words', link }] }]);
    const strong = await saved(project, [
      { text: [{ text: 'one ' }, { text: 'words', link, bold: true }] },
    ]);
    expect(strong[0]!.text.at(-1)).toMatchObject({ text: 'words' });
  });

  it('makes text bold around what is not text', async () => {
    const project = await opened('one <$n> two');
    const [read] = await saved(project, [{ text: [{ text: 'one <$n> two', bold: true }] }]);
    expect(read!.text.at(-1)).toMatchObject({ text: ' two', bold: true });
  });

  it('starts new pieces from what their paragraph style sets', async () => {
    const project = await opened('one');
    const style = addProjectStyle(project, 'Loud', 'Para');
    style.format = readDocumentText(String.raw`{\rtf1\ansi \b\i Sample\b0\i0}`);
    await saved(project, [{ style: 'Loud', text: [{ text: 'one' }] }]);
    const link = { kind: 'address' as const, address: 'https://example.com/' };
    const after = await saved(project, [
      { style: 'Loud', text: [{ text: 'one ' }, { text: 'two', link }] },
    ]);
    expect(words(after)).toEqual(['one two']);
  });

  it('says which text is a placeholder, when asked', async () => {
    const project = await opened('one <$n> two');
    const { documents } = await readForEditing(project);
    const read = readParagraphs(project, await documents.promises.text('A'), {
      placeholders: true,
    });
    expect(read[0]!.text.find(({ placeholder }) => placeholder)).toMatchObject({ text: '<$n>' });
    expect((await held(project))[0]!.text.some(({ placeholder }) => placeholder)).toBe(false);
  });

  it('changes a paragraph style and a list', async () => {
    const project = await opened('one');
    addMissingStyles(project, ['Block Quote'], styleRoles(project));
    const text = [{ text: 'one' }];
    expect((await saved(project, [{ style: 'Block Quote', text }]))[0]!.style).toBe('Block Quote');
    const list = { ordered: false, level: 0 };
    expect((await saved(project, [{ text, list }]))[0]).toMatchObject({ list });
    expect((await saved(project, [{ text }]))[0]).toEqual({ text });
  });

  it('writes a retyped sentence as one run, and names its list only where the source did', async () => {
    const marker = `{\\listtext\t${BULLET}\t}`;
    const item = String.raw`\b Code\b0  - docblocks.`;
    const text = `${LIST}${listItem(1, 0, BULLET, item)}${marker}two\\\n${PLAIN}`;
    const project = await opened(text);
    const file = path.join(project.dir, 'Files', 'Data', 'A', 'content.rtf');
    const before = latin1Text(await project.files.promises.readFile(file));
    const [first, second] = await held(project);
    const sentence = ' - every exported function says what it does, with an example.';
    const retyped = { ...first!, text: [first!.text[0]!, { text: sentence }] };
    await saved(project, [retyped, { ...second!, text: [{ text: 'two more' }] }]);
    const runs = (await (await readForEditing(project)).documents.promises.text('A')).paragraphs[0]!
      .content;
    expect(runs.map((run) => run.kind === 'text' && run.text)).toEqual(['Code', sentence]);
    // Only the words change: the second item still names no list, as its source did not.
    const rtf = latin1Text(await project.files.promises.readFile(file));
    expect(rtf).toBe(before.replace(' - docblocks.', sentence).replace('two\\', 'two more\\'));
    expect(rtf.slice(rtf.indexOf(LIST)).match(/\\ls1/g)).toHaveLength(1);
  });
});

describe('paragraphs retyped as lines', () => {
  it('types into an empty paragraph as plain text, and adds an empty line as none', () => {
    const after = retypedParagraphs([{ style: 'Aside', text: [] }], ['typed']);
    expect(after).toEqual([{ style: 'Aside', text: [{ text: 'typed' }] }]);
    expect(retypedParagraphs([], [''])).toEqual([{ text: [] }]);
  });

  it('restyles a paragraph as a heading with its level', () => {
    const before = [{ paragraph: 0, text: [{ text: 'h' }] }];
    const [edit] = paragraphEdits('A', before, [
      { style: 'Heading 1', level: 1, text: [{ text: 'h' }] },
    ]);
    expect(edit?.edit).toEqual({
      kind: 'style',
      paragraph: 0,
      style: 'Heading 1',
      level: 1,
      list: null,
    });
  });

  it('adds a heading with its level', () => {
    const [edit] = paragraphEdits(
      'A',
      [],
      [{ style: 'Heading 2', level: 2, text: [{ text: 'h' }] }],
    );
    expect(edit?.edit).toMatchObject({
      kind: 'insert',
      paragraphs: [{ style: 'Heading 2', level: 2 }],
    });
  });
});
