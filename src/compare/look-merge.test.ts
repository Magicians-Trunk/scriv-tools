import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { BULLET, LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { documentEdits, makeEdits } from '../edit/document-edits.ts';
import { mergeDocument } from './document-merge.ts';
import { documentFaces } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';

/** Text in Menlo at 14 points. */
const menlo = (words: string) => String.raw`\f1\fs28 ${words}\f0\fs24 `;

/** A paragraph with tab stops of its own. */
const tabbed = (words: string) =>
  String.raw`\pard\tx1000\tx2000\li300\pardirnatural\partightenfactor0${'\n'}${words}${PARA}${PLAIN}`;

const item = (words: string, override = 1) =>
  `${LIST}${listItem(override, 0, override === 1 ? BULLET : '1.', words)}${PLAIN}`;

/** Lines in a block quote. */
const quote = (lines: string[]) => `<$Scr_Ps::1>${lines.join(PARA)}<!$Scr_Ps::1>`;

/** Lines of code. */
const code = (lines: string) => `<$Scr_Ps::0>${lines}<!$Scr_Ps::0>`;

async function opened(texts: string[]) {
  const items = texts.map((text, at) => ({
    id: `D${at}`,
    title: `D${at}`,
    text,
    styles: [STYLES.codeBlock, STYLES.blockQuote],
  }));
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  return { project, read: await Promise.all(items.map(({ id }) => documents.promises.text(id))) };
}

/** Each paragraph of a merge, and those of the two sides, by their words. */
async function merged(base: string, ours: string, theirs: string) {
  const { project, read } = await opened([base, ours, theirs]);
  const { document, conflicts } = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
  expect(conflicts).toEqual([]);
  const faces = [document, read[1]!, read[2]!].map(
    (each) =>
      new Map(documentFaces(project, each).map((face) => [plainText(face.read.text), face])),
  );
  return { made: faces[0]!, ours: faces[1]!, theirs: faces[2]! };
}

/** Why a merge, which must leave ours as it is, is in conflict. */
async function reasons(was: string, ours: string, theirs: string) {
  const { project, read } = await opened([was, ours, theirs]);
  const made = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
  const faces = [made.document, read[1]!].map((each) =>
    documentFaces(project, each).map(({ whole }) => whole),
  );
  expect(faces[0]).toEqual(faces[1]);
  return made.conflicts.map(({ reason }) => reason);
}

/** The paragraphs of the edits from one text to another, made on the first, and those they go to. */
async function edited(was: string, now: string) {
  const { project, read } = await opened([was, now]);
  const copy = structuredClone(read[0]!);
  await makeEdits(project, copy, await documentEdits(project, read[0]!, read[1]!));
  return [copy, read[1]!].map((each) => documentFaces(project, each).map(({ whole }) => whole));
}

describe('the look of a paragraph that becomes a list item, or is one no more', () => {
  it('stays where the paragraphs beside it change too', async () => {
    const was = `one two three${PARA}four five six${PARA}end`;
    const now = `${item('one two 3')}${item(String.raw`\f1\fs28 four five 6`)}${String.raw`\f0\fs24 `}end`;
    const [got, wanted] = await edited(was, now);
    expect(got).toEqual(wanted);
  });

  it('stays in a merge where the other side changed the paragraphs beside it', async () => {
    const base = `one two three${PARA}four five six${PARA}seven eight nine`;
    const ours = `${tabbed('one two three')}${menlo('four five six')}${PARA}seven eight nine`;
    const theirs = `one two three${PARA}four five six${PARA}${item('seven eight 9')}`;
    const { made, theirs: wanted } = await merged(base, ours, theirs);
    expect(made.get('seven eight 9')!.whole).toBe(wanted.get('seven eight 9')!.whole);
    const out = await merged(
      `one two three${PARA}${item('four five six')}`,
      `${tabbed('one two three')}${item('four five six')}`,
      `one two three${PARA}four five 6`,
    );
    expect(out.made.get('four five 6')!.whole).toBe(out.theirs.get('four five 6')!.whole);
  });

  it('keeps its tab stops where the other side changed its words', async () => {
    const { made, theirs } = await merged(
      `${item('one two three four')}five`,
      `${item('1 two three four')}five`,
      `${tabbed('one two three 4')}five`,
    );
    expect(made.get('1 two three 4')!.format).toEqual(theirs.get('one two three 4')!.format);
    expect(made.get('1 two three 4')!.format.tabs).toHaveLength(2);
  });

  it('keeps its font where it is the only plain text', async () => {
    const { project, read } = await opened([menlo('one two three')]);
    const [document] = read;
    const list = { ordered: false, level: 0 };
    await makeEdits(project, document!, [{ kind: 'style', paragraph: 0, list }]);
    const [face] = documentFaces(project, document!);
    expect(face!.looks.map(({ format }) => [format.font?.name, format.size])).toEqual([
      ['Menlo-Regular', 14],
    ]);
    expect(face!.read.list).toEqual(list);
  });

  it('stays apart from the words of the same paragraph that the other side split', async () => {
    const { made } = await merged(
      `one two three four five${PARA}end`,
      `one two three${PARA} four five${PARA}end`,
      `${item('one two three four five six')}end`,
    );
    expect([...made.keys()]).toEqual(['one two three', ' four five six', 'end']);
  });

  it('conflicts where each side gives it a layout of its own, and is there once where both agree', async () => {
    const words = 'one two three';
    const centered = `${PLAIN.replace('\\pardirnatural', '\\qc\\pardirnatural')}${words}${PARA}${PLAIN}`;
    const was = `${item(words)}end`;
    const plain = `${words}${PARA}end`;
    expect(await reasons(was, plain, `${centered}end`)).toEqual(['style']);
    expect(await reasons(was, `${centered}end`, plain)).toEqual(['style']);
    expect(await reasons(was, `${tabbed(words)}end`, `${centered}end`)).toEqual(['style']);
    expect(await reasons(was, `${centered}end`, `${centered}end`)).toEqual([]);
  });

  it('goes in a list of its own kind, where its list numbers in one version only', async () => {
    const was = `${item('one two three', 2)}four five six`;
    const now = `${item('one two three', 1)}${item('four five 6', 1)}`;
    const [got, wanted] = await edited(was, now);
    expect(got).toEqual(wanted);
  });
});

describe('an empty line in a style', () => {
  it('stays in the style that the new version puts it in', async () => {
    const [got, wanted] = await edited(
      [code(['one', '', 'two'].join(PARA)), 'end'].join(PARA),
      [code('one'), code(''), code('two'), 'end'].join(PARA),
    );
    expect(got).toEqual(wanted);
    const [back, first] = await edited(
      [code('one'), code(''), code('two'), 'end'].join(PARA),
      [code(['one', '', 'two'].join(PARA)), 'end'].join(PARA),
    );
    expect(back).toEqual(first);
  });

  it('keeps its own style in the middle of a block of another', async () => {
    const [got, wanted] = await edited(
      [quote(['one', '', 'two']), 'end'].join(PARA),
      [quote(['one']), code(''), quote(['two']), 'end'].join(PARA),
    );
    expect(got).toEqual(wanted);
  });

  it('is a block of its own where its end could not go on past it', async () => {
    const apart = [code('one'), code(''), 'x'].join(PARA);
    const joined = ['<$Scr_Ps::0>one', '', '<!$Scr_Ps::0>x'].join(PARA);
    const [got, wanted] = await edited(apart, joined);
    expect(got).toEqual(wanted);
    // A list item can't start with the end of a style, so the empty line keeps its own.
    const beforeList = `${code('one')}${PARA}${code('')}${PARA}${item('three')}`;
    const join = { kind: 'style', paragraph: 1, style: 'Code Block', block: 'joined' } as const;
    const remove = { kind: 'remove', first: 1, count: 1 } as const;
    const { project, read } = await opened([
      ['<$Scr_Ps::0>one', 'two', '', '<!$Scr_Ps::0>x'].join(PARA),
      beforeList,
    ]);
    await makeEdits(project, read[0]!, [remove]);
    await makeEdits(project, read[1]!, [join]);
    const styles = read.map((document) =>
      documentFaces(project, document)
        .map(({ read: each }) => each.style)
        .slice(0, 3),
    );
    expect(styles).toEqual([
      ['Code Block', 'Code Block', undefined],
      ['Code Block', 'Code Block', undefined],
    ]);
  });
});
