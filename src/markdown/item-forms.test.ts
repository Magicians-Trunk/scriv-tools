import { describe, expect, it } from 'vite-plus/test';
import { findItem, indexBinder } from '../project/project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { footnote, PARA, table } from '../../test/rtf-builder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import type { ItemEdit } from '../edit/editable.ts';
import { sealOf } from '../compile/item-compile.ts';
import type { CompiledText } from '../compile/item-compile.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import {
  markdownItems,
  readItems,
  shownParagraphs,
  structuredItems,
  wholeOf,
} from './item-forms.ts';
import type { ReadItem } from './item-forms.ts';
import { itemEdits } from './item-edits.ts';
import { markdownEdits, structuredEdits } from './item-imports.ts';
import { partComment, partOf } from './item-part.ts';
import { findItems, findText, parseSelector } from '../binder/selector.ts';
import { styleRoles } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';
import { plainText } from '../compare/text-compare.ts';

/** A project to edit, and the items and places a selector names in it. */
async function opened(text: string, selector = ['id:A']) {
  const model = await readForEditing(
    await fixtureProject({ items: [{ id: 'A', title: 'A', text }] }),
  );
  const { items, within } = parseSelector(selector);
  const found = await findItems(model.project, model.documents.promises, items!);
  const places = within && (await findText(found, model.documents.promises, within));
  const roles = styleRoles(model.project);
  return { model, roles, items: await readItems(model, found, places) };
}

/** Item A's compiled text, as a compile might give it. */
const COMPILES = { pieces: new Map([['A', ['A\n\none\ntwo']]]) };
const SEAL = sealOf(['A\n\none\ntwo']);
/** The compiled block of item A, as the Markdown form writes it. */
const BLOCK = [
  `<!-- compiled A ${SEAL}: read only, as the compile writes this item; import refuses the item if it changes -->`,
  '```\nA\n\none\ntwo\n```',
  '<!-- end of compiled A -->',
].join('\n\n');

/** The comment that names an item in Markdown export writes, with its seal. */
const commentOf = (markdown: string) => markdown.slice(0, markdown.indexOf('\n'));

/** Item A's comment as export writes it for these items. */
const itemComment = (items: ReadItem[], roles: StyleRoles) =>
  commentOf(markdownItems(items, roles, COMPILES));

/** Item A as one line of code in a fence that opens as given, with its compiled block. */
const fenced = (comment: string, fence: string) =>
  `${comment}\n\n${fence}\nlet x;\n\`\`\`\n\n${BLOCK}`;

/** Item A's paragraphs as plain text, once edits are made. */
const madeText = async (model: Awaited<ReturnType<typeof opened>>['model'], edits: ItemEdit[]) =>
  readParagraphs(
    model.project,
    (await applyEdits(model.project, model.documents.promises, edits)).get('A')!.content,
  ).map(({ text }) => plainText(text));

describe('item forms', () => {
  it('writes each item after the comment that names it, with its compiled text, in both forms', async () => {
    const { items, roles } = await opened(`one${PARA}two`);
    const markdown = markdownItems(items, roles, COMPILES);
    expect(commentOf(markdown)).toMatch(/^<!-- item A [0-9a-f]{64} -->$/);
    expect(markdown).toBe(`${commentOf(markdown)}\n\none\n\ntwo\n\n${BLOCK}\n`);
    expect(structuredItems(items, roles, COMPILES)).toEqual([
      {
        item: 'A',
        title: 'A',
        seal: expect.stringMatching(/^[0-9a-f]{64}$/),
        paragraphs: [{ text: [{ text: 'one' }] }, { text: [{ text: 'two' }] }],
        compiled: { kind: 'text', pieces: ['A\n\none\ntwo'], seal: SEAL },
        exported: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ]);
  });

  it('changes nothing for a form as it was written', async () => {
    const { model, items, roles } = await opened(`one${PARA}two`);
    expect(await markdownEdits(model, items, markdownItems(items, roles, COMPILES), roles)).toEqual(
      {
        edits: [],
        problems: [],
        refused: [],
      },
    );
    const structured = structuredItems(items, roles, COMPILES);
    expect(await structuredEdits(model, items, structured, roles)).toEqual({
      edits: [],
      problems: [],
      refused: [],
    });
  });

  it('keeps superscript where neither form shows it', async () => {
    const { model, items, roles } = await opened(String.raw`x{\super 2} is`);
    const [structured] = structuredItems(items, roles, COMPILES);
    const changed = { ...structured!, paragraphs: [{ text: [{ text: 'x2 was' }] }] };
    const { edits } = await structuredEdits(model, items, [changed], roles);
    const markdown = markdownItems(items, roles, COMPILES).replace('x2 is', 'x2 was');
    expect((await markdownEdits(model, items, markdown, roles)).edits).toEqual(edits);
    expect(edits.map(({ edit }) => edit.kind)).toEqual(['replace']);
  });

  it('refuses an item whose compiled text changed, making none of its edits', async () => {
    const { model, items, roles } = await opened(`one${PARA}two`);
    const markdown = markdownItems(items, roles, COMPILES)
      .replace('two', 'second')
      .replace('one\ntwo\n```', 'one\nsecond\n```');
    const refused = [{ item: 'A', reason: expect.stringContaining('reference only') }];
    expect(await markdownEdits(model, items, markdown, roles)).toEqual({
      edits: [],
      problems: [],
      refused,
    });
    const [structured] = structuredItems(items, roles, COMPILES);
    const compiled: CompiledText = { kind: 'text', pieces: ['changed'], seal: SEAL };
    const changed = { ...structured!, paragraphs: [{ text: [{ text: 'second' }] }], compiled };
    expect(await structuredEdits(model, items, [changed], roles)).toEqual({
      edits: [],
      problems: [],
      refused,
    });
  });

  it('refuses an item whose code fence is tagged, when its format cannot fence the language', async () => {
    const { model, items, roles } = await opened('one');
    const comment = itemComment(items, roles);
    expect(await markdownEdits(model, items, fenced(comment, '```ts'), roles)).toEqual({
      edits: [],
      problems: [],
      refused: [
        {
          item: 'A',
          reason:
            'The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ``` in the "Code Block" style\'s prefix, and one before ``` in its suffix.',
        },
      ],
    });
    const untagged = await markdownEdits(model, items, fenced(comment, '```'), roles);
    expect(untagged.refused).toEqual([]);
    expect(await madeText(model, untagged.edits)).toEqual(['let x;']);
  });

  it('refuses an item whose code fence goes on after its language, when its format cannot fence it', async () => {
    const { model, items, roles } = await opened('one');
    const comment = itemComment(items, roles);
    const { refused } = await markdownEdits(
      model,
      items,
      fenced(comment, '```ts title="x"'),
      roles,
    );
    expect(refused).toEqual([
      { item: 'A', reason: expect.stringContaining('has no line break after the fence') },
    ]);
  });

  it('stops on Markdown with no place, refusing nothing', async () => {
    const { model, items, roles } = await opened('one');
    expect(await markdownEdits(model, items, '***\n', roles)).toEqual({
      edits: [],
      problems: [expect.stringContaining('no place')],
      refused: [],
    });
  });

  it('shows and changes only the stretch a selector names, and leaves the rest', async () => {
    const { model, items, roles } = await opened(`one${PARA}two${PARA}three`, ['id:A', 'text:two']);
    const markdown = markdownItems(items, roles, COMPILES);
    const mark = partComment('A', partOf(wholeOf(items[0]!, roles), { first: 1, count: 1 }));
    expect(markdown).toBe(`${commentOf(markdown)}\n\ntwo\n\n${BLOCK}\n\n${mark}\n`);
    const { edits } = await markdownEdits(model, items, markdown.replace('two', 'second'), roles);
    expect(await madeText(model, edits)).toEqual(['one', 'second', 'three']);
  });

  it('shows all of a table a selector reaches into', async () => {
    const grid = table([[{ text: 'x' }, { text: 'y' }]]);
    const { items, roles } = await opened(`before${PARA}${grid}\\pard after`, ['id:A', 'text:y']);
    expect(
      structuredItems(items, roles, COMPILES)[0]!.paragraphs.map(({ cell }) => cell?.column),
    ).toEqual([0, 1]);
  });

  it('shows nothing of an item no place is in', async () => {
    const { model } = await opened('one');
    const [item] = await findItems(
      model.project,
      model.documents.promises,
      parseSelector(['id:A']).items!,
    );
    expect((await readItems(model, [item!], []))[0]).toMatchObject({ first: 0, count: 0 });
  });

  it('adds a style a role needs, only when there is a change', async () => {
    const { model, items, roles } = await opened('one');
    const before = model.project.styles.length;
    const comment = itemComment(items, roles);
    const { edits } = await markdownEdits(
      model,
      items,
      `${comment}\n\n#### Deep\n\n${BLOCK}`,
      roles,
    );
    expect(edits.length).toBeGreaterThan(0);
    expect(model.project.styles.map(({ name }) => name)).toContain('Heading 4');
    expect(model.project.styles.length).toBe(before + 1);
    await markdownEdits(model, items, `${comment}\n\none \`code\`\n\n${BLOCK}`, roles);
    expect(model.project.styles.map(({ name }) => name)).toContain('Code Span');
  });

  it('stops on an item not read, Markdown with no item, and Markdown that has no place', async () => {
    const { model, items, roles } = await opened('one');
    const other = `<!-- item Z -->\n\nx\n\n<!-- compiled Z: the compile leaves this item out -->`;
    expect((await markdownEdits(model, items, other, roles)).problems).toEqual([
      'The file names items that were not read: Z',
    ]);
    expect((await markdownEdits(model, items, 'x\n', roles)).problems).toEqual([
      'The Markdown must start with the comment that names its item.',
    ]);
    expect((await markdownEdits(model, items, '***\n', roles)).problems[0]).toContain('no place');
  });

  it('refuses only what an edit refuses: a document that cannot be read still stops', async () => {
    const { model, items, roles } = await opened('one');
    const changed = [{ item: 'A', paragraphs: [{ text: [{ text: 'new' }] }] }];
    const documents = {
      ...model.documents,
      promises: {
        ...model.documents.promises,
        text: () => Promise.reject(new Error(`${model.project.dir} cannot be read.`)),
      },
    };
    const unread = { ...model, documents };
    await expect(() => itemEdits(unread, items, changed, roles)).rejects.toThrow('cannot be read.');
  });
});

/** Item A with this text beside an item B, and what changing both comes to. */
async function beside(text: string) {
  const items = [
    { id: 'A', title: 'A', text },
    { id: 'B', title: 'B', text: 'other' },
  ];
  const model = await readForEditing(await fixtureProject({ items }));
  const roles = styleRoles(model.project);
  const index = indexBinder(model.project.binder);
  const found = ['A', 'B'].map((id) => findItem(index, id));
  const read = await readItems(model, found);
  const change = (paragraphs: WrittenParagraph[]) =>
    itemEdits(
      model,
      read,
      [
        { item: 'A', paragraphs },
        { item: 'B', paragraphs: [{ text: [{ text: 'other words' }] }] },
      ],
      roles,
    );
  return { model, change, shown: shownParagraphs(read[0]!.read, roles) };
}

describe('a note an edit moves', () => {
  const STRONG = footnote('\\b strong\\b0  plain');

  it('refuses a note moved across another in its paragraph, and edits the item beside it', async () => {
    const { model, change, shown } = await beside(`one${footnote('first')} two${STRONG} three`);
    const [one, first, two, second, three] = shown[0]!.text;
    const { edits, refused } = await change([{ text: [one!, second!, two!, first!, three!] }]);
    expect(refused).toEqual([
      { item: 'A', reason: 'The change moves a footnote, annotation or picture past another one.' },
    ]);
    expect(edits.map(({ item }) => item)).toEqual(['B']);
    const made = await applyEdits(model.project, model.documents.promises, edits);
    expect(plainText(readParagraphs(model.project, made.get('B')!.content)[0]!.text)).toBe(
      'other words',
    );
  });

  it.each([
    ['from a paragraph that stays', `one${STRONG} two${PARA}three`],
    ['from a paragraph that goes', `${STRONG}${PARA}three`],
  ])('refuses a footnote with bold text moved to another paragraph, %s', async (_, text) => {
    const { change, shown } = await beside(text);
    const [from, to] = shown;
    const note = from!.text.find((piece) => piece.note)!;
    const rest = from!.text.filter((piece) => !piece.note);
    const kept = rest.length > 0 ? [{ ...from!, text: rest }] : [];
    const { edits, refused } = await change([...kept, { ...to!, text: [...to!.text, note] }]);
    expect(refused).toEqual([
      { item: 'A', reason: 'The change moves a footnote or annotation to another paragraph.' },
    ]);
    expect(edits.map(({ item }) => item)).toEqual(['B']);
  });

  it('refuses a footnote with bold text moved into a cell a table now has', async () => {
    const { change, shown } = await beside(`one${STRONG} two${PARA}${table([[{ text: 'x' }]])}`);
    const [from, cell] = shown;
    const note = from!.text.find((piece) => piece.note)!;
    const row = { ...cell!, cell: { ...cell!.cell!, row: 1 }, text: [{ text: 'y' }, note] };
    const kept = { ...from!, text: from!.text.filter((piece) => !piece.note) };
    const { edits, refused } = await change([kept, cell!, row]);
    expect(refused).toEqual([
      { item: 'A', reason: 'The change moves a footnote or annotation to another paragraph.' },
    ]);
    expect(edits.map(({ item }) => item)).toEqual(['B']);
  });

  it('refuses a footnote with bold text moved out of a cell a table no longer has', async () => {
    const grid = table([[{ text: 'x' }], [{ text: `y${STRONG}` }]]);
    const { change, shown } = await beside(`one${PARA}${grid}`);
    const [to, cell, gone] = shown;
    const note = gone!.text.find((piece) => piece.note)!;
    const { edits, refused } = await change([{ ...to!, text: [...to!.text, note] }, cell!]);
    expect(refused).toEqual([
      { item: 'A', reason: 'The change moves a footnote or annotation to another paragraph.' },
    ]);
    expect(edits.map(({ item }) => item)).toEqual(['B']);
  });

  it('moves a footnote of plain words to another paragraph, as it loses nothing', async () => {
    const { model, change, shown } = await beside(`one${footnote('plain note')} two${PARA}three`);
    const [from, to] = shown;
    const [one, note, two] = from!.text;
    const { edits, refused } = await change([
      { ...from!, text: [one!, two!] },
      { ...to!, text: [...to!.text, note!] },
    ]);
    expect(refused).toEqual([]);
    const made = await applyEdits(model.project, model.documents.promises, edits);
    const back = readParagraphs(model.project, made.get('A')!.content);
    expect(back.map(({ text: pieces }) => plainText(pieces))).toEqual(['one two', 'three']);
    expect(back[1]!.text.at(-1)).toEqual({ text: 'plain note', note: 'footnote' });
  });
});
