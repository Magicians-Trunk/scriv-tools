/**
 * Words that Markdown writes plain, beside text that is bold, italic, underlined or struck through
 * on its own: they read back plain, in the font, size and paragraph settings of that text.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { ingestMarkdown } from '../markdown/ingest.ts';
import { readItems } from '../markdown/item-forms.ts';
import { blockEdits } from '../markdown/item-imports.ts';
import { markdownBlocks } from '../markdown/read-markdown.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { textBytes } from '../project/files.ts';
import { findItem, flatten, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readParagraphs } from './edit-pieces.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { DocumentEdit } from './editable.ts';

/** Each look that text can have on its own, and how RTF writes it. */
const LOOKS = [
  ['bold', String.raw`\b `],
  ['italic', String.raw`\i `],
  ['underline', String.raw`\ul `],
  ['strike', String.raw`\strike `],
] as const;

/** A project of these items, with no style for strong text or emphasis, saved and read again. */
async function project(items: ItemSpec[], folder: Record<string, string> = {}) {
  const { dir, files } = fixtureFiles({ items });
  for (const [name, text] of Object.entries(folder)) {
    await files.writeAll([[path.join(MEMORY_FOLDER, 'markdown', name), textBytes(text)]]);
  }
  const model = async () => readForEditing(await openInMemory(dir, files));
  /** Each paragraph of an item's text, as its pieces, with the font and size of its first. */
  const textOf = async (id: string) => {
    const { project: held, documents } = await model();
    const document = await documents.promises.text(id);
    return {
      pieces: readParagraphs(held, document).map(({ text }) => text),
      fonts: document.paragraphs.flatMap(({ content }) =>
        content.flatMap((node) =>
          node.kind === 'text' ? [[node.format.font?.name, node.format.size]] : [],
        ),
      ),
    };
  };
  return { model, textOf };
}

/** The text of item A once the edits are made, saved and read again. */
async function edited(text: string, ...edits: DocumentEdit[]) {
  const { model, textOf } = await project([{ id: 'A', text }]);
  const { project: held, documents } = await model();
  const made = edits.map((edit) => ({ item: 'A', edit }));
  await saveProject(held, { documents: await applyEdits(held, documents.promises, made) });
  return await textOf('A');
}

/** What an import of Markdown over an item refuses, and the item's text once it is saved. */
async function imported(item: Omit<ItemSpec, 'id'>, markdown: string) {
  const { model, textOf } = await project([{ id: 'A', ...item }]);
  const held = await model();
  const items = await readItems(held, [findItem(indexBinder(held.project.binder), 'A')]);
  const { blocks } = markdownBlocks(markdown);
  const roles = styleRoles(held.project);
  const { edits, refused } = await blockEdits(held, items, [{ item: 'A', blocks }], roles);
  const changed = await applyEdits(held.project, held.documents.promises, edits);
  await saveProject(held.project, { documents: changed });
  return { refused, pieces: (await textOf('A')).pieces };
}

describe('words written plain', () => {
  it.each(LOOKS)('stay plain in an empty item near text that is %s', async (look, rtf) => {
    const { model, textOf } = await project([
      { id: 'A', text: String.raw`\f1\fs30${rtf}Loud` },
      { id: 'B' },
    ]);
    expect((await textOf('A')).pieces).toEqual([[{ text: 'Loud', [look]: true }]]);
    const { project: held, documents } = await model();
    const insert = { kind: 'insert' as const, at: 0, paragraphs: [{ text: 'Plain' }] };
    const changed = await applyEdits(held, documents.promises, [{ item: 'B', edit: insert }]);
    await saveProject(held, { documents: changed });
    const { pieces, fonts } = await textOf('B');
    expect(pieces).toEqual([[{ text: 'Plain' }]]);
    expect(fonts).toEqual([['Menlo-Regular', 15]]);
  });

  it.each(LOOKS)('stay plain in a paragraph after one that starts %s', async (look, rtf) => {
    const insert = { kind: 'insert' as const, at: 1, paragraphs: [{ text: 'Plain' }] };
    const { pieces, fonts } = await edited(String.raw`\f1\fs30${rtf}Loud`, insert);
    expect(pieces).toEqual([[{ text: 'Loud', [look]: true }], [{ text: 'Plain' }]]);
    expect(fonts.at(-1)).toEqual(['Menlo-Regular', 15]);
  });

  it('stay plain in a list item after a bold one', async () => {
    const list = { level: 0, ordered: false };
    const { pieces } = await edited('Words', {
      kind: 'insert',
      at: 1,
      paragraphs: [{ text: [{ text: 'Loud', bold: true }], list }],
    });
    expect(pieces[1]).toEqual([{ text: 'Loud', bold: true }]);
    const { model, textOf } = await project([{ id: 'A', text: 'Words' }]);
    for (const text of [[{ text: 'Loud', bold: true as const }], [{ text: 'Plain' }]]) {
      const { project: held, documents } = await model();
      const at = (await textOf('A')).pieces.length;
      const edit = { kind: 'insert' as const, at, paragraphs: [{ text, list }] };
      const changed = await applyEdits(held, documents.promises, [{ item: 'A', edit }]);
      await saveProject(held, { documents: changed });
    }
    expect((await textOf('A')).pieces.slice(1)).toEqual([
      [{ text: 'Loud', bold: true }],
      [{ text: 'Plain' }],
    ]);
  });

  it('stay plain in a new table beside bold text, and in a new row under a bold cell', async () => {
    const { model, textOf } = await project([{ id: 'A', text: String.raw`\b Loud` }]);
    const make = async (edit: DocumentEdit) => {
      const { project: held, documents } = await model();
      const changed = await applyEdits(held, documents.promises, [{ item: 'A', edit }]);
      await saveProject(held, { documents: changed });
    };
    const head = { text: [{ text: 'Head', bold: true as const }] };
    await make({ kind: 'table', first: 1, count: 0, rows: [[[head], [{ text: 'Plain' }]]] });
    expect((await textOf('A')).pieces.slice(1)).toEqual([
      [{ text: 'Head', bold: true }],
      [{ text: 'Plain' }],
    ]);
    const rows = [
      [[1], [2]],
      [[{ text: 'Under' }], [{ text: 'Beside' }]],
    ];
    await make({ kind: 'table', first: 1, count: 2, rows });
    expect((await textOf('A')).pieces.slice(3)).toEqual([
      [{ text: 'Under' }],
      [{ text: 'Beside' }],
    ]);
  });

  it('stay plain where a paragraph leaves a style, and what is bold on its own stays bold', async () => {
    const styled = `<$Scr_Ps::0>Quiet {\\b Loud}<!$Scr_Ps::0>`;
    const { model, textOf } = await project([
      {
        id: 'A',
        text: `{\\b Start} here${PARA}${styled}`,
        styles: ['A56CAB97-8EEE-412D-ADA0-67BC5DF80823'],
      },
    ]);
    const { project: held, documents } = await model();
    const edit = { kind: 'style' as const, paragraph: 1 };
    const changed = await applyEdits(held, documents.promises, [{ item: 'A', edit }]);
    await saveProject(held, { documents: changed });
    expect((await textOf('A')).pieces[1]).toEqual([
      { text: 'Quiet ' },
      { text: 'Loud', bold: true },
    ]);
  });

  it('stay plain in each file of an ingest after one that starts in bold', async () => {
    const { model } = await project([], {
      'a.md': '**Loud** words.\n',
      'b.md': 'Plain.\n',
      'c.md': 'Also *quiet*.\n',
    });
    const { project: held, documents } = await model();
    const draft = findItem(indexBinder(held.binder), 'DRAFT');
    // An editor's documents give one copy of each text, with the edits before in it.
    const texts = new Map<string, ReturnType<typeof documents.promises.text>>();
    const text: typeof documents.promises.text = (id, part) => {
      const read = texts.get(`${part}/${id}`) ?? documents.promises.text(id, part);
      texts.set(`${part}/${id}`, read);
      return read;
    };
    const source = path.join(MEMORY_FOLDER, 'markdown');
    const { edits, problems } = await ingestMarkdown(
      { project: held, documents },
      draft,
      source,
      styleRoles(held),
    );
    expect(problems).toEqual([]);
    const changed = await applyEdits(held, { text }, edits);
    const read = flatten(draft.children).map(({ id }) =>
      readParagraphs(held, changed.get(id)!.content).map((paragraph) => paragraph.text),
    );
    const emphasis = held.styles.some(({ name }) => name === 'Emphasis');
    expect(read[1]).toEqual([[{ text: 'Plain.' }]]);
    expect(read[2]![0]![0]).toEqual({ text: 'Also ' });
    expect(emphasis).toBe(false);
  });

  it('come back plain from the Markdown of an item whose first words are bold', async () => {
    const { refused, pieces } = await imported(
      { text: String.raw`{\b Loud} words` },
      '**Loud** words\n\nTyped plain.\n',
    );
    expect(refused).toEqual([]);
    expect(pieces).toEqual([
      [{ text: 'Loud', bold: true }, { text: ' words' }],
      [{ text: 'Typed plain.' }],
    ]);
  });
});

/** Text in the first of an item's styles, which is the style for code spans. */
const code = (text: string) => `<$Scr_Cs::0>${text}<!$Scr_Cs::0>`;

describe('plain Markdown over text in other looks', () => {
  it.each([
    [
      'nearly the same words, one in a code span before',
      String.raw`{\b Fix} each fault in the ${code('seed')} in The Shelf.`,
      'Each fault in the seed in The Shelf.\n',
      ['Each fault in the seed in The Shelf.'],
    ],
    [
      'the words of a code span after italic text',
      String.raw`{\i the}${PARA}${code('fix')}`,
      'fix\n',
      ['fix'],
    ],
    [
      'a list item over bold text beside bold text',
      String.raw`${code('copy')} {\b Shelf}${PARA}{\b fault}`,
      '* open\n',
      ['open'],
    ],
  ])('takes %s, and leaves no look behind', async (_words, text, markdown, plain) => {
    const { refused, pieces } = await imported({ text, styles: [STYLES.codeSpan] }, markdown);
    expect(refused).toEqual([]);
    expect(pieces.map((each) => each.map(({ text: words }) => words).join(''))).toEqual(plain);
    expect(pieces.flat().filter((piece) => Object.keys(piece).length > 1)).toEqual([]);
  });
});

describe('words typed at the end of bold words', () => {
  it('stay bold', async () => {
    const typed = { kind: 'replace' as const, paragraph: 0, start: 4, end: 4, text: 'er' };
    expect((await edited(String.raw`\b Loud`, typed)).pieces).toEqual([
      [{ text: 'Louder', bold: true }],
    ]);
  });

  it('stay bold in a new paragraph that says so', async () => {
    const paragraphs = [{ text: [{ text: 'On', bold: true as const }] }];
    expect(
      (await edited(String.raw`\b Loud`, { kind: 'insert', at: 1, paragraphs })).pieces,
    ).toEqual([[{ text: 'Loud', bold: true }], [{ text: 'On', bold: true }]]);
  });
});
