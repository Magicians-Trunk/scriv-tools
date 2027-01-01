import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject, STYLES } from '../../test/fixture.ts';
import { BULLET, LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import { documentRtf, projectDocuments, readDocumentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { documentEdits, makeEdits } from '../edit/document-edits.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { readForEditing } from '../edit/editable.ts';
import { blockEdges } from '../edit/style-blocks.ts';
import { readsSame } from './document-compare.ts';
import { mergeDocument } from './document-merge.ts';
import { documentFaces } from './paragraph-faces.ts';
import { mergePage, pageFiles } from './page-merge.ts';
import type { Page } from './page-merge.ts';
import { mergeProjects } from './project-merge.ts';
import { plainText } from './text-compare.ts';
import { openInMemory } from '../project/project.ts';
import type { Ties } from '../edit/edit-rebase.ts';

/** The styles that a test's documents number, from 0. */
const NUMBERED = [STYLES.codeBlock, STYLES.blockQuote, STYLES.marked];

const opening = (style: number) => `<$Scr_Ps::${style}>`;
const ending = (style: number) => `<!$Scr_Ps::${style}>`;

/** Lines in one block of a style, which ends with its last line. */
const block = (lines: string[], style = 0) =>
  `${opening(style)}${lines.join(PARA)}${ending(style)}`;

/** Paragraphs, one after another. */
const text = (...parts: string[]) => parts.join(PARA);

/** A list of these items. */
const list = (...items: string[]) =>
  `${LIST}${items.map((item) => listItem(1, 0, BULLET, item)).join('')}${PLAIN}`;

/** A block, and text after it. */
const endBlock = (...lines: string[]) => text(block(lines), 'After');

/** A block that ends at the start of the text after it, as Scrivener writes most blocks. */
const open = (...lines: string[]) => text(`${opening(0)}${lines.join(PARA)}`, `${ending(0)}After`);

/** Blocks of code side by side, and text after them. */
const blocks = (...each: string[][]) => text(...each.map((lines) => block(lines)), 'After');

/** The files of a project whose item D0 holds a text. */
const side = (each: string) =>
  fixtureFiles({ items: [{ id: 'D0', title: 'D0', text: each, styles: NUMBERED }] });

/** A version of a project whose item D0 holds a text. */
async function sideVersion(each: string) {
  const { dir, files } = side(each);
  return await readForEditing(await openInMemory(dir, files));
}

/** Text, and a list after it. */
const listBefore = (...items: string[]) => `${text('Before', list(...items))}After`;

/** Two items of a list, with the markers of a style in them. */
const styledItems = (first: string, second: string) =>
  `${LIST}${listItem(1, 0, BULLET, first)}${listItem(1, 0, BULLET, second)}`;

/** A person's own new line of code. */
const insert = (at: number): DocumentEdit[] => [
  { kind: 'insert', at, paragraphs: [{ style: 'Code Block', text: 'x' }] },
];

async function opened(texts: string[]) {
  const items = texts.map((each, at) => ({
    id: `D${at}`,
    title: `D${at}`,
    text: each,
    styles: NUMBERED,
  }));
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  return { project, read: await Promise.all(items.map(({ id }) => documents.promises.text(id))) };
}

type Project = Awaited<ReturnType<typeof opened>>['project'];

/** A version of a project whose first item is a block, and text after it. */
async function versionOf(lines: string[]) {
  const { project } = await opened([endBlock(...lines)]);
  return await readForEditing(project);
}

/** Each paragraph as it stands: `+` goes on the block or the list before it, `|` starts another. */
function shown(project: Project, document: DocumentText): string[] {
  const edges = blockEdges(document);
  return documentFaces(project, document).map(({ read, goesOn }, at) => {
    const mark = edges[at] === 'apart' ? '|' : '';
    return `${goesOn ? '+' : mark}${plainText(read.text)}`;
  });
}

/** What a merge gives, which must read the same once it is written and read again. */
async function merged(base: string, ours: string, theirs: string) {
  const { project, read } = await opened([base, ours, theirs]);
  const { document, conflicts } = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
  const again = readDocumentText(documentRtf(document), document.styleIds);
  expect(readsSame(project, document, again)).toBe(true);
  expect(conflicts).toEqual([]);
  return shown(project, document);
}

/** What the edits from one text to another give, on a copy of the first. */
async function edited(was: string, now: string) {
  const { project, read } = await opened([was, now]);
  const copy = structuredClone(read[0]!);
  const edits = await documentEdits(project, read[0]!, read[1]!);
  await makeEdits(project, copy, edits);
  expect(readsSame(project, copy, read[1]!)).toBe(true);
  return { edits, shown: shown(project, copy) };
}

/** What edits give, made on a text. */
async function madeOn(was: string, edits: DocumentEdit[]) {
  const { project, read } = await opened([was]);
  const [document] = read;
  await makeEdits(project, document!, edits);
  return shown(project, document!);
}

const KINDS = [
  ['a code block', 0],
  ['a block quote', 1],
  ['a note', 2],
] as const;

describe('an edit of a block of lines in one style', () => {
  it.each(KINDS)('keeps %s one block where a line comes or goes', async (_name, style) => {
    const doc = (...lines: string[]) => text('Before', block(lines, style), 'After');
    const was = doc('one', 'two', 'three');
    const now = [
      ['zero', 'one', 'two', 'three'],
      ['one', 'half', 'two', 'three'],
      ['one', 'two', 'three', 'four'],
      ['one', 'three'],
      ['two', 'three'],
      ['one', 'two'],
    ];
    for (const lines of now) {
      const [first, ...rest] = lines;
      const wanted = ['Before', first, ...rest.map((line) => `+${line}`), 'After'];
      expect((await edited(was, doc(...lines))).shown).toEqual(wanted);
    }
  });

  it('keeps one block where the style ends at the start of the next paragraph', async () => {
    const { shown: got } = await edited(open('one', 'two'), open('one', 'two', 'three'));
    expect(got).toEqual(['one', '+two', '+three', 'After']);
  });

  it('keeps an empty line in its block', async () => {
    const { shown: got } = await edited(endBlock('one', 'two'), endBlock('one', '', 'mid', 'two'));
    expect(got).toEqual(['one', '+', '+mid', '+two', 'After']);
  });

  it('keeps two blocks two, and puts a line in the one that it is in', async () => {
    const was = text(block(['one', 'two']), block(['three', 'four']));
    const cases = [
      [text(block(['one', 'two', 'x']), block(['three', 'four'])), '+x', '|three'],
      [text(block(['one', 'two']), block(['x', 'three', 'four'])), '|x', '+three'],
      [text(block(['one', 'two']), block(['x']), block(['three', 'four'])), '|x', '|three'],
      [text(block(['one', 'two', 'x', 'three', 'four'])), '+x', '+three'],
    ] as const;
    for (const [now, ...middle] of cases) {
      expect((await edited(was, now)).shown).toEqual(['one', '+two', ...middle, '+four']);
    }
  });

  it('splits a block, and joins two, with no word changed', async () => {
    const one = block(['one', 'two', 'three']);
    const two = text(block(['one']), block(['two', 'three']));
    const split = await edited(one, two);
    expect(split.shown).toEqual(['one', '|two', '+three']);
    expect(split.edits).toEqual([
      { kind: 'style', paragraph: 1, style: 'Code Block', block: 'apart' },
    ]);
    expect((await edited(two, one)).shown).toEqual(['one', '+two', '+three']);
  });

  it('splits a block of a style that the project does not have', async () => {
    const { project, read } = await opened([
      block(['one', 'two']),
      text(block(['one']), block(['two'])),
    ]);
    const bare = { styles: [], files: project.files };
    const copy = structuredClone(read[0]!);
    await makeEdits(bare, copy, await documentEdits(bare, read[0]!, read[1]!));
    expect(shown(project, copy)).toEqual(['one', '|two']);
  });

  it('splits a block between items of a list in the style', async () => {
    const one = styledItems(`${opening(1)}one`, `two${ending(1)}`);
    const two = styledItems(`${opening(1)}one${ending(1)}`, `${opening(1)}two${ending(1)}`);
    expect((await edited(one, two)).shown.slice(0, 2)).toEqual(['one', '|two']);
    expect((await edited(two, one)).shown.slice(0, 2)).toEqual(['one', '+two']);
  });

  it('leaves two blocks two where what stood between them goes', async () => {
    const was = text(block(['one']), 'Between', block(['two', 'three']));
    const remove: DocumentEdit = { kind: 'remove', first: 1, count: 1 };
    expect(await madeOn(was, [remove])).toEqual(['one', '|two', '+three']);
    expect(await madeOn(block(['one', 'two', 'three']), [remove])).toEqual(['one', '+three']);
  });

  it('puts a new line of a person in the block beside it', async () => {
    const was = text('Before', block(['one', 'two']), block(['three']), 'After');
    expect(await madeOn(was, insert(1))).toEqual([
      'Before',
      'x',
      '+one',
      '+two',
      '|three',
      'After',
    ]);
    expect(await madeOn(was, insert(2))).toEqual([
      'Before',
      'one',
      '+x',
      '+two',
      '|three',
      'After',
    ]);
    expect(await madeOn(was, insert(3))).toEqual([
      'Before',
      'one',
      '+two',
      '+x',
      '|three',
      'After',
    ]);
    expect(await madeOn(was, insert(4))).toEqual([
      'Before',
      'one',
      '+two',
      '|three',
      '+x',
      'After',
    ]);
  });

  it('puts a restyled paragraph in the blocks beside it', async () => {
    const was = text(block(['one']), 'two', block(['three']));
    const restyle: DocumentEdit = { kind: 'style', paragraph: 1, style: 'Code Block' };
    expect(await madeOn(was, [restyle])).toEqual(['one', '+two', '+three']);
  });
});

describe('a merge of a block of lines in one style', () => {
  it.each(KINDS)('keeps %s one block where each side adds a line', async (_name, style) => {
    const doc = (...lines: string[]) => text('Before', block(lines, style), 'After');
    const base = doc('one', 'two', 'three');
    const cases = [
      [doc('alpha', 'one', 'two', 'three'), doc('omega', 'one', 'two', 'three')],
      [doc('one', 'alpha', 'two', 'three'), doc('one', 'omega', 'two', 'three')],
      [doc('one', 'two', 'three', 'alpha'), doc('one', 'two', 'three', 'omega')],
      [doc('alpha', 'one', 'two', 'three'), doc('one', 'two', 'three', 'omega')],
      [doc('one', 'three', 'alpha'), doc('omega', 'one', 'two', 'three')],
    ] as const;
    for (const [ours, theirs] of cases) {
      const got = await merged(base, ours, theirs);
      expect(got.filter((line) => /alpha|omega/.test(line))).toHaveLength(2);
      const inside = got.slice(1, -1);
      expect(inside.map((line) => line.startsWith('+'))).toEqual(inside.map((_, at) => at > 0));
    }
  });

  it('keeps a list one list where each side adds an item', async () => {
    const got = await merged(
      listBefore('one', 'two'),
      listBefore('one', 'two', 'x'),
      listBefore('one', 'two', 'y'),
    );
    expect(got).toEqual(['Before', 'one', '+two', '+x', '+y', 'After']);
  });

  it('puts a line beside its block, past what the other side adds there', async () => {
    const base = text('Before', block(['one']), 'After');
    const line = text('Before', block(['one', 'two']), 'After');
    const first = text('Before', block(['zero', 'one']), 'After');
    const after = text('Before', block(['one']), 'New', 'After');
    const before = text('Before', 'New', block(['one']), 'After');
    expect(await merged(base, after, line)).toEqual(['Before', 'one', '+two', 'New', 'After']);
    expect(await merged(base, line, after)).toEqual(['Before', 'one', '+two', 'New', 'After']);
    expect(await merged(base, before, first)).toEqual(['Before', 'New', 'zero', '+one', 'After']);
    expect(await merged(base, first, before)).toEqual(['Before', 'New', 'zero', '+one', 'After']);
  });

  it('puts an item beside its list, past what the other side adds there', async () => {
    const base = `${list('one')}After`;
    const got = await merged(
      base,
      `${list('one')}${text('New', 'After')}`,
      `${list('one', 'two')}After`,
    );
    expect(got).toEqual(['one', '+two', 'New', 'After']);
  });

  it('keeps the blocks that each side makes apart', async () => {
    const base = text('Before', 'After');
    const got = await merged(
      base,
      text('Before', block(['one']), 'After'),
      text('Before', block(['two']), 'After'),
    );
    expect(got).toEqual(['Before', 'one', '|two', 'After']);
  });

  it('puts a line beside its block after a paragraph that theirs took away', async () => {
    const got = await merged(
      text('Gone', 'Before', block(['one']), 'After'),
      text('Gone', 'Before', block(['one']), 'New', 'After'),
      text('Before', block(['one', 'two']), 'After'),
    );
    expect(got).toEqual(['Before', 'one', '+two', 'New', 'After']);
  });

  it('keeps a line of a block apart from the block past it, where ours took the rest away', async () => {
    const base = blocks(['a', 'b'], ['c'], ['d', 'e']);
    const ours = blocks(['a', 'b'], ['d', 'e']);
    expect(await merged(base, ours, blocks(['a', 'b'], ['c', 'x'], ['d', 'e']))).toEqual([
      'a',
      '+b',
      '|x',
      '|d',
      '+e',
      'After',
    ]);
    expect(await merged(base, ours, blocks(['a', 'b'], ['x', 'c'], ['d', 'e']))).toEqual([
      'a',
      '+b',
      '|x',
      '|d',
      '+e',
      'After',
    ]);
    // The rest of its own block is still there, so the line goes on it.
    expect(
      await merged(blocks(['a', 'b', 'c']), blocks(['a', 'c']), blocks(['a', 'b', 'x', 'c'])),
    ).toEqual(['a', '+x', '+c', 'After']);
  });

  it("keeps a line in its own block beside the other side's new block", async () => {
    const base = text(block(['one']), 'After');
    const got = await merged(
      base,
      text(block(['one']), block(['mine']), 'After'),
      text(block(['one', 'two']), 'After'),
    );
    expect(got).toEqual(['one', '+two', '|mine', 'After']);
  });

  it('keeps a split of one side with a line and the words of the other', async () => {
    const base = block(['one', 'two words here', 'three']);
    const split = text(block(['one']), block(['two words here', 'three']));
    const words = block(['one', 'two words now', 'three']);
    const line = block(['one', 'half', 'two words here', 'three']);
    for (const [ours, theirs] of [
      [split, words],
      [words, split],
    ] as const) {
      expect(await merged(base, ours, theirs)).toEqual(['one', '|two words now', '+three']);
    }
    expect(await merged(base, split, line)).toEqual(['one', '+half', '|two words here', '+three']);
  });

  it('keeps the line of a block whose neighbor ours restyled', async () => {
    const base = block(['one', 'two', 'three']);
    const ours = text('one', block(['two', 'three']));
    const theirs = block(['one', 'half', 'two', 'three']);
    expect(await merged(base, ours, theirs)).toEqual(['one', 'half', '+two', '+three']);
  });
});

describe('a merge of a page whose block theirs split, with no word changed', () => {
  const [base, ours, theirs] = [
    blocks(['one', 'two', 'three']),
    blocks(['one', 'two', 'three now']),
    blocks(['one'], ['two', 'three']),
  ];
  const wanted = ['one', '|two', '+three now', 'After'];

  it('takes the split in the files of the page', async () => {
    const { dir, files } = side(ours);
    const page: Page = { dir, id: 'D0', part: 'content' };
    const result = await mergePage(page, {
      base: side(base).files,
      ours: files,
      theirs: side(theirs).files,
    });
    expect(result.conflicts).toEqual([]);
    const rtf = result.files.get(pageFiles(page)[0]!)!;
    const { project } = await opened([]);
    expect(shown(project, readDocumentText(rtf, NUMBERED))).toEqual(wanted);
  });

  it('takes the split in the merged project', async () => {
    const mine = await sideVersion(ours);
    const { project, changes, conflicts } = await mergeProjects(
      await sideVersion(base),
      mine,
      await sideVersion(theirs),
    );
    expect(conflicts).toEqual([]);
    expect(shown(project, changes.documents!.get('D0')!.content!)).toEqual(wanted);
  });
});

describe('a proposal of a line in a block', () => {
  it('goes in the block, and keeps it one', async () => {
    const base = await versionOf(['one', 'two']);
    const ours = await versionOf(['one', 'two', 'mine']);
    const theirs = await versionOf(['one', 'two', 'proposed']);
    const { edits, conflicts } = await rebaseDocument({ base, ours, theirs }, 'D0', 'content');
    const document = await ours.documents.promises.text('D0');
    await makeEdits(ours.project, document, edits);
    expect(conflicts).toEqual([]);
    expect(shown(ours.project, document)).toEqual(['one', '+two', '+mine', '+proposed', 'After']);
  });

  it('goes before what ours adds there, or after it, and never in another block', async () => {
    const placed = async (ours: string, theirs: string, ties: Ties) => {
      const versions = {
        base: await sideVersion(text('Before', block(['one']), 'After')),
        ours: await sideVersion(ours),
        theirs: await sideVersion(theirs),
      };
      const { edits } = await rebaseDocument(versions, 'D0', 'content', ties);
      const document = await versions.ours.documents.promises.text('D0');
      await makeEdits(versions.ours.project, document, edits);
      return shown(versions.ours.project, document).slice(1, -1);
    };
    const at = (...lines: string[]) => text('Before', block(lines), 'After');
    const past = text('Before', block(['one']), 'New', 'After');
    const ahead = text('Before', 'New', block(['one']), 'After');
    expect(await placed(at('one', 'a'), at('one', 'b'), 'before')).toEqual(['one', '+b', '+a']);
    expect(await placed(at('one', 'a'), at('one', 'b'), 'after')).toEqual(['one', '+a', '+b']);
    expect(await placed(at('a', 'one'), at('b', 'one'), 'before')).toEqual(['b', '+a', '+one']);
    expect(await placed(at('a', 'one'), at('b', 'one'), 'after')).toEqual(['a', '+b', '+one']);
    expect(await placed(at('one', 'a'), past, 'before')).toEqual(['one', '+a', 'New']);
    expect(await placed(at('a', 'one'), ahead, 'after')).toEqual(['New', 'a', '+one']);
  });

  it('takes a place in a block that has none outside it, by the ties', async () => {
    const versions = {
      base: await sideVersion(text(block(['one', 'two']), 'After')),
      ours: await sideVersion(text(block(['one', 'a', 'two']), 'After')),
      theirs: await sideVersion(text(block(['one']), 'New', block(['two']), 'After')),
    };
    const places: number[] = [];
    for (const ties of ['before', 'after'] as const) {
      const { edits } = await rebaseDocument(versions, 'D0', 'content', ties);
      places.push(...edits.flatMap((edit) => (edit.kind === 'paragraphs' ? [edit.first] : [])));
    }
    expect(places).toEqual([1, 2]);
  });

  it('goes in the middle of a block that ours adds to at the same place', async () => {
    const at = (...lines: string[]) => text('Before', block(lines), 'After');
    const [base, ours] = [at('one', 'two'), at('one', 'a', 'two')];
    const theirs = text('Before', block(['one']), 'New', block(['two']), 'After');
    expect(await merged(base, ours, theirs)).toEqual([
      'Before',
      'one',
      '+a',
      'New',
      'two',
      'After',
    ]);
  });
});
