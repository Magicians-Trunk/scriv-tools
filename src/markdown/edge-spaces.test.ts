import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { PARA, PLAIN, footnote, table } from '../../test/rtf-builder.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems, readItems, shownParagraphs } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleRoles } from './style-mapping.ts';

const roles = styleRoles({ styles: [] });

const cell = (column: number, ...text: WrittenParagraph['text']): WrittenParagraph => ({
  text,
  cell: { table: 0, row: Math.floor(column / 2), column: column % 2, part: 0 },
});

/** A table of two rows by two, with these words in its cells, and a paragraph after it. */
const tabled = (...words: string[]): WrittenParagraph[] => [
  ...words.map((text, at) => cell(at, ...(text === '' ? [] : [{ text }]))),
  { text: [{ text: 'after' }] },
];

const edited = (paragraphs: WrittenParagraph[], change: (markdown: string) => string) =>
  markdownParagraphs(
    readMarkdown(change(paragraphsMarkdown(paragraphs, roles))),
    paragraphs,
    roles,
  );

const wordsOf = (paragraphs: WrittenParagraph[]) =>
  paragraphs.map(({ text }) => text.map((piece) => piece.text).join(''));

describe('the spaces at the edges of a table cell', () => {
  it('stay, and leave the cell the paragraph it was, when another paragraph changes', () => {
    const paragraphs = tabled(' a', 'b  ', '\tc d ', '  ');
    const after = edited(paragraphs, (markdown) => markdown.replace('after', 'later'));
    expect(wordsOf(after)).toEqual([' a', 'b  ', '\tc d ', '  ', 'later']);
    expect(paragraphs.slice(0, 4).every((each, at) => after[at] === each)).toBe(true);
  });

  it('stay at each side whose word stays, and go from a side whose word changed', () => {
    const after = edited(tabled(' one two ', ' three four ', ' five six ', 'x'), (markdown) =>
      markdown.replace('two', '2').replace('three', '3').replace('five six', '5 6'),
    );
    expect(wordsOf(after)).toEqual([' one 2', '3 four ', '5 6', 'x', 'after']);
  });

  it('keep their look, beside bold words and a link', () => {
    const paragraphs = [
      cell(0, { text: 'a ', bold: true }),
      cell(1, { text: ' bold', italic: true }),
      cell(
        2,
        { text: ' see ' },
        { text: 'here', link: { kind: 'address', address: 'https://example.org' } },
        { text: ' ' },
      ),
      cell(3, { text: 'x' }),
      { text: [{ text: 'after' }] },
    ];
    const after = edited(paragraphs, (markdown) => markdown.replace('| x', '| y'));
    expect(after.slice(0, 3)).toEqual(paragraphs.slice(0, 3));
  });

  it('are none in a new cell, and in one that was a paragraph', () => {
    const after = edited([{ text: [{ text: ' one ' }] }], () => '| one | two |\n| --- | --- |\n');
    expect(wordsOf(after)).toEqual(['one', 'two']);
  });
});

/** An item's paragraphs after an import of its exported Markdown, changed by hand, and its edits. */
async function imported(text: string, change: (markdown: string) => string) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  const project = await openInMemory(dir, files);
  const items = [findItem(indexBinder(project.binder), 'A')];
  const form = { roles: styleRoles(project) };
  const { markdown } = await exportItems(await readForEditing(project), items, form);
  const model = await readForEditing(project);
  const taken = await importItems(model, items, { file: 'a.md', content: change(markdown) }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  const [read] = await readItems(await readForEditing(project), items);
  return { edits: taken.edits, words: wordsOf(shownParagraphs(read!.read, form.roles)) };
}

/** What an editor that trims each line does as it saves. */
const trimmed = (markdown: string) => markdown.replace(/[ \t]+$/gm, '');

/** Paragraphs after an import of their Markdown as a file, changed by hand. */
const ofFile = (paragraphs: WrittenParagraph[], change: (markdown: string) => string) =>
  markdownParagraphs(
    readMarkdown(change(paragraphsMarkdown(paragraphs, CODED))),
    paragraphs,
    CODED,
    undefined,
    undefined,
    { keepsLineEnds: true },
  );

const CODED = { ...roles, code: 'C' };

const plain = (text: string): WrittenParagraph => ({ text: [{ text }] });

const code = (text: string): WrittenParagraph => ({ text: [{ text }], style: 'C' });

const noted = (words: string, ...notes: string[]): WrittenParagraph => ({
  text: [{ text: words }, ...notes.map((text) => ({ text, note: 'footnote' as const }))],
});

/** What a person does who types stray spaces after the first line. */
const strayTyped = (markdown: string) => markdown.replace('one two', 'one two   ');

/** What a person does who types stray spaces after a footnote. */
const strayNoted = (markdown: string) => markdown.replace(': note text', ': note text   ');

describe('the spaces at a line’s end in an import of an exported file', () => {
  it('stay in the project where an editor trimmed them', async () => {
    const text = `${PLAIN}one two  ${PARA}${PLAIN}three${PARA}${PLAIN}four `;
    expect((await imported(text, trimmed)).edits).toEqual([]);
  });

  it('come in at no line where a person typed them', async () => {
    const text = `${PLAIN}one two${PARA}${PLAIN}three `;
    expect((await imported(text, strayTyped)).edits).toEqual([]);
  });

  it('come in at no line that ends in a mark', () => {
    const paragraphs: WrittenParagraph[] = [{ text: [{ text: 'one', bold: true }] }];
    const file = { keepsLineEnds: true };
    const read = readMarkdown('**one**  \n');
    expect(markdownParagraphs(read, paragraphs, roles, undefined, undefined, file)).toEqual(
      paragraphs,
    );
  });

  it('stay where a paragraph changed but its last word did not, and go with a last word', async () => {
    const text = `${PLAIN}one two  ${PARA}${PLAIN}three four ${PARA}${PLAIN}five`;
    const { words } = await imported(text, (markdown) =>
      trimmed(markdown).replace('one', '1').replace('four', '4   ').replace('five', '5\n\nsix  '),
    );
    expect(words).toEqual(['1 two  ', 'three 4', '5', 'six']);
  });

  it('stay as they are beside a line break, which stays one', async () => {
    const text = `${PLAIN}one\\uc0\\u8232 two ${PARA}${PLAIN}three`;
    expect((await imported(text, (markdown) => markdown)).edits).toEqual([]);
    const { words } = await imported(text, (markdown) => markdown.replace('three', '3 '));
    expect(words).toEqual(['one\u2028two ', '3']);
  });

  it('stay in a cell of an imported table', async () => {
    const grid = table([[{ text: 'a ' }, { text: ' b' }]]);
    const { words } = await imported(`${grid}${PLAIN}after`, (markdown) =>
      markdown.replace('after', 'later'),
    );
    expect(words).toEqual(['a ', ' b', 'later']);
  });

  it('stay at the end of a footnote’s text where an editor trimmed them', async () => {
    const text = `${PLAIN}one${footnote('note text ')} two${PARA}${PLAIN}three`;
    expect((await imported(text, trimmed)).edits).toEqual([]);
  });

  it('come in at the end of no footnote where a person typed them', async () => {
    const text = `${PLAIN}one${footnote('note text')} two${PARA}${PLAIN}three`;
    expect((await imported(text, strayNoted)).edits).toEqual([]);
  });

  it('follow each footnote of a paragraph by its words, and go with its last word', () => {
    const paragraphs = [
      noted('one', 'first ', 'second  ', ' '),
      noted('two', 'third '),
      plain('z'),
    ];
    const after = ofFile(paragraphs, (markdown) =>
      trimmed(markdown)
        .replace('[^1]', '')
        .replace('third', '3rd')
        .replace('z', 'z[^9]\n\n[^9]: new '),
    );
    expect(after.map(({ text }) => text.slice(1).map((piece) => piece.text))).toEqual([
      ['second  ', ' '],
      ['3rd'],
      ['new'],
    ]);
  });

  it('stay in the link that ends a footnote', () => {
    const paragraphs = [noted('one', 'see ')];
    const [after] = ofFile(paragraphs, (markdown) =>
      markdown.replace(': see ', ': see [here ](https://example.org)'),
    );
    expect(after!.text[1]!.text).toBe('see here ');
  });

  it('stay in a paragraph that only moved, past another that moved too', () => {
    const swapped = ofFile([plain('a b '), plain('c'), plain('d e  ')], () => 'd e\n\nc\n\na b\n');
    expect(wordsOf(swapped)).toEqual(['d e  ', 'c', 'a b ']);
    const first = ofFile([plain('a b '), plain('c'), plain('d e  ')], () => 'd e\n\na b\n\nc\n');
    expect(wordsOf(first)).toEqual(['d e  ', 'a b ', 'c']);
  });

  it('go to one paragraph alone, where a person wrote its words twice', () => {
    const after = ofFile([plain('a '), plain('b')], () => 'c\n\nb\n\na\n\na\n');
    expect(wordsOf(after)).toEqual(['c', 'b', 'a ', 'a']);
  });

  it('stay in a code block that holds only a line of them', () => {
    const paragraphs = [plain('one'), code('  '), plain('two')];
    expect(ofFile(paragraphs, trimmed)).toEqual(paragraphs);
    const both = [code('  '), code('    ')];
    expect(ofFile(both, trimmed)).toEqual(both);
  });

  it('come in with no code block that a person added with nothing in it', () => {
    const after = ofFile([plain('one'), plain('two')], (markdown) =>
      markdown.replace('two', '```\n\n```\n\n2'),
    );
    expect(wordsOf(after)).toEqual(['one', '2']);
  });
});
