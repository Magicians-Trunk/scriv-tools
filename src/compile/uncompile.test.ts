import { describe, expect, it, vi } from 'vite-plus/test';
import { changedOrder, orderWith } from '../../test/compile-orders.ts';
import { stateDocument, STEP_STATE_VERSION } from './step-state.ts';
import { runSteps } from './compile-steps.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { layouts, LINKS, linkTo, mmd, titled } from '../../test/compile-project.ts';
import * as path from 'pathe';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { fixtureFiles, fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { noted as withFootnotes } from '../../test/round-trip.ts';
import { footnote, LIST, listItem, PARA, table } from '../../test/rtf-builder.ts';
import { plainText } from '../compare/text-compare.ts';
import type { DocumentText } from '../document/document.ts';
import { joined as joinedPieces } from '../../test/joined-pieces.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { Replacement } from './replacements.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Scrivx } from '../project/scrivx.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';
import { compileModel } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import { uncompile } from './uncompile.ts';
import type { ChangeSet } from './change-set.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { UncompileInput } from './uncompile-input.ts';
import type { UncompileOptions } from './uncompile.ts';

/** Whether the run-back of an item's text puts its paragraphs in the reverse order. */
const reversing = vi.hoisted(() => ({ on: false }));

/** Each document that the run-back of an item's text gave, in the order it gave them. */
const ranBack = vi.hoisted((): DocumentText[] => []);

vi.mock('./item-back.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./item-back.ts')>();
  return {
    ...real,
    textBack: async (...args: Parameters<typeof real.textBack>) => {
      const back = await real.textBack(...args);
      if (reversing.on) {
        back.document.paragraphs.reverse();
      }
      ranBack.push(structuredClone(back.document));
      return back;
    },
  };
});

/** Two items, each in its own section, with its title as a heading, then its text. */
const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'First para\\par\\par Second para' },
  { id: 'B', title: 'Beta', text: 'Bee text' },
];

/** Titled sections with nothing of the layout's around them, and no metadata. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** Bare sections whose titles the layout writes in capitals, after the prefix "Part: ". */
function cased(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase', prefix: { text: 'Part: ' } };
}

/** Bare sections whose titles run into the text after them, after the suffix ". ". */
function runIn(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { runInHead: true, suffix: { text: '. ' } };
}

/** Sections of text alone, with no title. */
function textAlone(format: Scrformat) {
  bare(format);
  layouts(format).textSection.include = { text: true };
}

/** Bulleted list items of list 1, one for each text. */
const bullets = (...texts: string[]) => texts.map((text) => listItem(1, 0, '•', text)).join('');

/** Two items whose lists run into one Markdown list. */
const LISTED: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two')}` },
  { id: 'B', title: 'Beta', text: `${LIST}${bullets('three', 'four')}` },
];

/** Bare sections, whose paragraph spacing the format turns into empty lines. */
function spacing(format: Scrformat) {
  bare(format);
  format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
}

/** Bare sections that hold each item's notes too. */
function withNotes(format: Scrformat) {
  bare(format);
  layouts(format).textSection.include = { ...layouts(format).textSection.include, notes: true };
}

/** The project as committed and as it is now, each from its own fixture. */
interface Versions {
  /** The committed project's items. */
  items?: ItemSpec[];
  /** The project's items now. The committed ones by default. */
  now?: ItemSpec[];
  /** The fixture's other options, for both. */
  fixture?: Partial<FixtureOptions>;
}

/** The two models of the versions. */
async function models({ items = ITEMS, now = items, fixture = { format: bare } }: Versions) {
  return {
    committed: await readModel(await fixtureProject({ ...fixture, items })),
    project: await readModel(await fixtureProject({ ...fixture, items: now })),
  };
}

/**
 * An edit of a compiled file. Items are those of the project whose compile, from the same settings,
 * is the edited file. A function changes the text, for an edit that no state of the project compiles to.
 */
type Edit = ItemSpec[] | ((compiled: string) => string);

/** The text of a file after an edit, from its text before. */
const editedText = async (edit: Edit, compiled: string, fixture: Partial<FixtureOptions>) =>
  typeof edit === 'function'
    ? edit(compiled)
    : await compileModel(await readModel(await fixtureProject({ ...fixture, items: edit })));

/** Some items, the one with the ID `id` with other fields. */
const itemChanged = (items: ItemSpec[], id: string, fields: Partial<ItemSpec>): ItemSpec[] =>
  items.map((item) => (item.id === id ? { ...item, ...fields } : item));

/** ITEMS, with another text in A or in B. */
const textA = (text: string) => itemChanged(ITEMS, 'A', { text });
const textB = (text: string) => itemChanged(ITEMS, 'B', { text });

/** The change set of an edit of one compiled file. */
async function changeSet(
  change: Edit,
  versions: Versions = {},
  base?: (compiled: string) => string,
): Promise<ChangeSet> {
  const { committed, project } = await models(versions);
  const compiled = await compileModel(committed);
  const markdown = await editedText(change, compiled, versions.fixture ?? { format: bare });
  const read = async () => markdown;
  const input = { committed, project, output: 'out.md', read };
  return await uncompile(base ? { ...input, base: () => base(compiled) } : input);
}

/** `piece` replaced by `put`, once. */
const replaced = (piece: string, put: string) => (text: string) => {
  expect(text).toContain(piece);
  return text.replace(piece, put);
};

/** The items, with B under another title. */
const retitledB = (title: string) => [ITEMS[0]!, { ...ITEMS[1]!, title }];

/** A document's paragraphs as plain text. */
const textOf = (model: ScrivenerModel, document: DocumentText) =>
  readParagraphs(model.project, document).map(({ text }) => plainText(text));

/** The text the change set gives an item, each paragraph with its style in the versions' project. */
async function paragraphStyles(
  set: ChangeSet,
  item: string,
  versions: Versions = {},
): Promise<[string | undefined, string][]> {
  const back = set.items.find((each) => each.item === item)!;
  return readParagraphs((await models(versions)).project.project, back.text!.document).map(
    ({ style, text }) => [style, plainText(text)],
  );
}

/** Code Block paragraphs, one for each line of code, in the fixture's own styles. */
const codeLines = (...lines: string[]) => `<$Scr_Ps::0>${lines.join(PARA)}<!$Scr_Ps::0>`;

/** Item A, with `text` in its own styles, and item B. */
const withA = (text: string, styles: string[] = [STYLES.codeBlock]): ItemSpec[] => [
  { id: 'A', title: 'Alpha', text, styles },
  ITEMS[1]!,
];

/** Bare sections, whose Code Block fence has no line break, with no code blocks setting. */
function bareFence(format: Scrformat) {
  bare(format);
  delete mmd(format).codeBlockStyleId;
}

/** The project's Caption style, which the fixture's items name as `S-CAPTION`. */
const CAPTION_STYLE: FixtureStyle = { name: 'Caption', id: 'S-CAPTION', type: 'Para' };

/** Bare sections, with a Caption style that the format writes as a table's caption. */
function captioned(format: Scrformat) {
  bare(format);
  format.styles!.push({ name: 'Caption', id: 'F-CAPTION', type: 'Para' });
  mmd(format).captionStyleId = 'F-CAPTION';
}

/** A table of two rows: a header, then a row of these two cells. */
const gridOf = (first: string, second: string) =>
  table([
    [{ text: 'h1' }, { text: 'h2' }],
    [{ text: first }, { text: second }],
  ]);

/** A table of two rows: a header, then the row `a1`, `a2`. */
const GRID = gridOf('a1', 'a2');

/** A table whose first cell of its second row holds the paragraphs `one` and `two`. */
const TWO_PARAGRAPHS = gridOf(`one${PARA}two`, 'a2');

/** A paragraph in the Caption style, the second style item A names. */
const CAPTION = '<$Scr_Ps::1>Table one<!$Scr_Ps::1>';

/** The text the change set gives an item, as plain text. */
async function itemText(set: ChangeSet, item: string): Promise<string[]> {
  const back = set.items.find((each) => each.item === item)!;
  return textOf((await models({})).project, back.text!.document);
}

/** The paragraphs that item A holds once a change of its text to `edited` runs back. */
async function richBack(text: string, edited: string, replacements: Replacement[] = []) {
  const items: ItemSpec[] = [{ id: 'A', title: 'Alpha', text }];
  const fixture: Partial<FixtureOptions> = {
    format: bare,
    compile: ({ projectSettings }) => {
      projectSettings.replacements = replacements;
      projectSettings.options.convertRichTextToMmd = { convert: true };
    },
  };
  const set = await changeSet(itemChanged(items, 'A', { text: edited }), { items, fixture });
  const why = set.files[0]!.changes.flatMap(({ noMapBack = [] }) => noMapBack);
  expect(why).toEqual([]);
  const { project } = await models({ items, fixture });
  const { document } = set.items[0]!.text!;
  return readParagraphs(project.project, document).map((paragraph) => joinedPieces(paragraph.text));
}

describe('uncompile', () => {
  it('finds nothing in files as the compile at the last commit wrote them', async () => {
    expect(await changeSet((text) => text)).toEqual({
      was: [expect.objectContaining({ name: 'out.md' })],
      files: [],
      items: [],
      documents: [],
      ties: [],
      unsureMoves: [],
      unsureWords: [],
      sections: [],
      unsureLinks: [],
      unsureHeadings: [],
      unsureComments: [],
      moved: [],
      newFiles: [],
      gone: [],
      now: {
        items: new Map(),
        texts: new Map([['out.md', expect.any(String)]]),
        compiled: new Map([['out.md', expect.any(String)]]),
      },
    });
  });

  it("brings a changed paragraph back to the item's text", async () => {
    const set = await changeSet(textA('First para\\par\\par Second paragraph'));
    expect(set.files).toHaveLength(1);
    expect(set.files[0]!.file).toBe('out.md');
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(set.items.map(({ item, file, title }) => ({ item, file, title }))).toEqual([
      { item: 'A', file: 'out.md', title: undefined },
    ]);
    expect(set.items[0]!.text!.conflicts).toEqual([]);
    expect(await itemText(set, 'A')).toEqual(['First para', '', 'Second paragraph']);
  });

  it("merges a change with the project's own change since the commit", async () => {
    const now = [{ ...ITEMS[0]!, text: 'First line\\par\\par Second para' }, ITEMS[1]!];
    const set = await changeSet(textA('First para\\par\\par Second paragraph'), { now });
    expect(await itemText(set, 'A')).toEqual(['First line', '', 'Second paragraph']);
  });

  it("keeps the project's words where the change and the project changed the same ones", async () => {
    const now = [{ ...ITEMS[0]!, text: 'First para\\par\\par Second line' }, ITEMS[1]!];
    const set = await changeSet(textA('First para\\par\\par Second paragraph'), { now });
    expect(set.items[0]!.text!.conflicts).toHaveLength(1);
    expect(await itemText(set, 'A')).toEqual(['First para', '', 'Second line']);
  });

  it('brings paragraphs that came, after a title or after text, into the item', async () => {
    const afterTitle = await changeSet(textA('New\\par\\par First para\\par\\par Second para'));
    const afterText = await changeSet(textB('Bee text\\par\\par New'));
    expect(await itemText(afterTitle, 'A')).toEqual(['New', '', 'First para', '', 'Second para']);
    expect(await itemText(afterText, 'B')).toEqual(['Bee text', '', 'New']);
  });

  it('brings a list back as items with no empty paragraph between them', async () => {
    const set = await changeSet(
      textB(`Bee text${PARA}${PARA}New${PARA}${PARA}${LIST}${bullets('one', 'two')}`),
    );
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'New', '', 'one', 'two']);
  });

  it('brings a list typed with dashes back as items', async () => {
    const set = await changeSet(replaced('Bee text', 'Bee text\n\nNew\n\n- one\n- two'));
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'New', '', 'one', 'two']);
  });

  it('takes a paragraph that went out of the item, with the empty one beside it', async () => {
    const first = await changeSet(textA('Second para'));
    const last = await changeSet(textA('First para'));
    expect(await itemText(first, 'A')).toEqual(['Second para']);
    expect(await itemText(last, 'A')).toEqual(['First para']);
  });

  it("brings a renamed title back to the item's title", async () => {
    const set = await changeSet(retitledB('Bravo'));
    expect(set.items).toEqual([{ item: 'B', file: 'out.md', title: { title: 'Bravo' } }]);
  });

  it("keeps the project's title where the project renamed the item too", async () => {
    const other = await changeSet(retitledB('Bravo'), { now: retitledB('Better') });
    const same = await changeSet(retitledB('Bravo'), { now: retitledB('Bravo') });
    expect(other.items[0]!.title).toEqual({ title: 'Better', conflict: 'Bravo' });
    expect(same).toMatchObject({ files: [], items: [] });
  });

  it("refuses a title's new words, whose case a layout in capitals loses", async () => {
    const items = [ITEMS[0]!, { ...ITEMS[1]!, title: 'Beta one' }];
    const set = await changeSet(retitledB('Beta two'), {
      items,
      fixture: { format: cased },
    });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([
      { reason: 'title-case', layout: 'Text Section' },
    ]);
  });

  it('keeps the letters of a title whose capitals have another length', async () => {
    const items = [ITEMS[0]!, { ...ITEMS[1]!, title: 'Straße' }];
    const words = await changeSet(retitledB('Straße neu'), {
      items,
      fixture: { format: cased },
    });
    const number = await changeSet(retitledB('Straße 2'), {
      items,
      fixture: { format: cased },
    });
    expect(words.files[0]!.changes[0]!.noMapBack).toEqual([
      { reason: 'title-case', layout: 'Text Section' },
    ]);
    expect(number.items[0]!.title).toEqual({ title: 'Straße 2' });
  });

  it("gives a change to the layout's text as one that cannot map back", async () => {
    const hashes = await changeSet(replaced('# Beta', '## Beta'));
    const prefix = await changeSet(replaced('# Part: BETA', '# Book: BRAVO'), {
      fixture: { format: cased },
    });
    expect(hashes.items).toEqual([]);
    expect(hashes.files[0]!.changes[0]).toMatchObject({
      part: { kind: 'layout', item: 'B' },
      noMapBack: [{ reason: 'layout-text' }],
    });
    expect(prefix.items).toEqual([]);
    expect(prefix.files[0]!.changes[0]).toMatchObject({
      part: { kind: 'title', item: 'B' },
      noMapBack: [{ reason: 'layout-text' }],
    });
  });

  it('gives a change to what a placeholder wrote in the metadata as one that cannot map back', async () => {
    const set = await changeSet(replaced('title: Fixture', 'title: Other'), {
      fixture: { format: titled(false) },
    });
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([
      { reason: 'metadata-placeholder', key: 'Title', value: '<$projecttitle>' },
    ]);
  });

  it("gives text in no section, where the format writes no metadata, as the layout's", async () => {
    const set = await changeSet((text) => `Preface\n\n${text}`);
    expect(set.files[0]!.changes[0]).toMatchObject({
      part: { kind: 'layout' },
      noMapBack: [{ reason: 'before-sections' }],
    });
  });

  it('gives a title whose heading went as one that cannot map back', async () => {
    const set = await changeSet(replaced('# Beta\n\n', ''));
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([{ reason: 'title-gone' }]);
  });

  it('gives a change to an item the project no longer holds as one that cannot map back', async () => {
    const set = await changeSet(textB('Bee words'), { now: [ITEMS[0]!] });
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([{ reason: 'not-in-project' }]);
  });

  it("gives a change that the item's text cannot take as one that cannot map back", async () => {
    const set = await changeSet(replaced('Bee text', '- one\n\n  ---'));
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack?.[0]?.reason)).toEqual([
      'refused',
      'refused',
      'refused',
    ]);
  });

  it('brings code in the form the format writes it back in the Code Block style', async () => {
    const set = await changeSet(
      itemChanged(ITEMS, 'B', {
        text: codeLines('print(1)', 'print(2)'),
        styles: [STYLES.codeBlock],
      }),
    );
    expect(set.files[0]!.changes.every(({ noMapBack }) => noMapBack === undefined)).toBe(true);
    expect(await paragraphStyles(set, 'B')).toEqual([
      ['Code Block', 'print(1)'],
      ['Code Block', 'print(2)'],
    ]);
    const language = await changeSet(replaced('Bee text', '```python\nprint(1)\n```'));
    expect(language.items).toEqual([]);
    expect(language.files[0]!.changes[0]!.noMapBack).toEqual([
      { reason: 'refused', why: expect.stringContaining('no language can follow it') },
    ]);
  });

  it('brings an edit of code written in a second form back, its characters as written', async () => {
    const items = withA(`Intro${PARA}${PARA}${codeLines('a*b', 'c_d')}`);
    const edited = withA(`Intro${PARA}${PARA}${codeLines('a*b', 'c_[e]')}`);
    const tab = await changeSet(edited, { items });
    const fence = await changeSet(edited, {
      items,
      fixture: { format: bareFence },
    });
    for (const set of [tab, fence]) {
      expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
      expect(await paragraphStyles(set, 'A')).toEqual([
        [undefined, 'Intro'],
        [undefined, ''],
        ['Code Block', 'a*b'],
        ['Code Block', 'c_[e]'],
      ]);
    }
  });

  it('brings new code in a fence with no line break back, where Markdown reads the fence on', async () => {
    const set = await changeSet(
      itemChanged(ITEMS, 'B', {
        text: `Bee text${PARA}${PARA}${codeLines('made()', '', 'more()')}`,
        styles: [STYLES.codeBlock],
      }),
      {
        fixture: { format: bareFence },
      },
    );
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(await paragraphStyles(set, 'B')).toEqual([
      [undefined, 'Bee text'],
      [undefined, ''],
      ['Code Block', 'made()'],
      ['Code Block', ''],
      ['Code Block', 'more()'],
    ]);
  });

  it("brings a change to a table's cell back, beside a style that starts its lines with |", async () => {
    const set = await changeSet(withA(`Intro${PARA}${gridOf('a1', 'a3')}\\pard after`), {
      items: withA(`Intro${PARA}${GRID}\\pard after`),
    });
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(await itemText(set, 'A')).toEqual(['Intro', 'h1', 'h2', 'a1', 'a3', 'after']);
  });

  it("brings a table's caption back where the item holds it, under the table or above it", async () => {
    const fixture = { format: captioned, styles: [CAPTION_STYLE] };
    const styles = [STYLES.codeBlock, CAPTION_STYLE.id];
    const under = withA(`Intro${PARA}${GRID}\\pard ${CAPTION}${PARA}after`, styles);
    const above = withA(`Intro${PARA}${CAPTION}${PARA}${GRID}\\pard after`, styles);
    const celled = withA(`Intro${PARA}${gridOf('a1', 'a3')}\\pard ${CAPTION}${PARA}after`, styles);
    const captionedTwo = withA(
      `Intro${PARA}${CAPTION.replace('one', 'two')}${PARA}${GRID}\\pard after`,
      styles,
    );
    const cell = await changeSet(celled, { items: under, fixture });
    const moved = await changeSet(captionedTwo, { items: above, fixture });
    expect((await paragraphStyles(cell, 'A', { items: under, fixture })).slice(-2)).toEqual([
      ['Caption', 'Table one'],
      [undefined, 'after'],
    ]);
    expect(await itemText(cell, 'A')).toContain('a3');
    expect((await paragraphStyles(moved, 'A', { items: above, fixture })).slice(0, 3)).toEqual([
      [undefined, 'Intro'],
      ['Caption', 'Table two'],
      [undefined, 'h1'],
    ]);
  });

  it('keeps a cell of several paragraphs, and refuses a change to its words', async () => {
    const items = withA(`Intro${PARA}${TWO_PARAGRAPHS}\\pard after`);
    const withRow = (first: string, second: string) =>
      withA(`Intro${PARA}${gridOf(first, second)}\\pard after`);
    const other = await changeSet(withRow(`one${PARA}two`, 'a3'), { items });
    const joined = await changeSet(withRow(`one${PARA}three`, 'a2'), { items });
    expect(await itemText(other, 'A')).toEqual(['Intro', 'h1', 'h2', 'one', 'two', 'a3', 'after']);
    expect(joined.items).toEqual([]);
    expect(joined.files[0]!.changes[0]!.noMapBack).toEqual([{ reason: 'joined-cell' }]);
  });

  it('gives Markdown that the format does not write, such as bold, as text that compiles otherwise', async () => {
    const set = await changeSet(replaced('Bee text', '**Bee** text'));
    expect(set.files[0]!.changes[0]!.noMapBack![0]).toEqual({ reason: 'compiles-otherwise' });
  });

  it('gives a title that compiles otherwise once back as one that cannot map back', async () => {
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'B.ta', with: 'Gamma', regex: true },
        ]),
    };
    const set = await changeSet(replaced('# Gamma', '# Gamma Beta'), { fixture });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]).toMatchObject({
      part: { kind: 'title', item: 'B' },
      noMapBack: expect.arrayContaining([
        { reason: 'compiles-otherwise' },
        { reason: 'regular-expression', list: 'project', row: 0 },
      ]),
    });
  });

  it("runs a replacement back onto the item's words", async () => {
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'Bee', with: 'Wasp', caseSensitive: true },
        ]),
    };
    const set = await changeSet(textB('Bee text here'), { fixture });
    expect(await itemText(set, 'B')).toEqual(['Bee text here']);
  });

  it('keeps what a one-way step changed, where the change did not touch it', async () => {
    const items = [ITEMS[0]!, { ...ITEMS[1]!, text: "He said \\'93hi\\'94 there" }];
    const set = await changeSet(textB("He said \\'93hi\\'94 over there"), {
      items,
    });
    const back = set.items[0]!.text!.document;
    expect(textOf((await models({ items })).project, back)).toEqual(['He said “hi” over there']);
  });

  it("takes the change's words where it changed words that a one-way step wrote", async () => {
    const items = [ITEMS[0]!, { ...ITEMS[1]!, text: "He said \\'93hi\\'94 there" }];
    const set = await changeSet(textB("He said 'hi' there"), { items });
    const back = set.items[0]!.text!.document;
    expect(textOf((await models({ items })).project, back)).toEqual(["He said 'hi' there"]);
  });

  it('names each reason once, though two steps give it', async () => {
    const set = await changeSet(replaced('Bee text', '**Bee** text'));
    const reasons = set.files[0]!.changes[0]!.noMapBack!.map((reason) => JSON.stringify(reason));
    expect(new Set(reasons).size).toBe(reasons.length);
    expect(reasons.filter((reason) => reason.includes('"placeholders"'))).toHaveLength(1);
  });

  it('gives a heading changed in place as unsure, with no fix, where its changed text cannot come back', async () => {
    const set = await changeSet((text) =>
      replaced('# Beta', '# Bravo')(replaced('Bee text', '- one\n\n  ---')(text)),
    );
    expect(set.items).toEqual([]);
    expect(set.ties).toEqual([]);
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => [part.kind, noMapBack?.[0]])).toEqual(
      [
        ['title', { reason: 'renamed-or-new' }],
        ['text', expect.objectContaining({ reason: 'refused' })],
        ['text', expect.objectContaining({ reason: 'refused' })],
        ['text', expect.objectContaining({ reason: 'refused' })],
      ],
    );
  });

  it('gives a heading changed in place with its text changed as a tie: renamed, or replaced by a new document', async () => {
    const xray: ItemSpec = { id: 'X', title: 'Xray', text: 'Ex text' };
    const set = await editSet(ITEMS, [ITEMS[0]!, xray]);
    const tie = [{ reason: 'renamed-or-new', tie: 0 }];
    expect(set.items).toEqual([]);
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)).toEqual([tie, tie]);
    expect(set.ties).toHaveLength(1);
    const { rename, replace } = set.ties[0]!;
    expect({ item: rename.item, file: rename.file, title: rename.title }).toEqual({
      item: 'B',
      file: 'out.md',
      title: { title: 'Xray' },
    });
    expect(textOf((await models({})).project, rename.text!.document)).toEqual(['Ex text']);
    expect(replace.trash).toBe('B');
    expect(replace.moves).toEqual([]);
    const { item, place, file, text, collections } = replace.document;
    expect({ title: item.title, place, file, collections }).toEqual({
      title: 'Xray',
      place: { after: 'B' },
      file: 'out.md',
      collections: [],
    });
    expect(textOf((await models({})).project, text)).toEqual(['Ex text']);
  });

  it("gives a replaced item's new document the TargetFile of its file, and its subdocuments to move", async () => {
    const child: ItemSpec = {
      id: 'K',
      title: 'Kid',
      text: 'Kid text',
      custom: { targetfile: 'b.md' },
    };
    const items: ItemSpec[] = [FILED[0]!, { ...FILED[1]!, children: [child] }];
    const xray = { ...FILED[1]!, id: 'X', title: 'Xray', text: 'Ex text', children: [child] };
    const set = await editFilesSet(items, [FILED[0]!, xray]);
    expect(set.ties.map(({ replace }) => replace.moves)).toEqual([['K']]);
    expect(set.ties[0]!.replace.document.item.metadata!.custom.targetfile).toBe('b.md');
  });

  it("gives a replaced item's new document the list collections that hold the item", async () => {
    const xray: ItemSpec = { id: 'X', title: 'Xray', text: 'Ex text' };
    const set = await editSet(ITEMS, [ITEMS[0]!, xray], { format: bare, scrivx: inCollection });
    expect(set.ties.map(({ replace }) => replace.document.collections)).toEqual([['C1']]);
  });

  it('renames an item whose heading and text changed in place where a new document in its place compiles otherwise', async () => {
    const noted = [ITEMS[0]!, { ...ITEMS[1]!, notes: 'Bee notes' }];
    const edited = [ITEMS[0]!, { ...noted[1]!, title: 'Bravo', text: 'Bravo text' }];
    const set = await editSet(noted, edited, { format: withNotes });
    expect(set.ties).toEqual([]);
    expect(set.items.map(({ item, title }) => ({ item, title }))).toEqual([
      { item: 'B', title: { title: 'Bravo' } },
    ]);
    expect(reasonsOf(set)).toEqual([undefined, undefined]);
  });

  it('brings text back on its own when the heading with the title went', async () => {
    const set = await changeSet(replaced('# Beta\n\nBee text', 'Bee words'));
    expect(
      set.files[0]!.changes.map(({ part, noMapBack }) => [part.kind, noMapBack?.[0]?.reason]),
    ).toEqual([
      ['title', 'title-gone'],
      ['text', undefined],
    ]);
    expect(await itemText(set, 'B')).toEqual(['Bee words']);
  });

  it('gives a title as one that compiles otherwise where it changes text outside its heading', async () => {
    const items = [{ ...ITEMS[0]!, text: `See ${linkTo('B', 'Bee')}` }, ITEMS[1]!];
    const fixture: Partial<FixtureOptions> = { format: bare, compile: LINKS };
    const set = await changeSet(replaced('# Beta', '# Bravo'), { items, fixture });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack![0]).toEqual({ reason: 'compiles-otherwise' });
  });

  it('gives an added paragraph that comes back in another place as one that compiles otherwise', async () => {
    reversing.on = true;
    try {
      const set = await changeSet(textB('Bee text\\par\\par New'));
      expect(set.items).toEqual([]);
      expect(set.files[0]!.changes[0]!.noMapBack![0]).toEqual({ reason: 'compiles-otherwise' });
    } finally {
      reversing.on = false;
    }
  });

  it.each([
    ['a soft wrap', 'line one\n    line two', 'line one\nline two'],
    [
      "a hard break, whose backslash is the text's own",
      'line one\\\n    line two',
      'line one\\\nline two',
    ],
  ])('runs a new footnote back whole where its definition has %s', async (_, definition, note) => {
    ranBack.length = 0;
    await changeSet(replaced('Second para', `Second[^n] para\n\n[^n]: ${definition}`));
    const { project } = (await models({})).project;
    const paragraphs = readParagraphs(project, ranBack[0]!);
    expect(paragraphs.map(({ text }) => plainText(text))).toEqual([
      'First para',
      '',
      'Second para',
    ]);
    expect(paragraphs[2]!.text).toContainEqual({ text: note, note: 'footnote' });
  });

  it('adds an empty paragraph before a list where the format writes each paragraph on its own line', async () => {
    const set = await changeSet(textB(`Bee text${PARA}${PARA}${LIST}${bullets('one', 'two')}`));
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'one', 'two']);
  });

  it('adds an empty paragraph before a list typed with dashes', async () => {
    const set = await changeSet(replaced('Bee text', 'Bee text\n\n- one\n- two'));
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'one', 'two']);
  });

  it('brings back an edit to one paragraph, and keeps the paragraph before as the item holds it', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `It\\'92s \\b bold\\b0\\par Second line` },
      ITEMS[1]!,
    ];
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.options.convertRichTextToMmd = { convert: true }),
    };
    const set = await changeSet(textA(`It\\'92s \\b bold\\b0\\par Second words`), {
      items,
      fixture,
    });
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    const { committed, project } = await models({ items, fixture });
    const back = readParagraphs(project.project, set.items[0]!.text!.document);
    const held = readParagraphs(committed.project, await committed.documents.promises.text('A'));
    expect(back[0]).toEqual(held[0]);
    expect(plainText(held[0]!.text)).toBe('It\u2019s bold');
    expect(textOf(project, set.items[0]!.text!.document)).toEqual([
      'It\u2019s bold',
      'Second words',
    ]);
  });

  it.each([
    [
      'a word beside it',
      String.raw`x{\super 2} was and H{\sub 2}O`,
      [{ text: 'x' }, { text: '2', script: 'super' }, { text: ' was and H' }],
    ],
    [
      'the raised text itself',
      String.raw`x{\super 23} is and H{\sub 2}O`,
      [{ text: 'x' }, { text: '23', script: 'super' }, { text: ' is and H' }],
    ],
  ])('brings back an edit to a paragraph with raised text: %s', async (_, edited, pieces) => {
    const [first] = await richBack(String.raw`x{\super 2} is and H{\sub 2}O`, edited);
    expect(first).toEqual([...pieces, { text: '2', script: 'sub' }, { text: 'O' }]);
  });

  it.each([
    ['no end', '2', '<sup>2'],
    ['the end of another', '2', '<sup>2</sub>'],
    ['one inside another', '2', '<sup><sub>2</sub></sup>'],
    ['no start', '2', '2</sup>'],
    ['another element', '2', '<b>2</b>'],
  ])('says why it takes no HTML with %s', async (_, was, now) => {
    const items: ItemSpec[] = [{ id: 'A', title: 'Alpha', text: 'x 2 is' }];
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: ({ projectSettings: { options } }) => {
        options.convertRichTextToMmd = { convert: true };
      },
    };
    const set = await changeSet(replaced(was, now), { items, fixture });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack![0]).toMatchObject({ reason: 'refused' });
  });

  it('brings new raised text back as plain words, and text beside what a replacement wrote', async () => {
    expect(await richBack('x is', String.raw`x{\super 2} is\par {\b\sub n} new`)).toEqual([
      [{ text: 'x2 is' }],
      [{ text: 'n', bold: true }, { text: ' new' }],
    ]);
    const and = { replace: '&', with: 'and' };
    expect(await richBack('R & D is', 'R & D was', [and])).toEqual([[{ text: 'R & D was' }]]);
    // The replacement finds text whose font changes inside it.
    const both = { replace: 'R & D', with: 'RD' };
    expect(
      await richBack(String.raw`R {\fs30 & D} is`, String.raw`R {\fs30 & D} was`, [both]),
    ).toEqual([[{ text: 'R & D was' }]]);
  });

  it('brings back an edit to a title whose marks the compile escapes', async () => {
    const items: ItemSpec[] = [{ id: 'A', title: 'R & D: a_b <$level>', text: 'x' }];
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.options.convertRichTextToMmd = { convert: true }),
    };
    const edited = itemChanged(items, 'A', { title: 'R & D: c_d <$level>' });
    const set = await changeSet(edited, { items, fixture });
    expect(set.items[0]!.title?.title).toBe('R & D: c_d <$level>');
  });

  it('adds no empty paragraph between blocks where the conversion of rich text sets them apart', async () => {
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.options.convertRichTextToMmd = { convert: true }),
    };
    const set = await changeSet(textB(`Bee text${PARA}New`), { fixture });
    const back = set.items[0]!.text!.document;
    expect(textOf((await models({ fixture })).project, back)).toEqual(['Bee text', 'New']);
  });

  it('adds no empty paragraph between blocks where the format turns spacing into empty lines', async () => {
    const fixture: Partial<FixtureOptions> = { format: spacing };
    const items = [ITEMS[0]!, { ...ITEMS[1]!, text: '\\pard\\sa240 Bee text' }];
    const set = await changeSet(textB(`\\pard\\sa240 Bee text${PARA}New`), { items, fixture });
    const back = set.items[0]!.text!.document;
    expect(textOf((await models({ items, fixture })).project, back)).toEqual(['Bee text', 'New']);
  });

  it('gives a change that compiles otherwise once back, with the steps that cannot run back', async () => {
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'B.e', with: 'Wasp', regex: true },
        ]),
    };
    const set = await changeSet(replaced('Wasp text', 'Wasp text Bye'), { fixture });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([
      { reason: 'compiles-otherwise' },
      { reason: 'row-finds', list: 'project', row: 0 },
      { reason: 'left-out', option: 'removeAnnotations' },
      { reason: 'left-out', option: 'removeComments' },
      { reason: 'left-out', option: 'removeFootnotes' },
      { reason: 'placeholders' },
      { reason: 'regular-expression', list: 'project', row: 0 },
      { reason: 'smart-punctuation' },
    ]);
  });

  it('reads a run-in title and the text after it, both changed, each to its own part of the tie', async () => {
    const set = await changeSet(
      itemChanged(textA('Primo para\\par\\par Second para'), 'A', { title: 'Alfa' }),
      {
        fixture: { format: runIn },
      },
    );
    const tie = [{ reason: 'renamed-or-new', tie: 0 }];
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'title', item: 'A', exact: true }, noMapBack: tie },
      { part: { kind: 'text', item: 'A' }, noMapBack: tie },
    ]);
    const { rename, replace } = set.ties[0]!;
    expect(rename.title).toEqual({ title: 'Alfa' });
    const model = (await models({ fixture: { format: runIn } })).project;
    expect(textOf(model, rename.text!.document)).toEqual(['Primo para', '', 'Second para']);
    expect(replace.document.item.title).toBe('Alfa');
  });

  it("brings each item's part of a list that runs on into the next item's back to that item", async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two')}` },
      { id: 'B', title: 'Beta', text: `${LIST}${bullets('three', 'four')}` },
    ];
    const fixture: Partial<FixtureOptions> = { format: textAlone };
    const set = await changeSet(
      itemChanged(
        itemChanged(items, 'A', { text: `Intro${PARA}${PARA}${LIST}${bullets('uno', 'two')}` }),
        'B',
        { text: `${LIST}${bullets('tres', 'four')}` },
      ),
      {
        items,
        fixture,
      },
    );
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'text', item: 'A' }, noMapBack: undefined },
      { part: { kind: 'text', item: 'B' }, noMapBack: undefined },
    ]);
    const model = (await models({ items, fixture })).project;
    const texts = set.items.map(({ item, text }) => [item, textOf(model, text!.document)]);
    expect(texts).toEqual([
      ['A', ['Intro', '', 'uno', 'two']],
      ['B', ['tres', 'four']],
    ]);
  });

  it('brings list lines that went across two items back out of each item', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two')}` },
      { id: 'B', title: 'Beta', text: `${LIST}${bullets('three', 'four')}` },
    ];
    const fixture: Partial<FixtureOptions> = { format: textAlone };
    const set = await changeSet(
      itemChanged(
        itemChanged(items, 'A', { text: `Intro${PARA}${PARA}${LIST}${bullets('one')}` }),
        'B',
        { text: `${LIST}${bullets('four')}` },
      ),
      { items, fixture },
    );
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'text', item: 'A' }, noMapBack: undefined },
      { part: { kind: 'text', item: 'B' }, noMapBack: undefined },
    ]);
    const model = (await models({ items, fixture })).project;
    const texts = set.items.map(({ item, text }) => [item, textOf(model, text!.document)]);
    expect(texts).toEqual([
      ['A', ['Intro', '', 'one']],
      ['B', ['four']],
    ]);
  });

  it('brings a line added after the last line of the first item back to that item', async () => {
    const fixture: Partial<FixtureOptions> = { format: textAlone };
    const set = await changeSet(
      itemChanged(LISTED, 'A', {
        text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two', 'two-b')}`,
      }),
      {
        items: LISTED,
        fixture,
      },
    );
    const model = (await models({ items: LISTED, fixture })).project;
    const texts = set.items.map(({ item, text }) => [item, textOf(model, text!.document)]);
    expect(texts).toEqual([['A', ['Intro', '', 'one', 'two', 'two-b']]]);
  });

  it('gives the empty lines between two items to the item whose line went with them', async () => {
    const fixture: Partial<FixtureOptions> = { format: textAlone };
    const set = await changeSet(replaced('\n\n\n* three', ''), { items: LISTED, fixture });
    const changes = set.files[0]!.changes;
    expect(changes.map(({ part }) => part)).toEqual([{ kind: 'text', item: 'B' }]);
    expect(changes[0]!.noMapBack![0]).toEqual({ reason: 'compiles-otherwise' });
  });

  it('reads each file of a compile to many files, and moves the items of one not there to the Trash', async () => {
    const edited = itemChanged(FILED, 'A', { text: 'First para\\par\\par Second paragraph' });
    const set = await editFilesSet(FILED, edited, (files) => {
      files.delete('docs/b.md');
      return {};
    });
    expect(set.gone).toEqual([{ file: 'docs/b.md', items: ['B'], moves: [] }]);
    expect(set.files.map(({ file }) => file)).toEqual(['docs/a.md']);
    expect(set.items.map(({ item, file }) => ({ item, file }))).toEqual([
      { item: 'A', file: 'docs/a.md' },
    ]);
  });
});

/** The two items, each with its own TargetFile, `a.md` and `b.md`. */
const FILED: ItemSpec[] = [
  { ...ITEMS[0]!, custom: { targetfile: 'a.md' } },
  { ...ITEMS[1]!, custom: { targetfile: 'b.md' } },
];

/**
 * The new documents of a change set: each one's place, file, title, the section type pinned on
 * it if any, its TargetFile if any, and its text as plain text.
 */
const documentsOf = async (set: ChangeSet) =>
  await Promise.all(
    set.documents.map(async ({ item, place, file, text }) => {
      const { sectionType, custom } = item.metadata!;
      return {
        place,
        file,
        title: item.title,
        ...(sectionType === undefined ? {} : { sectionType: sectionType.id }),
        ...(custom.targetfile === undefined ? {} : { targetFile: custom.targetfile }),
        text: textOf((await models({})).project, text),
      };
    }),
  );

/** Bare sections whose titles the layout numbers, as `1. Title`. */
function numbered(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { prefix: { text: '<$n>. ' } };
}

/** Bare sections whose titles the layout numbers with nothing between, as `1Title`. */
function tightNumbers(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { prefix: { text: '<$n>' } };
}

/** Bare sections whose titles the layout numbers by their level, as `2.1 Title`. */
function levelNumbers(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { prefix: { text: '<$hn> ' } };
}

/** Bare sections whose titles each take one hash, whatever their level. */
function oneHash(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
}

/** The fixture's Part folder, the Draft's first item, with no metadata, so no heading of its own. */
function bareFolder(scrivx: Scrivx) {
  delete scrivx.binder[0]!.children[0]!.metadata;
}

/** Bare sections, whose layouts write "Chapter: " before a Heading's title, and "Section: " before a Section's. */
function chapters(format: Scrformat) {
  bare(format);
  layouts(format).heading.titles = { prefix: { text: 'Chapter: ' } };
  layouts(format).textSection.titles = { prefix: { text: 'Section: ' } };
}

/** Bare sections, whose headings the format closes with hashes. */
function closing(format: Scrformat) {
  bare(format);
  mmd(format).addClosingHashesToTitles = true;
}

/** Bare sections that write no titles. */
function untitled(format: Scrformat) {
  bare(format);
  layouts(format).textSection.include = { text: true };
}

/** A contents filter that keeps only the items with the label Blue. */
function keepBlue(settings: CompileXml) {
  settings.projectSettings.content!.filter = {
    state: 'On',
    exclude: false,
    type: 'Label',
    label: '1',
  };
}

/** A list collection, Kept, which holds A, B, G and H, each where the binder holds it. */
function inCollection(scrivx: Scrivx) {
  const held = new Set(flatten(scrivx.binder).map(({ id }) => id));
  const binderIds = ['A', 'B', 'G', 'H'].filter((id) => held.has(id));
  scrivx.collections = [
    { type: 'Arbitrary', id: 'C1', color: [0, 0, 0], title: 'Kept', binderIds },
  ];
}

/** The compile group taken as a complete manuscript, as a compile of a collection needs. */
function asComplete(settings: CompileXml) {
  settings.projectSettings.content!.treatAsComplete = true;
}

/** A search collection, Kept, whose results are A, B and G. */
function inSearch(scrivx: Scrivx) {
  scrivx.collections = [
    {
      type: 'SavedSearch',
      id: 'C1',
      color: [0, 0, 0],
      title: 'Kept',
      searchSettings: {
        operator: 'Any',
        type: 'Text',
        caseSensitive: false,
        ignoreDiacritics: false,
        search: 'para bee gee',
      },
    },
  ];
}

/** A contents filter that keeps only the items in the collection Kept. */
function keepCollection(settings: CompileXml) {
  settings.projectSettings.content!.filter = {
    state: 'On',
    exclude: false,
    type: 'Collection',
    collectionId: 'C1',
  };
}

/** Items in a folder, Part. */
const inPart = (children: ItemSpec[]): ItemSpec[] => [
  { id: 'P', type: 'Folder', title: 'Part', children },
];

/** The new item that the edits below add: Gamma, with its text. */
const GAMMA: ItemSpec = { id: 'G', title: 'Gamma', text: 'Gee text' };

/**
 * The change set of an edit made in the project: the committed project's items, and the compile
 * to one file of the project with the edit, `edited`, from the same settings.
 */
async function editSet(
  items: ItemSpec[],
  edited: ItemSpec[],
  fixture: Partial<FixtureOptions> = { format: bare },
  options: UncompileOptions = {},
): Promise<ChangeSet> {
  const { committed, project } = await models({ items, fixture });
  const markdown = await compileModel(
    await readModel(await fixtureProject({ ...fixture, items: edited })),
    options,
  );
  return await uncompile(
    { committed, project, output: 'out.md', read: async () => markdown },
    options,
  );
}

/**
 * The change set of an edit that no state of the project compiles to: the compile of the project
 * with `edited` as its items, from the same settings, which `change` then changes.
 */
async function editedSet(
  edited: ItemSpec[],
  change: (compiled: string) => string,
): Promise<ChangeSet> {
  const { committed, project } = await models({});
  const markdown = change(
    await compileModel(await readModel(await fixtureProject({ format: bare, items: edited }))),
  );
  return await uncompile({ committed, project, output: 'out.md', read: async () => markdown });
}

/** A compile to many files, from a project's items, by path in `docs`. */
const docsFiles = async (items: ItemSpec[], fixture: Partial<FixtureOptions> = { format: bare }) =>
  new Map(
    (
      await compileFiles(await readModel(await fixtureProject({ ...fixture, items })), 'targetfile')
    ).files.map(({ name, text }) => [`docs/${name}`, text]),
  );

/**
 * The change set of an edit made in a project that compiles to many files in `docs`, whose files
 * `change` then changes, as a move in git does. The compile writes to `output`, `docs` as given.
 */
async function editFilesSet(
  items: ItemSpec[],
  edited: ItemSpec[],
  change: (files: Map<string, string>) => Pick<UncompileInput, 'moved'> = () => ({}),
  output = 'docs',
): Promise<ChangeSet> {
  const { committed, project } = await models({ items });
  const files = await docsFiles(edited);
  return await uncompile({
    committed,
    project,
    output,
    read: async (file) => files.get(file),
    ...change(files),
  });
}

/** The fixes of a section that went, where both compile to the file and it has no subdocuments. */
const BOTH_FIXES = [{ fix: 'trash', moves: [] }, { fix: 'exclude' }];

/** The reasons of each change of the change set's first file. */
const reasonsOf = (set: ChangeSet) => set.files[0]!.changes.map(({ noMapBack }) => noMapBack);

/** A project whose items `ids`, or all of them, have no metadata, compiled with this scope. */
const withNone = (scope: string, ...ids: string[]): Partial<FixtureOptions> => ({
  format: bare,
  compile: (settings) => void (settings.projectSettings.content!.scope = scope),
  scrivx: (project) => {
    for (const item of flatten(project.binder)) {
      if (ids.length === 0 || ids.includes(item.id)) {
        delete item.metadata;
      }
    }
  },
});

describe('uncompile, new items made in the project', () => {
  it('gives a new item after another as a new document after it, with no section type pinned', async () => {
    const set = await editSet(ITEMS, [...ITEMS, GAMMA]);
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'B' }, file: 'out.md', title: 'Gamma', text: ['Gee text'] },
    ]);
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([0, 0]);
  });

  it('gives an item split in two as a new document that takes the rest of its text', async () => {
    const split = [
      { ...ITEMS[0]!, text: 'First para' },
      { ...GAMMA, text: 'Second para' },
    ];
    const set = await editSet(ITEMS, [...split, ITEMS[1]!]);
    expect(
      (await documentsOf(set)).map(({ place, title, text }) => ({ place, title, text })),
    ).toEqual([{ place: { after: 'A' }, title: 'Gamma', text: ['Second para'] }]);
    expect(await itemText(set, 'A')).toEqual(['First para']);
  });

  it('gives an item split in three as new documents in order, each after the one before', async () => {
    const items = [{ ...ITEMS[0]!, text: 'P1\\par\\par P2\\par\\par P3' }, ITEMS[1]!];
    const edited = [
      { ...ITEMS[0]!, text: 'P1' },
      { id: 'ONE', title: 'One', text: 'P2' },
      { id: 'TWO', title: 'Two', text: 'P3' },
      ITEMS[1]!,
    ];
    const set = await editSet(items, edited);
    const [one] = set.documents;
    expect(
      (await documentsOf(set)).map(({ place, title, text }) => ({ place, title, text })),
    ).toEqual([
      { place: { after: 'A' }, title: 'One', text: ['P2'] },
      { place: { after: one!.item.id }, title: 'Two', text: ['P3'] },
    ]);
    expect(textOf((await models({ items })).project, set.items[0]!.text!.document)).toEqual(['P1']);
  });

  it('gives a new chapter with sections under it as a document with its subdocuments', async () => {
    const chapter: ItemSpec = {
      id: 'CH',
      title: 'Chapter',
      text: 'Opening',
      children: [{ id: 'S', title: 'Section', text: 'Sec text' }],
    };
    const set = await editSet(ITEMS, [...ITEMS, chapter]);
    const [made] = set.documents;
    expect(
      (await documentsOf(set)).map(({ place, title, text }) => ({ place, title, text })),
    ).toEqual([
      { place: { after: 'B' }, title: 'Chapter', text: ['Opening'] },
      { place: { under: made!.item.id }, title: 'Section', text: ['Sec text'] },
    ]);
  });

  it('gives a subsection of a leaf page, which its level writes as ###, as its subdocument', async () => {
    const fixture = { format: bare, scrivx: bareFolder };
    const set = await editSet(
      inPart(ITEMS),
      inPart([ITEMS[0]!, { ...ITEMS[1]!, children: [GAMMA] }]),
      fixture,
    );
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { under: 'B' }, title: 'Gamma' },
    ]);
  });

  it('puts a new item between two in a folder after the one before it, not after the folder', async () => {
    const set = await editSet(inPart(ITEMS), inPart([ITEMS[0]!, GAMMA, ITEMS[1]!]));
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
    ]);
  });

  it('pins a section type only where an item at its place would get another', async () => {
    const typed = ITEMS.map((item) => ({ ...item, section: 'T-HEADING' }));
    const set = await editSet(typed, [...typed, { ...GAMMA, section: 'T-HEADING' }], {
      format: chapters,
    });
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'B' }, file: 'out.md', title: 'Gamma', sectionType: 'T-HEADING', text: [] },
    ]);
  });

  it('gives a new item in a run of numbered titles as one, and the numbers after it as its own', async () => {
    const set = await editSet(ITEMS, [ITEMS[0]!, GAMMA, ITEMS[1]!], { format: numbered });
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
    ]);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([undefined, undefined, undefined]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([0, 0, 0]);
  });

  it('gives a new chapter before a numbered section as one, and the number it changes as its own', async () => {
    const book: ItemSpec[] = [
      { id: 'ONE', title: 'One', text: 'One text' },
      { id: 'TWO', title: 'Two', text: 'Two text', children: [ITEMS[1]!] },
    ];
    const fixture = { format: levelNumbers };
    const edited = [book[0]!, { id: 'NEW', title: 'New', text: 'New text' }, book[1]!];
    expect(
      await compileModel(await readModel(await fixtureProject({ ...fixture, items: edited }))),
    ).toBe(
      '# 1 One\n\nOne text\n\n# 2 New\n\nNew text\n\n# 3 Two\n\nTwo text\n\n## 3.1 Beta\n\nBee text',
    );
    const set = await editSet(book, edited, fixture);
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'ONE' }, file: 'out.md', title: 'New', text: ['New text'] },
    ]);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([undefined, undefined, undefined, undefined]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([0, 0, 0, 0]);
  });

  it('reads a numbered title as the compile writes it, where no separator follows the number', async () => {
    const set = await editSet(ITEMS, [ITEMS[0]!, GAMMA, ITEMS[1]!], { format: tightNumbers });
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
    ]);
    expect(set.items).toEqual([]);
  });

  it('reads a new title between the hashes that the format closes headings with', async () => {
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], { format: closing });
    expect(set.documents.map(({ item }) => item.title)).toEqual(['Gamma']);
  });

  it('gives the line a new item adds to a table of contents as its own', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const set = await editSet([index, ...ITEMS], [index, ...ITEMS, GAMMA]);
    expect(set.documents.map(({ item }) => item.title)).toEqual(['Gamma']);
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([0, 0, 0]);
  });

  it('gives a new item the label, status and compile flag the compile filter reads', async () => {
    const labelled = ITEMS.map((item) => ({ ...item, label: '1', status: '2' }));
    const set = await editSet(labelled, [...labelled, { ...GAMMA, label: '1', status: '2' }], {
      format: bare,
      compile: keepBlue,
    });
    const { labelId, statusId, includeInCompile } = set.documents[0]!.item.metadata!;
    expect({ labelId, statusId, includeInCompile }).toEqual({
      labelId: '1',
      statusId: '2',
      includeInCompile: true,
    });
  });

  it.each(['All', 'Excluded'])(
    'gives a new document beside items with no metadata none, with the scope %s',
    async (scope) => {
      const set = await editSet(ITEMS, [...ITEMS, GAMMA], withNone(scope));
      expect(set.documents.map(({ item }) => [item.title, item.metadata])).toEqual([
        ['Gamma', undefined],
      ]);
    },
  );

  it('gives a new document after a folder with no metadata, which the compile leaves out, as included', async () => {
    const part: ItemSpec = { id: 'PART', title: 'Part', type: 'Folder', children: ITEMS };
    const set = await editSet([part], [part, GAMMA], withNone('Included', 'PART'));
    const [made] = set.documents;
    expect([made?.place, made?.item.metadata?.includeInCompile]).toEqual([{ after: 'PART' }, true]);
  });

  it('gives the new document in place of an item with no metadata none, in a compile of every document', async () => {
    const xray: ItemSpec = { id: 'X', title: 'Xray', text: 'Ex text' };
    const set = await editSet(ITEMS, [ITEMS[0]!, xray], withNone('All'));
    const [tie] = set.ties;
    expect(tie?.replace.document.item.title).toBe('Xray');
    expect(tie?.replace.document.item).not.toHaveProperty('metadata');
  });

  it('gives a new item the list collections of the item beside it, which the filter reads', async () => {
    const fixture = { format: bare, scrivx: inCollection, compile: keepCollection };
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], fixture);
    expect(
      set.documents.map(({ item, collections }) => ({ title: item.title, collections })),
    ).toEqual([{ title: 'Gamma', collections: ['C1'] }]);
    expect(reasonsOf(set)).toEqual([undefined, undefined]);
  });

  it('puts each new item that joins a collection beside one item after those before it', async () => {
    const fixture = { format: bare, scrivx: inCollection, compile: keepCollection };
    const eta: ItemSpec = { id: 'H', title: 'Eta', text: 'Ee text' };
    const set = await editSet(
      ITEMS,
      [ITEMS[0]!, { ...ITEMS[1]!, children: [GAMMA] }, eta],
      fixture,
    );
    expect(
      set.documents.map(({ item, place, collections }) => ({
        title: item.title,
        place,
        collections,
      })),
    ).toEqual([
      { title: 'Gamma', place: { under: 'B' }, collections: ['C1'] },
      { title: 'Eta', place: { after: 'B' }, collections: ['C1'] },
    ]);
  });

  it('renumbers a title in a compile filtered by a list collection, as the new item before it joins it', async () => {
    const fixture = { format: numbered, scrivx: inCollection, compile: keepCollection };
    const set = await editSet(ITEMS, [ITEMS[0]!, GAMMA, ITEMS[1]!], fixture);
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
    ]);
    expect(set.items).toEqual([]);
  });

  it('includes a new item in a compile of a collection it joins, whose one level leaves its place open', async () => {
    const fixture = { format: bare, scrivx: inCollection, compile: asComplete };
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], fixture, {
      group: { kind: 'collection', id: 'C1' },
    });
    expect(reasonsOf(set)[0]).toEqual([
      {
        reason: 'several-places',
        places: [{ under: 'B' }, { after: 'B' }],
        layouts: ['Text Section'],
      },
    ]);
  });

  it('gives a new item that a filter by a search collection leaves out as one', async () => {
    const fixture = { format: bare, scrivx: inSearch, compile: keepCollection };
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], fixture);
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)).toEqual([[{ reason: 'filtered-out' }], [{ reason: 'filtered-out' }]]);
  });

  it('gives a heading that a fixed Number of hashes writes at two places as one that cannot map back', async () => {
    const set = await editSet(ITEMS, [ITEMS[0]!, { ...ITEMS[1]!, children: [GAMMA] }], {
      format: oneHash,
    });
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)[0]).toEqual([
      {
        reason: 'several-places',
        places: [{ under: 'B' }, { after: 'B' }],
        layouts: ['Text Section'],
      },
    ]);
  });

  it('gives a new title in a layout that writes capitals as one whose case is lost', async () => {
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], { format: cased });
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)[0]).toEqual([{ reason: 'title-case', layout: 'Text Section' }]);
  });

  it('offers the move of the subdocuments after a new heading into the new document', async () => {
    const items: ItemSpec[] = [
      { ...ITEMS[0]!, children: [{ id: 'C', title: 'Child', text: 'Sea text' }] },
      ITEMS[1]!,
    ];
    const edited: ItemSpec[] = [
      { ...ITEMS[0]!, text: 'First para' },
      { ...GAMMA, text: 'Second para', children: items[0]!.children },
      ITEMS[1]!,
    ];
    const set = await editSet(items, edited);
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)[0]).toEqual([{ reason: 'binder-move', items: ['C'] }]);
  });
});

/** Why a change that compiles otherwise cannot map back, with the fixture's steps that run one way. */
const OTHERWISE: NoMapBack[] = [
  { reason: 'compiles-otherwise' },
  { reason: 'left-out', option: 'removeAnnotations' },
  { reason: 'left-out', option: 'removeComments' },
  { reason: 'left-out', option: 'removeFootnotes' },
  { reason: 'placeholders' },
  { reason: 'smart-punctuation' },
];

/** A paragraph in the style Heading 1, which the format writes after `# `. */
const headingPara = (text: string) => `<$Scr_Ps::0>${text}<!$Scr_Ps::0>`;

/** B with a paragraph in Heading 1 after its text, as the item holds it. */
const HEADED: ItemSpec[] = [
  ITEMS[0]!,
  { ...ITEMS[1]!, text: `Bee text${PARA}${PARA}${headingPara('Gamma')}`, styles: [STYLES.heading] },
];

/** The items with A split in two after its first paragraph: A, then Gamma with the rest. */
const splitA = (rest: string, a = 'First para'): ItemSpec[] => [
  { ...ITEMS[0]!, text: a },
  { ...GAMMA, text: rest },
  ITEMS[1]!,
];

describe('uncompile, new headings in an item made in the project', () => {
  it('keeps a heading that no layout writes at its place as text of the item it is in', async () => {
    const set = await editSet(ITEMS, HEADED, { format: cased });
    expect(set.documents).toEqual([]);
    expect(set.items.map(({ item }) => item)).toEqual(['B']);
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'Gamma']);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([undefined]);
  });

  it('keeps a heading as text where the layouts write no titles', async () => {
    const set = await editSet(ITEMS, HEADED, { format: untitled });
    expect(set.documents).toEqual([]);
    expect(set.items.map(({ item }) => item)).toEqual(['B']);
  });

  it('leaves out of a new document a block of the item after its heading that went', async () => {
    const items = [{ ...ITEMS[0]!, text: 'P1\\par\\par P2\\par\\par P3' }, ITEMS[1]!];
    const set = await editSet(items, splitA('P2', 'P1'));
    expect((await documentsOf(set)).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Gamma', text: ['P2'] },
    ]);
    expect(textOf((await models({ items })).project, set.items[0]!.text!.document)).toEqual(['P1']);
  });

  it('keeps the blocks before a new heading as text of the item before it', async () => {
    const edited = [
      ITEMS[0]!,
      { ...ITEMS[1]!, text: 'Bee text\\par\\par More' },
      { ...GAMMA, text: '' },
    ];
    const set = await editSet(ITEMS, edited);
    expect(await itemText(set, 'B')).toEqual(['Bee text', '', 'More']);
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'B' }, file: 'out.md', title: 'Gamma', text: [] },
    ]);
  });

  it('keeps a heading that no place writes inside a new document as its text', async () => {
    const gamma = {
      ...GAMMA,
      text: `${headingPara('Deep')}${PARA}${PARA}Gee`,
      styles: [STYLES.heading],
    };
    const set = await editSet(ITEMS, [...ITEMS, gamma], { format: numbered });
    expect((await documentsOf(set)).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Gamma', text: ['Deep', '', 'Gee'] },
    ]);
  });

  it("leaves a change after a new document's text to its own item", async () => {
    const edited = splitA('Second para');
    edited[2] = { ...ITEMS[1]!, text: 'Bee words' };
    const set = await editSet(ITEMS, edited);
    expect((await documentsOf(set)).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Gamma', text: ['Second para'] },
    ]);
    expect(await itemText(set, 'B')).toEqual(['Bee words']);
  });

  it('brings the changes to the rest of a split item into the new document', async () => {
    const set = await editSet(ITEMS, splitA('New\\par\\par Second paragraph'));
    expect((await documentsOf(set)).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Gamma', text: ['New', '', 'Second paragraph'] },
    ]);
    expect(await itemText(set, 'A')).toEqual(['First para']);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([0, 0, 0]);
  });

  it('gives a new heading after an item the project no longer holds as one that cannot map back', async () => {
    const { committed, project } = await models({ now: [ITEMS[0]!] });
    const markdown = await compileModel(
      await readModel(await fixtureProject({ format: bare, items: [...ITEMS, GAMMA] })),
    );
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => markdown,
    });
    expect(reasonsOf(set)).toEqual([
      [{ reason: 'not-in-project' }],
      [{ reason: 'not-in-project' }],
    ]);
  });

  it("gives a new document whose text the item's text cannot take as refused", async () => {
    const set = await editedSet([...ITEMS, GAMMA], replaced('Gee text', '- one\n\n  ---'));
    expect(set.documents).toEqual([]);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack?.[0]?.reason)).toEqual([
      'refused',
      'refused',
      'refused',
    ]);
  });

  it('gives new documents that compile to other text as ones that compile otherwise', async () => {
    const set = await editedSet([...ITEMS, GAMMA], replaced('Gee text', 'Gee **bold**'));
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)[0]![0]).toEqual({ reason: 'compiles-otherwise' });
  });

  it("leaves a new document's notes empty where the layout writes notes", async () => {
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], { format: withNotes });
    expect((await documentsOf(set)).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Gamma', text: ['Gee text'] },
    ]);
  });

  it('keeps a new heading before the first document as text that follows no document', async () => {
    const set = await editSet(ITEMS, [{ id: 'PRE', title: 'Preface', text: '' }, ...ITEMS]);
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)).toEqual([[{ reason: 'before-sections' }]]);
  });

  it("pairs an item's heading with the one that holds its title as the compile writes it at that place", async () => {
    const notes: ItemSpec = { id: 'N', title: 'Beta notes', text: 'Note text' };
    const set = await editSet(ITEMS, [ITEMS[0]!, notes, ITEMS[1]!], { format: numbered });
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'A' }, file: 'out.md', title: 'Beta notes', text: ['Note text'] },
    ]);
    expect(set.items).toEqual([]);
  });

  it("gives an item's heading whose title more than one new heading holds as one that cannot map back", async () => {
    const twin: ItemSpec = { id: 'T', title: 'Beta', text: '' };
    const set = await editSet(ITEMS, [ITEMS[0]!, GAMMA, twin, ITEMS[1]!], { format: numbered });
    const unsure = [{ reason: 'several-headings' }];
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'A' }, file: 'out.md', title: 'Gamma', text: ['Gee text'] },
    ]);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([undefined, undefined, unsure, unsure]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([
      0,
      0,
      undefined,
      undefined,
    ]);
    expect(set.files[0]!.changes.map(({ unsure: doubt }) => doubt)).toEqual([
      undefined,
      undefined,
      true,
      true,
    ]);
  });

  it('gives the text after a heading whose pairing cannot be told as one that cannot map back', async () => {
    const twin: ItemSpec = { id: 'T', title: 'Beta', text: 'Twin text' };
    const set = await editSet(ITEMS, [ITEMS[0]!, GAMMA, twin, ITEMS[1]!], { format: numbered });
    const unsure = [{ reason: 'several-headings' }];
    expect((await documentsOf(set)).map(({ title }) => title)).toEqual(['Gamma']);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([undefined, undefined, unsure, unsure, unsure]);
    expect(set.files[0]!.changes.map(({ unsure: doubt }) => doubt)).toEqual([
      undefined,
      undefined,
      true,
      true,
      true,
    ]);
  });

  it('gives a numbered section that went as a tie, with the number of the section after it', async () => {
    const set = await editSet(ITEMS, [ITEMS[1]!], { format: numbered });
    const tie = [{ reason: 'section-gone', item: 'A', fixes: BOTH_FIXES }];
    expect(set.documents).toEqual([]);
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'title', item: 'A', exact: true }, noMapBack: tie },
      { part: { kind: 'text', item: 'A' }, noMapBack: tie },
      { part: { kind: 'text', item: 'A' }, noMapBack: tie },
      { part: { kind: 'layout', item: 'B' }, noMapBack: tie },
    ]);
  });

  it('gives a section that went by hand as a tie on its own, where the compile without it numbers the next otherwise', async () => {
    const charlie: ItemSpec = { id: 'C', title: 'Charlie', text: 'Cee text' };
    const set = await changeSet(replaced('# 2. Beta\n\nBee text\n\n', ''), {
      items: [...ITEMS, charlie],
      fixture: { format: numbered },
    });
    const tie = [{ reason: 'section-gone', item: 'B', fixes: [] }];
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'title', item: 'B', exact: true }, noMapBack: tie },
      { part: { kind: 'text', item: 'B' }, noMapBack: tie },
    ]);
  });

  it('offers only the Trash fix of a section that went where its subdocument moves out to its place', async () => {
    const kid: ItemSpec = { id: 'K', title: 'Kid', text: 'Kid text' };
    const items = [ITEMS[0]!, { ...ITEMS[1]!, children: [kid] }];
    const set = await changeSet([ITEMS[0]!, kid], { items });
    const tie = [
      {
        reason: 'section-gone',
        item: 'B',
        fixes: [{ fix: 'trash', moves: [{ item: 'K', place: 'B' }] }],
      },
    ];
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual(set.files[0]!.changes.map(() => tie));
  });

  it('places a new heading in the project with the Trash fix, where only that fix compiles to the file', async () => {
    const kid: ItemSpec = { id: 'K', title: 'Kid', text: 'Kid text' };
    const items = [ITEMS[0]!, { ...ITEMS[1]!, children: [kid] }];
    const edited = [ITEMS[0]!, { ...kid, children: [GAMMA] }];
    const set = await changeSet(edited, { items });
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { under: 'K' }, title: 'Gamma' },
    ]);
  });

  it('offers the Trash fix of a section that went only where its subdocuments that stay compile in its place', async () => {
    const kid: ItemSpec = { id: 'K', title: 'Kid', text: 'Kid text' };
    const items = [ITEMS[0]!, { ...ITEMS[1]!, children: [kid] }];
    const set = await changeSet(itemChanged(items, 'B', { include: false }), { items });
    const tie = [{ reason: 'section-gone', item: 'B', fixes: [{ fix: 'exclude' }] }];
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }))).toEqual([
      { part: { kind: 'title', item: 'B', exact: true }, noMapBack: tie },
      { part: { kind: 'text', item: 'B' }, noMapBack: tie },
    ]);
  });

  it.each(['after', 'under'])(
    'anchors a new heading %s an item that a tie replaces on the replacement, in the replace fix',
    async (side) => {
      const bravo = { ...ITEMS[1]!, title: 'Bravo', text: 'Bee words' };
      const edited =
        side === 'after' ? [ITEMS[0]!, bravo, GAMMA] : [ITEMS[0]!, { ...bravo, children: [GAMMA] }];
      const set = await changeSet(edited);
      expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
        { place: { [side]: 'B' }, title: 'Gamma' },
      ]);
      expect(set.ties).toHaveLength(1);
      const { replace } = set.ties[0]!;
      expect(replace.document.item.title).toBe('Bravo');
      expect(replace.places).toEqual([
        { document: 0, place: { [side]: replace.document.item.id } },
      ]);
    },
  );
  it('places a new heading after the item it follows, without a section that went before it', async () => {
    const charlie: ItemSpec = { id: 'C', title: 'Charlie', text: 'Cee text' };
    const set = await editSet([...ITEMS, charlie], [ITEMS[0]!, charlie, GAMMA], {
      format: numbered,
    });
    const tie = [{ reason: 'section-gone', item: 'B', fixes: BOTH_FIXES }];
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'C' }, file: 'out.md', title: 'Gamma', text: ['Gee text'] },
    ]);
    expect(set.items).toEqual([]);
    expect(
      set.files[0]!.changes.map(({ part, noMapBack, document }) => ({ part, noMapBack, document })),
    ).toEqual([
      { part: { kind: 'title', item: 'B', exact: true }, noMapBack: tie, document: undefined },
      { part: { kind: 'text', item: 'B' }, noMapBack: tie, document: undefined },
      { part: { kind: 'layout', item: 'C' }, noMapBack: tie, document: undefined },
      { part: { kind: 'text', item: 'C' }, noMapBack: undefined, document: 0 },
      { part: { kind: 'text', item: 'C' }, noMapBack: undefined, document: 0 },
    ]);
  });

  it.each(['All', 'Excluded'])(
    'reads the section after one that went as a compile without it writes it, with the scope %s',
    async (scope) => {
      const items = ITEMS.map((item) => ({ ...item, include: scope === 'All' }));
      const compile = (settings: CompileXml) =>
        void (settings.projectSettings.content!.scope = scope);
      const set = await editSet(items, [items[1]!], { format: numbered, compile });
      expect(set.items).toEqual([]);
      expect(set.files[0]!.changes.map(({ part }) => part.kind)).toEqual([
        'title',
        'text',
        'text',
        'layout',
      ]);
      // Include in Compile takes no item out in either scope, so only the Trash is a fix.
      const fixes = [{ fix: 'trash', moves: [] }];
      const tie = [{ reason: 'section-gone', item: 'A', fixes }];
      expect(reasonsOf(set)).toEqual([tie, tie, tie, tie]);
    },
  );

  it('decides the new documents after each item in reading order, with those before them', async () => {
    const delta: ItemSpec = { id: 'D', title: 'Delta', text: 'Dee text' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const edited = [ITEMS[0]!, GAMMA, ITEMS[1]!, epsilon, delta];
    const set = await editSet([...ITEMS, delta], edited, { format: numbered });
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'A' }, file: 'out.md', title: 'Gamma', text: ['Gee text'] },
      { place: { after: 'B' }, file: 'out.md', title: 'Epsilon', text: ['Eps text'] },
    ]);
    expect(set.items).toEqual([]);
    // Delta's number takes both new documents, and neither alone writes it.
    const several = [{ reason: 'several-documents' }];
    expect(reasonsOf(set)).toEqual([...Array(5).fill(undefined), several]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([
      0,
      0,
      0,
      1,
      1,
      undefined,
    ]);
  });

  it('places a new heading after one that stands for an item that went, renumbered, after that item', async () => {
    const beta = { ...ITEMS[1]!, text: '' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const set = await editSet([ITEMS[0]!, beta], [ITEMS[0]!, GAMMA, beta, epsilon], {
      format: numbered,
    });
    expect(await documentsOf(set)).toEqual([
      { place: { after: 'A' }, file: 'out.md', title: 'Gamma', text: ['Gee text'] },
      { place: { after: 'B' }, file: 'out.md', title: 'Epsilon', text: ['Eps text'] },
    ]);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual(Array(5).fill(undefined));
  });

  it('gives a heading that went, which more than one heading that came could be, renamed, as one that cannot map back', async () => {
    const set = await changeSet(
      inPart([ITEMS[0]!, { id: 'N', title: 'New', text: '' }, { ...ITEMS[1]!, title: 'Bravo' }]),
      {
        items: inPart(ITEMS),
        fixture: { format: bare, scrivx: bareFolder },
      },
    );
    const unsure = [{ reason: 'several-headings' }];
    expect(set.documents).toEqual([]);
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([unsure, unsure, unsure]);
  });

  it('gives a heading that stays, where a heading with its title went beside it, as one that cannot map back', async () => {
    const first: ItemSpec = { id: 'N1', title: 'Notes', text: 'a' };
    const second: ItemSpec = { id: 'N2', title: 'Notes', text: 'b' };
    const set = await editSet([ITEMS[0]!, first, second], [ITEMS[0]!, second], {
      format: numbered,
    });
    const unsure = [{ reason: 'several-headings' }];
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ part }) => part)).toEqual([
      { kind: 'text', item: 'N1' },
      { kind: 'title', item: 'N2', exact: true },
    ]);
    expect(reasonsOf(set)).toEqual([unsure, unsure]);
  });

  it('gives a new heading that holds the titles of more than one heading that went as one that cannot map back, and the new headings before it as new documents', async () => {
    const first: ItemSpec = { id: 'N1', title: 'Notes', text: '' };
    const second: ItemSpec = { id: 'N2', title: 'Notes', text: '' };
    const eta: ItemSpec = { id: 'H', title: 'Eta', text: 'Eta text' };
    const set = await editSet([ITEMS[0]!, first, second], [ITEMS[0]!, GAMMA, eta, second], {
      format: numbered,
    });
    const unsure = [{ reason: 'several-headings' }];
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
      { place: { after: set.documents[0]!.item.id }, title: 'Eta' },
    ]);
    expect(set.files[0]!.changes.map(({ part, unsure: doubt }) => ({ part, doubt }))).toEqual([
      { part: { kind: 'text', item: 'A' }, doubt: undefined },
      { part: { kind: 'text', item: 'A' }, doubt: undefined },
      { part: { kind: 'text', item: 'A' }, doubt: undefined },
      { part: { kind: 'text', item: 'A' }, doubt: undefined },
      { part: { kind: 'layout', item: 'N1' }, doubt: true },
      { part: { kind: 'title', item: 'N2', exact: true }, doubt: true },
    ]);
    // Gamma and Eta compile to the file with either item that went taken out of the project.
    expect(reasonsOf(set)).toEqual([undefined, undefined, undefined, undefined, unsure, unsure]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([
      0,
      0,
      1,
      1,
      undefined,
      undefined,
    ]);
  });

  it('refuses only the new documents after an item that compile otherwise, and keeps those after another', async () => {
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const set = await editedSet(
      [ITEMS[0]!, GAMMA, ITEMS[1]!, epsilon],
      replaced('Gee text', 'Gee **bold**'),
    );
    expect((await documentsOf(set)).map(({ place, title }) => ({ place, title }))).toEqual([
      { place: { after: 'B' }, title: 'Epsilon' },
    ]);
    expect(reasonsOf(set)).toEqual([OTHERWISE, OTHERWISE, undefined, undefined]);
    expect(set.files[0]!.changes.map(({ document }) => document)).toEqual([
      undefined,
      undefined,
      0,
      0,
    ]);
  });

  it('gives a line of a table of contents before more than one new document as unsure which made it', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const set = await editSet([index, ...ITEMS], [index, ITEMS[0]!, GAMMA, ITEMS[1]!, epsilon]);
    expect(set.documents.map(({ item }) => item.title)).toEqual(['Gamma', 'Epsilon']);
    expect(set.items).toEqual([]);
    const changes = set.files[0]!.changes;
    expect(changes[0]).toMatchObject({ noMapBack: [{ reason: 'several-documents' }] });
    expect(changes[0]!.document).toBeUndefined();
    expect(changes.slice(1).map(({ document }) => document)).toEqual([0, 0, 1, 1]);
  });

  it('gives a line of a table of contents that more than one new document writes as unsure which made it', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const set = await editSet([...ITEMS, index], [ITEMS[0]!, GAMMA, ITEMS[1]!, epsilon, index]);
    expect(set.documents.map(({ item }) => item.title)).toEqual(['Gamma', 'Epsilon']);
    const changes = set.files[0]!.changes;
    expect(changes.map(({ document }) => document)).toEqual([0, 0, 1, 1, undefined]);
    expect(changes.at(-1)!.noMapBack).toEqual([{ reason: 'several-documents' }]);
  });

  it('gives a line of a table of contents that a chain of new documents writes to the last of the chain', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const set = await editSet([...ITEMS, index], [...ITEMS, GAMMA, epsilon, index]);
    expect(set.documents.map(({ item, place }) => [item.title, place])).toEqual([
      ['Gamma', { after: 'B' }],
      ['Epsilon', { after: set.documents[0]!.item.id }],
    ]);
    // Epsilon goes after Gamma, and Gamma without Epsilon writes another line: only Epsilon writes it.
    const toc = set.files[0]!.changes.at(-1)!;
    expect(toc.noMapBack).toBeUndefined();
    expect(toc.document).toBe(1);
  });

  it('refuses the new documents that write a table of contents with a group that compiles otherwise, for that block', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const { committed, project } = await models({ items: [index, ...ITEMS] });
    const edited = [index, ITEMS[0]!, GAMMA, ITEMS[1]!, epsilon];
    const compiled = await compileModel(
      await readModel(await fixtureProject({ format: bare, items: edited })),
    );
    const markdown = replaced('Gee text', 'Gee **bold**')(compiled);
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => markdown,
    });
    expect(set.documents).toEqual([]);
    const reasons = set.files[0]!.changes.map(({ part, noMapBack }) => [part, noMapBack?.[0]]);
    const toc = set.files[0]!.changes[0]!.was!;
    expect(reasons.slice(1)).toEqual([
      [{ kind: 'text', item: 'A' }, { reason: 'compiles-otherwise' }],
      [{ kind: 'text', item: 'A' }, { reason: 'compiles-otherwise' }],
      [
        { kind: 'text', item: 'B' },
        { reason: 'shared-block', was: toc, refused: 'A' },
      ],
      [
        { kind: 'text', item: 'B' },
        { reason: 'shared-block', was: toc, refused: 'A' },
      ],
    ]);
  });

  it('gives a group that writes a table of contents with a refused group, and a number of its own, both reasons', async () => {
    const index: ItemSpec = { id: 'I', title: 'Index', text: '<$toc>' };
    const epsilon: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
    const fixture = { format: numbered };
    const { committed, project } = await models({ items: [index, ...ITEMS], fixture });
    const edited = [index, ITEMS[0]!, epsilon, ITEMS[1]!, GAMMA];
    const compiled = await compileModel(
      await readModel(await fixtureProject({ ...fixture, items: edited })),
    );
    const markdown = replaced(
      'Gee text',
      'Gee **bold**',
    )(replaced('# 4. Beta', '# 3. Beta')(compiled));
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => markdown,
    });
    expect(set.documents).toEqual([]);
    const toc = set.files[0]!.changes[0]!.was!;
    const shared = { reason: 'shared-block', was: toc, refused: 'B' };
    const byItem = (item: string) =>
      set.files[0]!.changes.filter(({ part }) => part.kind === 'text' && part.item === item).map(
        ({ noMapBack }) => noMapBack,
      );
    expect(byItem('A')).toEqual([
      [...OTHERWISE, shared],
      [...OTHERWISE, shared],
    ]);
    expect(byItem('B')).toEqual([OTHERWISE, OTHERWISE]);
  });

  it('gives a title that a replacement row writes, and cannot run back, as one that compiles otherwise', async () => {
    const fixture: Partial<FixtureOptions> = {
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'e', with: 'E', regex: true, caseSensitive: true },
        ]),
    };
    const set = await editSet(ITEMS, [...ITEMS, GAMMA], fixture);
    const reasons = OTHERWISE.toSpliced(-1, 0, {
      reason: 'regular-expression',
      list: 'project',
      row: 0,
    });
    expect(set.documents).toEqual([]);
    expect(reasonsOf(set)).toEqual([reasons, reasons]);
  });
});

/** The reasons of each change to `b.md`, where it holds `text` and the project's `items` are as committed. */
async function changedFile(items: ItemSpec[], text: string) {
  const set = await editFilesSet(items, items, (files) => {
    files.set('docs/b.md', text);
    return {};
  });
  const changes = set.files.flatMap((file) => file.changes);
  return {
    set,
    reasons: changes.map(({ part, noMapBack }) => [part.kind, noMapBack?.[0]?.reason]),
  };
}

describe('uncompile, a file whose items all go', () => {
  const child: ItemSpec = { ...GAMMA, custom: { targetfile: 'b.md' } };

  it('gives its only item the new text, where the heading with the title went', async () => {
    const { set, reasons } = await changedFile(FILED, 'Words.');
    expect(reasons).toEqual([
      ['title', 'title-gone'],
      ['text', undefined],
    ]);
    expect(await itemText(set, 'B')).toEqual(['Words.']);
  });

  it('is a tie of a rename and a new document, where another heading and text came', async () => {
    const edited = itemChanged(FILED, 'B', { title: 'New', text: 'Words.' });
    const { set, reasons } = await changedFile(FILED, (await docsFiles(edited)).get('docs/b.md')!);
    expect(reasons).toEqual([
      ['title', 'renamed-or-new'],
      ['text', 'renamed-or-new'],
    ]);
    expect(
      set.ties.map(({ rename, replace }) => [rename.title, replace.document.item.title]),
    ).toEqual([[{ title: 'New' }, 'New']]);
  });

  it.each([
    ['one item', FILED],
    ['two items', [...FILED, child]],
  ])('says that each section went, where the file of %s is empty', async (_, items) => {
    const { set, reasons } = await changedFile(items, '');
    expect(new Set(reasons.map(([, reason]) => reason))).toEqual(new Set(['section-gone']));
    expect(reasons).toHaveLength(2 * (items.length - 1));
    expect(set.items).toEqual([]);
  });
});

/** An item whose text is front matter with these fields, in a style of the project or none. */
const frontItem = (fields: string[], more: Partial<ItemSpec> = {}): ItemSpec => ({
  id: 'F',
  title: '',
  text: ['---', ...fields, '---'].join(PARA),
  ...more,
});
/** The text of the front matter's item, and the reasons, where a piece of the file changes. */
async function editedFront(item: ItemSpec, edit: ItemSpec | [piece: string, put: string]) {
  const items = [item, { id: 'A', title: '', text: 'First para' }];
  const change = Array.isArray(edit) ? replaced(...edit) : [edit, items[1]!];
  const set = await changeSet(change, { items, fixture: { format: untitled } });
  return {
    text: set.items.length === 0 ? undefined : await itemText(set, 'F'),
    reasons: reasonsOf(set),
  };
}

describe('uncompile, a file that starts with front matter or a footnote', () => {
  it.each([
    ['a field that changed', ['title: New', 'name: x']],
    ['a field that came', ['title: Old', 'name: x', 'css: y']],
    ['a field that went', ['title: Old']],
    ['one that is no YAML now', ['title: [Old', 'name: x']],
  ])('brings back %s, as lines of the item', async (_, fields) => {
    const found = await editedFront(frontItem(['title: Old', 'name: x']), frontItem(fields));
    expect(found).toEqual({ text: ['---', ...fields, '---'], reasons: [undefined] });
  });

  it('brings back one field alone, which Markdown reads as a heading, and the text below it', async () => {
    const alone = await editedFront(frontItem(['title: Old']), frontItem(['title: New']));
    const item = frontItem(['title: Old']);
    const below = await editedFront(
      { ...item, text: `${item.text}${PARA}${PARA}Body text` },
      { ...item, text: `${frontItem(['title: New']).text}${PARA}${PARA}Some text` },
    );
    expect(alone.text).toEqual(['---', 'title: New', '---']);
    expect(below.text).toEqual(['---', 'title: New', '---', '', 'Some text']);
  });

  it('refuses an empty line in it, which ends the metadata for the compile', async () => {
    const found = await editedFront(frontItem(['title: Old', 'name: x']), ['name: x', '\nname: x']);
    expect(found.text).toBeUndefined();
    expect(found.reasons[0]![0]).toEqual({ reason: 'compiles-otherwise' });
  });

  it('keeps the style of its lines', async () => {
    const { text } = frontItem(['title: Old']);
    const styled = `<$Scr_Ps::0>${text}<!$Scr_Ps::0>`;
    const items = [frontItem([], { styles: [STYLES.bullets], text: styled })];
    const set = await changeSet([{ ...items[0]!, text: styled.replace('Old', 'New') }], {
      items,
      fixture: { format: untitled },
    });
    const { project } = await models({ items });
    const styles = readParagraphs(project.project, set.items[0]!.text!.document).map(
      ({ style }) => style,
    );
    expect(new Set(styles).size).toBe(1);
    expect(styles[0]).toBeDefined();
  });

  it('has no change where the fences went with the item, but the section', async () => {
    const found = await editedFront(frontItem(['title: Old']), ['---\ntitle: Old\n---\n\n', '']);
    expect(found.reasons.flat().map((each) => each?.reason)).toContain('section-gone');
  });

  it('reads the definition of a footnote at its start as a file without it, and stops on none', async () => {
    const items = [{ id: 'A', title: '', text: `Text${footnote('note')}.` }];
    const fixture: Partial<FixtureOptions> = {
      format: untitled,
      compile: (settings) => void (settings.projectSettings.options.removeFootnotes = false),
    };
    const unchanged = await changeSet(() => '[^1]: note\n\nText[^1].\n', { items, fixture });
    const changed = await changeSet(() => '[^1]: other\n\nText[^1].\n', { items, fixture });
    const emptied = await changeSet(() => '', { items, fixture });
    expect(unchanged.files).toEqual([]);
    expect(reasonsOf(changed)).toEqual([undefined]);
    expect(reasonsOf(emptied).map((each) => each?.[0]?.reason)).toEqual([
      'section-gone',
      'section-gone',
    ]);
  });
});

describe('uncompile, a byte order mark', () => {
  it.each([
    ['in the file', (file: string) => `\uFEFF${file}`, undefined],
    [
      'in the file and its base',
      (file: string) => `\uFEFF${file}`,
      (file: string) => `\uFEFF${file}`,
    ],
    [
      'with Windows line ends',
      (file: string) => `\uFEFF${file.replaceAll('\n', '\r\n')}`,
      undefined,
    ],
  ])('is no change %s', async (_, change, base) => {
    const items = [{ id: 'A', title: '', text: `First words${PARA}${PARA}Last words` }];
    const fixture: Partial<FixtureOptions> = { format: untitled };
    const set = await changeSet(change, { items, fixture }, base);
    const edit = await changeSet(
      (file) => change(file).replace('First', 'Other'),
      { items, fixture },
      base,
    );
    expect(set.files).toEqual([]);
    expect(await itemText(edit, 'A')).toEqual(['Other words', '', 'Last words']);
  });
});

describe('uncompile, files moved, new and gone', () => {
  it("gives a new item's document the TargetFile of the file's new path, where the file moved", async () => {
    const set = await editFilesSet(
      FILED,
      [...FILED, { ...GAMMA, custom: { targetfile: 'b.md' } }],
      (files) => {
        files.set('docs/moved/b2.md', files.get('docs/b.md')!);
        files.delete('docs/b.md');
        return { moved: [{ from: 'docs/b.md', to: 'docs/moved/b2.md' }] };
      },
    );
    expect(set.moved).toEqual([
      {
        from: 'docs/b.md',
        to: 'docs/moved/b2.md',
        items: [{ item: 'B', targetFile: 'moved/b2.md' }],
      },
    ]);
    expect(
      (await documentsOf(set)).map(({ place, file, targetFile }) => ({ place, file, targetFile })),
    ).toEqual([{ place: { after: 'B' }, file: 'docs/moved/b2.md', targetFile: 'moved/b2.md' }]);
  });

  it('gives a subdocument the TargetFile of the file it is in', async () => {
    const child = { ...GAMMA, custom: { targetfile: 'b.md' } };
    const set = await editFilesSet(FILED, [FILED[0]!, { ...FILED[1]!, children: [child] }]);
    expect(
      (await documentsOf(set)).map(({ place, targetFile }) => ({ place, targetFile })),
    ).toEqual([{ place: { under: 'B' }, targetFile: 'b.md' }]);
  });

  it("gives a new document the TargetFile of its file's path inside an output written with a slash", async () => {
    const set = await editFilesSet(
      FILED,
      [...FILED, { ...GAMMA, custom: { targetfile: 'b.md' } }],
      () => ({}),
      'docs/',
    );
    expect((await documentsOf(set)).map(({ file, targetFile }) => ({ file, targetFile }))).toEqual([
      { file: 'docs/b.md', targetFile: 'b.md' },
    ]);
  });

  it('keeps a folder TargetFile a folder where the title names the file, and says where it cannot', async () => {
    const items: ItemSpec[] = [
      { ...ITEMS[0]!, custom: { targetfile: 'guide' } },
      { ...ITEMS[1]!, custom: { targetfile: 'guide' } },
    ];
    const edited = [...items, { ...GAMMA, custom: { targetfile: 'guide/beta.md' } }];
    const set = await editFilesSet(items, edited, (files) => {
      files.set('docs/other/alpha.md', files.get('docs/guide/alpha.md')!);
      files.set('docs/guide/start.md', files.get('docs/guide/beta.md')!);
      files.delete('docs/guide/alpha.md');
      files.delete('docs/guide/beta.md');
      return {
        moved: [
          { from: 'docs/guide/alpha.md', to: 'docs/other/alpha.md' },
          { from: 'docs/guide/beta.md', to: 'docs/guide/start.md' },
        ],
      };
    });
    expect(set.moved.map(({ items: moved }) => moved)).toEqual([
      [{ item: 'A', targetFile: 'other' }],
      [{ item: 'B', noMapBack: [{ reason: 'folder-target', value: 'guide' }] }],
    ]);
    expect(
      (await documentsOf(set)).map(({ title, targetFile }) => ({ title, targetFile })),
    ).toEqual([{ title: 'Gamma', targetFile: 'guide/start.md' }]);
  });

  it('says a title changed in a file of a folder TargetFile cannot map back, as the title names another file', async () => {
    const items: ItemSpec[] = [
      { ...ITEMS[0]!, custom: { targetfile: 'guide' } },
      { ...ITEMS[1]!, custom: { targetfile: 'guide' } },
    ];
    const set = await editFilesSet(items, itemChanged(items, 'B', { title: 'Better' }), (files) => {
      files.set('docs/guide/beta.md', files.get('docs/guide/better.md')!);
      return {};
    });
    expect(set.items).toEqual([]);
    expect(
      set.files.map(({ file, changes }) => ({ file, why: changes.map((c) => c.noMapBack) })),
    ).toEqual([
      { file: 'docs/guide/beta.md', why: [[{ reason: 'folder-target', value: 'guide' }]] },
    ]);
  });

  it("says a change to the first line of an untitled item's text in a folder TargetFile cannot map back", async () => {
    const items: ItemSpec[] = [
      { id: 'A', text: 'Opening line\\par\\par More', custom: { targetfile: 'guide' } },
    ];
    const fixture: Partial<FixtureOptions> = { format: textAlone };
    const { committed, project } = await models({ items, fixture });
    const edited = itemChanged(items, 'A', { text: 'Closing line\\par\\par More' });
    const files = await docsFiles(items, fixture);
    expect([...files.keys()]).toEqual(['docs/guide/opening-line.md']);
    const [now] = (await docsFiles(edited, fixture)).values();
    files.set('docs/guide/opening-line.md', now!);
    const set = await uncompile({
      committed,
      project,
      output: 'docs',
      read: async (file) => files.get(file),
    });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
      [{ reason: 'folder-target', value: 'guide' }],
    ]);
  });

  it('takes no change that the whole compile makes after Write, and each change after it', async () => {
    const { committed, project } = await models({});
    const piped = (await compileModel(committed)).replace('First para', 'First paragraph');
    const markdown = piped.replace('Bee text', 'Bee words');
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => markdown,
      base: () => piped,
    });
    expect(set.files[0]!.changes.map(({ part }) => part)).toEqual([{ kind: 'text', item: 'B' }]);
    expect(set.items.map(({ item }) => item)).toEqual(['B']);
    expect((await changeSet(() => piped)).items.map(({ item }) => item)).toEqual(['A']);
  });

  it("diffs a file that the base doesn't give against Write's own text", async () => {
    const { committed, project } = await models({ items: FILED });
    const files = await docsFiles(FILED);
    const piped = files.get('docs/a.md')!.replace('First para', 'First paragraph');
    files.set('docs/a.md', piped);
    const edited = await docsFiles(itemChanged(FILED, 'B', { text: 'Bee words' }));
    files.set('docs/b.md', edited.get('docs/b.md')!);
    const set = await uncompile({
      committed,
      project,
      output: 'docs',
      read: async (file) => files.get(file),
      base: (file) => (file === 'docs/a.md' ? piped : undefined),
    });
    expect(set.files.map(({ file }) => file)).toEqual(['docs/b.md']);
    expect(set.items.map(({ item }) => item)).toEqual(['B']);
  });

  it('gives the move of the one file of a compile to one file as a change to its output path', async () => {
    const { committed, project } = await models({});
    const markdown = await editedText(textB('Bee words'), '', { format: bare });
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async (file) => (file === 'new.md' ? markdown : undefined),
      moved: [{ from: 'out.md', to: 'new.md' }],
    });
    expect(set.moved).toEqual([
      { from: 'out.md', to: 'new.md', items: [], noMapBack: [{ reason: 'output-moved' }] },
    ]);
    expect(set.items.map(({ item, file }) => ({ item, file }))).toEqual([
      { item: 'B', file: 'new.md' },
    ]);
  });

  it('classifies each new Markdown file for the ingest, leaving out those the project compiles now', async () => {
    const docs = path.join(MEMORY_FOLDER, 'docs');
    const committed = await readModel(await fixtureProject({ format: bare, items: FILED }));
    const delta = { id: 'D', title: 'Delta', text: 'Dee', custom: { targetfile: 'd.md' } };
    const { dir, files: disk } = fixtureFiles({ format: bare, items: [...FILED, delta] });
    const project = await readModel(await openInMemory(dir, disk));
    // The new file is the compile of an item that neither project holds.
    const page = {
      id: 'NP',
      title: 'New page',
      text: 'Its text',
      custom: { targetfile: 'guide/new.md' },
    };
    const elsewhere = await readModel(
      await fixtureProject({ format: bare, items: [...FILED, delta, page] }),
    );
    const files = new Map(
      (await compileFiles(elsewhere, 'targetfile')).files.map(({ name, text }) => [
        path.join(docs, name),
        text,
      ]),
    );
    for (const [file, text] of files) {
      await disk.writeAll([[file, textBytes(text)]]);
    }
    const set = await uncompile({
      committed,
      project,
      output: docs,
      read: async (file) => files.get(file),
    });
    expect(set.newFiles).toEqual([
      {
        file: path.join(docs, 'guide/new.md'),
        targetFile: 'guide/new.md',
        classified: expect.objectContaining({
          file: 'guide/new.md',
          sections: [
            expect.objectContaining({
              sectionType: { by: 'format', layout: 'L-TEXT', sectionType: 'T-SECTION' },
            }),
          ],
        }),
        items: [expect.any(String)],
      },
    ]);
  });

  it('lists no new file in a compile to one file', async () => {
    const { committed, project } = await models({});
    const markdown = await compileModel(committed);
    const set = await uncompile({
      committed,
      project,
      output: MEMORY_FOLDER,
      read: async () => markdown,
    });
    expect(set.newFiles).toEqual([]);
  });

  it('moves the items that the project now compiles to a file that went to the Trash', async () => {
    const now: ItemSpec[] = [FILED[0]!, { ...FILED[1]!, custom: { targetfile: 'c.md' } }];
    const { committed, project } = await models({ items: FILED, now });
    const set = await uncompile({
      committed,
      project,
      output: 'docs',
      read: async () => undefined,
    });
    expect(set.gone).toEqual([
      { file: 'docs/a.md', items: ['A'], moves: [] },
      { file: 'docs/b.md', items: [], moves: [] },
    ]);
  });

  it('moves a subdocument that the project compiles to another file out of an item that moves to the Trash', async () => {
    const kid: ItemSpec = {
      id: 'K',
      title: 'Kid',
      text: 'Kid text',
      custom: { targetfile: 'c.md' },
    };
    const items: ItemSpec[] = [FILED[0]!, { ...FILED[1]!, children: [kid] }];
    const set = await editFilesSet(items, items, (files) => {
      files.delete('docs/b.md');
      return {};
    });
    expect(set.gone).toEqual([
      { file: 'docs/b.md', items: ['B'], moves: [{ item: 'K', place: 'B' }] },
    ]);
  });

  it('lifts a subdocument out past each item above it that moves to the Trash, from every file that went', async () => {
    const y: ItemSpec = { id: 'Y', title: 'Why', text: 'Why text', custom: { targetfile: 'c.md' } };
    const x: ItemSpec = {
      id: 'X',
      title: 'Ex',
      text: 'Ex text',
      custom: { targetfile: 'b.md' },
      children: [y],
    };
    const items: ItemSpec[] = [{ ...FILED[0]!, children: [x] }];
    const set = await editFilesSet(items, items, (files) => {
      files.delete('docs/a.md');
      files.delete('docs/b.md');
      return {};
    });
    expect(set.gone).toEqual([
      { file: 'docs/a.md', items: ['A'], moves: [] },
      { file: 'docs/b.md', items: ['X'], moves: [{ item: 'Y', place: 'A' }] },
    ]);
  });

  it('keeps the items of a file that went where a new file may be it, moved too far to pair', async () => {
    const docs = path.join(MEMORY_FOLDER, 'docs');
    const { dir, files: disk } = fixtureFiles({ format: bare, items: FILED });
    const project = await readModel(await openInMemory(dir, disk));
    const files = new Map(
      (await compileFiles(project, 'targetfile')).files.map(({ name, text }) => [
        path.join(docs, name),
        text,
      ]),
    );
    const moved = path.join(docs, 'guide/far.md');
    const longer = itemChanged(FILED, 'B', {
      text: 'Bee text\\par\\par More of its own text.',
    });
    files.set(moved, (await docsFiles(longer)).get('docs/b.md')!);
    files.delete(path.join(docs, 'b.md'));
    for (const [file, text] of files) {
      await disk.writeAll([[file, textBytes(text)]]);
    }
    const set = await uncompile({
      committed: project,
      project,
      output: docs,
      read: async (file) => files.get(file),
    });
    expect(set.newFiles.map(({ file }) => file)).toEqual([moved]);
    expect(set.gone).toEqual([
      { file: path.join(docs, 'b.md'), items: ['B'], noMapBack: [{ reason: 'file-gone' }] },
    ]);
  });

  it('gives the one file of a compile to one file that went as a change to its output', async () => {
    const { committed, project } = await models({});
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => undefined,
    });
    expect(set.gone).toEqual([
      { file: 'out.md', items: ['A', 'B'], noMapBack: [{ reason: 'output-gone' }] },
    ]);
  });
});

/** Alpha with a synopsis and notes, and Beta. */
const FIELDED: ItemSpec[] = [
  { ...ITEMS[0]!, text: 'Alpha text', synopsis: 'Alpha in brief', notes: 'Alpha note' },
  ITEMS[1]!,
];

/** Titled sections that hold each item's synopsis and notes too, with or without subtitles. */
const withFields = (subtitles: boolean) => (format: Scrformat) => {
  bare(format);
  layouts(format).textSection.include = { titles: true, synopses: true, text: true, notes: true };
  format.formattingOptions!.includeSubtitles = subtitles;
};

/** FIELDED with Alpha's synopsis changed. */
const synopsisChanged = (synopsis: string): ItemSpec[] => [{ ...FIELDED[0]!, synopsis }, ITEMS[1]!];

/** The change set of an edit to the compile of FIELDED, or of `items`, with its fields. */
async function fieldSet(
  change: Edit,
  {
    items = FIELDED,
    now = items,
    subtitles = false,
    fixture = {},
  }: Versions & {
    subtitles?: boolean;
  } = {},
): Promise<ChangeSet> {
  return await changeSet(change, {
    items,
    now,
    fixture: { format: withFields(subtitles), ...fixture },
  });
}

/** The parts of the changes of a change set's first file, with why each cannot map back. */
const partsOf = (set: ChangeSet) =>
  set.files[0]!.changes.map(({ part, noMapBack }) => ({ part, noMapBack }));

describe('uncompile, synopses and notes', () => {
  it("brings a change to an item's synopsis back to its synopsis", async () => {
    const set = await fieldSet(synopsisChanged('Alpha told short'));
    expect(partsOf(set)).toEqual([{ part: { kind: 'synopsis', item: 'A' }, noMapBack: undefined }]);
    expect(set.items).toEqual([
      { item: 'A', file: 'out.md', synopsis: { synopsis: 'Alpha told short' } },
    ]);
  });

  it('brings a block that comes after a synopsis back to the synopsis', async () => {
    const set = await fieldSet(synopsisChanged('Alpha in brief\n\nMore of it'));
    expect(set.items[0]!.synopsis).toEqual({ synopsis: 'Alpha in brief\n\nMore of it' });
  });

  it("keeps a synopsis's words that a one-way step changed, where the change did not touch them", async () => {
    const fixture: Partial<FixtureOptions> = {
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'Al.ha', with: 'Alpho', regex: true },
        ]),
    };
    const set = await fieldSet(synopsisChanged('Alpha in brief too'), { fixture });
    expect(set.items[0]!.synopsis).toEqual({ synopsis: 'Alpha in brief too' });
  });

  it('keeps a placeholder of a synopsis that the compile filled, beside the words that came', async () => {
    const items = [{ ...FIELDED[0]!, synopsis: 'Alpha <$n>' }, ITEMS[1]!];
    const set = await fieldSet(synopsisChanged('Alpha <$n> more'), { items });
    expect(set.items[0]!.synopsis).toEqual({ synopsis: 'Alpha <$n> more' });
  });

  it("merges a synopsis with the project's, and keeps the project's where it changed it too", async () => {
    const change = synopsisChanged('Alpha told short');
    expect(await fieldSet(change, { now: synopsisChanged('Alpha told short') })).toMatchObject({
      files: [],
      items: [],
    });
    expect(
      (await fieldSet(change, { now: synopsisChanged('Alpha said so') })).items[0]!.synopsis,
    ).toEqual({
      synopsis: 'Alpha said so',
      conflict: 'Alpha told short',
    });
  });

  it('says a synopsis that compiles otherwise once back cannot map back', async () => {
    const fixture: Partial<FixtureOptions> = {
      compile: (settings) =>
        void (settings.projectSettings.replacements = [
          { replace: 'B.ta', with: 'Gamma', regex: true },
        ]),
    };
    const set = await fieldSet(replaced('Alpha in brief', 'Alpha in Beta'), { fixture });
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual(
      expect.arrayContaining([{ reason: 'compiles-otherwise' }]),
    );
  });

  it("brings a change to an item's notes back to its notes", async () => {
    const set = await fieldSet(itemChanged(FIELDED, 'A', { notes: 'Alpha notes grow' }));
    expect(partsOf(set)).toEqual([{ part: { kind: 'notes', item: 'A' }, noMapBack: undefined }]);
    const [back] = set.items;
    expect(Object.keys(back!)).toEqual(['item', 'file', 'notes']);
    expect(textOf((await models({})).project, back!.notes!.document)).toEqual(['Alpha notes grow']);
    expect(back!.notes!.conflicts).toEqual([]);
  });

  it('keeps what a one-way step changed in the notes, and takes the words a change made there', async () => {
    const items = [{ ...FIELDED[0]!, notes: "He said \\'93hi\\'94 there" }, ITEMS[1]!];
    const notesOf = async (set: ChangeSet) =>
      textOf((await models({ items })).project, set.items[0]!.notes!.document);
    const kept = await fieldSet(
      itemChanged(items, 'A', { notes: "He said \\'93hi\\'94 over there" }),
      { items },
    );
    expect(await notesOf(kept)).toEqual(['He said \u201chi\u201d over there']);
    const taken = await fieldSet(itemChanged(items, 'A', { notes: "He said 'hi' there" }), {
      items,
    });
    expect(await notesOf(taken)).toEqual(["He said 'hi' there"]);
  });

  it('says notes that compile otherwise, or that the notes refuse, cannot map back', async () => {
    const bold = await fieldSet(replaced('Alpha note', '**Alpha** note'));
    expect(bold.items).toEqual([]);
    expect(bold.files[0]!.changes[0]!.noMapBack![0]).toEqual({ reason: 'compiles-otherwise' });
    const fenced = await fieldSet(replaced('Alpha note', '```python\nprint(1)\n```'));
    expect(fenced.items).toEqual([]);
    expect(fenced.files[0]!.changes[0]!.noMapBack![0]!.reason).toBe('refused');
  });

  it("says a change to a subtitle cannot map back, as the format's subtitles wrote it", async () => {
    const set = await fieldSet(replaced('**Synopsis**', '**Summary**'), { subtitles: true });
    expect(set.items).toEqual([]);
    expect(partsOf(set)).toEqual([
      {
        part: { kind: 'layout', item: 'A', subtitle: true },
        noMapBack: [{ reason: 'subtitles' }],
      },
    ]);
  });

  it('says a synopsis or notes changed with the subtitle above them cannot map back', async () => {
    const synopsis = await fieldSet(
      replaced('**Synopsis**  \nAlpha in brief', '**Summary**  \nAlpha told'),
      {
        subtitles: true,
      },
    );
    const notes = await fieldSet(
      replaced('**Notes**  \nAlpha note', '**Remarks**  \nAlpha noted'),
      {
        subtitles: true,
      },
    );
    for (const set of [synopsis, notes]) {
      expect(set.items).toEqual([]);
      expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
        [{ reason: 'layout-text' }],
      ]);
    }
  });
});

/** B with a paragraph in the Marked style after its text. */
const MARKED: ItemSpec[] = [
  ITEMS[0]!,
  {
    ...ITEMS[1]!,
    text: `Bee text${PARA}${PARA}${headingPara('marked words')}`,
    styles: [STYLES.marked],
  },
];

/** Bare sections whose Marked style the format writes with these parts, and a Key style. */
const markedAs =
  (marked: Partial<NonNullable<Scrformat['styles']>[number]>) => (format: Scrformat) => {
    bare(format);
    const styles = format.styles!.filter(({ name }) => name !== 'Marked');
    format.styles = [
      ...styles,
      { name: 'Marked', id: 'F-MARKED', type: 'Para', ...marked },
      { name: 'Key', id: 'F-KEY', type: 'Char', prefix: '<<', suffix: '>>' },
    ];
  };

/** MARKED, with a paragraph in the Marked style after the first of B. */
const markedMore = (text: string) =>
  itemChanged(MARKED, 'B', {
    text: `Bee text${PARA}${PARA}${headingPara(text)}${PARA}${PARA}${headingPara('marked words')}`,
  });

/** The change set of an edit to MARKED, with the Marked style written as given. */
async function markedSet(
  change: Edit,
  marked: Partial<NonNullable<Scrformat['styles']>[number]>,
  more: (format: Scrformat) => void = () => undefined,
): Promise<ChangeSet> {
  const format = (each: Scrformat) => {
    markedAs(marked)(each);
    more(each);
  };
  return await changeSet(change, { items: MARKED, fixture: { format, styles: KEY_STYLE } });
}

/** A project style Key, of the character type. */
const KEY_STYLE: FixtureStyle[] = [{ name: 'Key', id: 'S-KEY', type: 'Char' }];

/** Each paragraph of an item as the change set gives it: its style, and its text by character style. */
async function styledText(set: ChangeSet, item = 'B') {
  const { project } = await models({ items: MARKED, fixture: { styles: KEY_STYLE } });
  const back = set.items.find((each) => each.item === item)!;
  return readParagraphs(project.project, back.text!.document).map(({ style, text }) => [
    style,
    ...text.map((piece) => (piece.style ? `${piece.style}:${piece.text}` : piece.text)),
  ]);
}

/** The change set of an edit, where the format uses the style with this ID for code spans. */
const forCode = (
  id: string,
  change: Edit,
  marked: Partial<NonNullable<Scrformat['styles']>[number]> = {},
) =>
  markedSet(change, marked, (format) => {
    mmd(format).codeSpanId = id;
  });

describe("uncompile, the format's styles", () => {
  it('brings back a new run of paragraphs in the style whose text stands around it', async () => {
    const set = await markedSet(
      itemChanged(MARKED, 'A', {
        text: `${ITEMS[0]!.text}${PARA}${PARA}${headingPara(`One${PARA}${PARA}Two`)}`,
        styles: [STYLES.marked],
      }),
      {
        prefix: ':::tip\n',
        suffix: '\n:::',
      },
    );
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined, undefined]);
    expect(await styledText(set, 'A')).toEqual([
      [undefined, 'First para'],
      [undefined],
      [undefined, 'Second para'],
      [undefined],
      ['Marked', 'One'],
      ['Marked'],
      ['Marked', 'Two'],
    ]);
  });

  it("takes a style's line text off each line of a new paragraph", async () => {
    const set = await markedSet(markedMore('New note'), {
      prefix: '!!! note\n',
      paraPrefix: '    ',
    });
    expect(await styledText(set)).toContainEqual(['Marked', 'New note']);
  });

  it("brings a quote back in the format's block quote style", async () => {
    const set = await markedSet(markedMore('quoted'), {}, (format) => {
      mmd(format).blockQuoteStyleId = 'F-MARKED';
    });
    expect(await styledText(set)).toContainEqual(['Marked', 'quoted']);
  });

  it('reads a style by its own text in a format that names no quote, code or code span style', async () => {
    const set = await markedSet(markedMore('piped'), { paraPrefix: '| ' }, (format) => {
      Object.assign(mmd(format), { blockQuoteStyleId: '', codeBlockStyleId: '', codeSpanId: '' });
    });
    expect(await styledText(set)).toContainEqual(['Marked', 'piped']);
  });

  describe('with a style that the format uses for code spans', () => {
    it('brings a new paragraph back in a paragraph style by its own text', async () => {
      const set = await forCode('F-MARKED', markedMore('New note'), { paraPrefix: '| ' });
      expect(reasonsOf(set)).toEqual([undefined]);
      expect(await styledText(set)).toContainEqual(['Marked', 'New note']);
    });

    it.each([{}, { paraPrefix: '| ' }])(
      'keeps the paragraph style of a paragraph that it edits, written with %o',
      async (marked) => {
        const set = await forCode('F-MARKED', replaced('marked words', 'edited words'), marked);
        expect(reasonsOf(set)).toEqual([undefined]);
        const [style, ...pieces] = (await styledText(set)).at(-1)!;
        expect([style, pieces.join('')]).toEqual(['Marked', 'edited words']);
      },
    );

    it.each([{}, { paraPrefix: '| ' }, { prefix: '[[', suffix: ']]' }, { type: 'Para+Char' }])(
      'brings backticks back as text where it is a paragraph style, written with %o',
      async (marked) => {
        const set = await forCode('F-MARKED', replaced('Bee text', 'Bee `code` text'), marked);
        expect(reasonsOf(set)).toEqual([undefined]);
        const [style, ...pieces] = (await styledText(set))[0]!;
        expect([style, pieces.join('')]).toEqual([undefined, 'Bee `code` text']);
      },
    );

    it('refuses nothing beside backticks that come back as text', async () => {
      const set = await forCode(
        'F-MARKED',
        (text) =>
          replaced('marked words', 'edited words')(replaced('Bee text', 'Bee `code` text')(text)),
        { prefix: '[[', suffix: ']]' },
      );
      expect(reasonsOf(set)).toEqual([undefined, undefined]);
      const texts = (await styledText(set)).map(([, ...pieces]) => pieces.join(''));
      expect(texts).toEqual(['Bee `code` text', '', 'edited words']);
    });

    it('brings code back in a style for paragraphs and characters, which writes its backticks', async () => {
      const set = await markedSet(replaced('Bee text', 'Bee `code` text'), {}, (format) => {
        const others = format.styles!.filter(({ id }) => id !== 'F-KEY');
        format.styles = [...others, { name: 'Key', id: 'F-KEY', type: 'Para+Char' }];
        mmd(format).codeSpanId = 'F-KEY';
      });
      expect(reasonsOf(set)).toEqual([undefined]);
      expect((await styledText(set))[0]).toContain('Key:code');
    });

    it('brings new code back in a character style, by its backticks', async () => {
      const set = await forCode('F-CODESPAN', replaced('Bee text', 'Bee `code` text'));
      expect(reasonsOf(set)).toEqual([undefined]);
      expect((await styledText(set))[0]).toContain('Code Span:code');
    });
  });

  it('brings a new run of text back in the character style whose text stands around it', async () => {
    const set = await markedSet(
      itemChanged(MARKED, 'B', {
        text: `Bee <$Scr_Cs::1>Ctrl<!$Scr_Cs::1> text${PARA}${PARA}${headingPara('marked words')}`,
        styles: [STYLES.marked, 'S-KEY'],
      }),
      { paraPrefix: '| ' },
    );
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    const [style, ...pieces] = (await styledText(set))[0]!;
    expect(style).toBeUndefined();
    expect(pieces.filter((piece) => piece!.startsWith('Key:'))).toEqual(['Key:Ctrl']);
    expect(pieces.map((piece) => piece!.replace(/^Key:/, '')).join('')).toBe('Bee Ctrl text');
  });
});

/** A list style that the format writes no text for, and two styles that the format writes alike. */
const FIT_STYLES: FixtureStyle[] = [
  { name: 'Bulleted', id: 'S-BULLETED', type: 'Para', lists: ['{disc}'] },
  { name: 'Aside', id: 'S-ASIDE', type: 'Para' },
  { name: 'Box', id: 'S-BOX', type: 'Para' },
];

/** Bare sections whose Aside and Box styles both stand between `:::box` and `:::`. */
function boxed(format: Scrformat) {
  bare(format);
  format.styles = [
    ...format.styles!,
    ...['Aside', 'Box'].map((name) => ({
      name,
      id: `F-${name}`,
      type: 'Para',
      prefix: ':::box\n',
      suffix: '\n:::',
    })),
  ];
}

/** A in a list with no style, and B with a paragraph in the Box style after its text. */
const FIT_ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two')}` },
  {
    ...ITEMS[1]!,
    text: `Bee text${PARA}${PARA}${headingPara('boxed words')}`,
    styles: ['S-BOX'],
  },
];

/**
 * The change set of FIT_ITEMS edited. The Source step of the committed project's order
 * keeps `settings`. With none, the project compiles in Scrivener's order.
 */
async function fitSet(edited: ItemSpec[], settings: Partial<SourceSettings> = {}) {
  const fixture = { format: boxed, styles: FIT_STYLES };
  const { committed, project } = await models({ items: FIT_ITEMS, fixture });
  if (Object.keys(settings).length > 0) {
    committed.order = await orderWith(committed, { rules: {}, ...settings });
  }
  const markdown = await editedText(edited, '', fixture);
  return await uncompile({ committed, project, output: 'out.md', read: async () => markdown });
}

/** Each paragraph's style and plain text that the change set gives an item of FIT_ITEMS. */
async function fitText(set: ChangeSet, item: string) {
  const { project } = await models({ items: FIT_ITEMS, fixture: { styles: FIT_STYLES } });
  const back = set.items.find((each) => each.item === item)!;
  return readParagraphs(project.project, back.text!.document).map(({ style, text }) => [
    style,
    plainText(text),
  ]);
}

/** FIT_ITEMS, with A's list of these items. */
const fitList = (...texts: string[]) =>
  itemChanged(FIT_ITEMS, 'A', { text: `Intro${PARA}${PARA}${LIST}${bullets(...texts)}` });

/** FIT_ITEMS, with a list of one item before the text of B. */
const LONE = itemChanged(FIT_ITEMS, 'B', {
  text: `${LIST}${bullets('lone')}\\pard\\par ${FIT_ITEMS[1]!.text}`,
});

/** FIT_ITEMS, with other words in the Box style. */
const BOXED = itemChanged(FIT_ITEMS, 'B', {
  text: `Bee text${PARA}${PARA}${headingPara('boxed letters')}`,
});

describe('uncompile, text that several styles fit', () => {
  it("brings a new list item back in the project's list style, which writes no text", async () => {
    const set = await fitSet(fitList('one', 'two', 'three'));
    expect(await fitText(set, 'A')).toContainEqual(['Bulleted', 'three']);
    expect(await fitText(await fitSet(LONE), 'B')).toContainEqual(['Bulleted', 'lone']);
  });

  it('brings a new list item back in no style with the toggle off', async () => {
    const set = await fitSet(LONE, { fittingStyle: false });
    expect(await fitText(set, 'B')).toContainEqual([undefined, 'lone']);
  });

  it("keeps the style of a list item it edits, and takes the toggle's with Map to style of original off", async () => {
    expect(await fitText(await fitSet(fitList('uno', 'two')), 'A')).toContainEqual([
      undefined,
      'uno',
    ]);
    const off = await fitSet(fitList('uno', 'two'), { originalStyle: false });
    expect(await fitText(off, 'A')).toContainEqual(['Bulleted', 'uno']);
  });

  it('keeps the style of a paragraph it edits that several styles write alike', async () => {
    const set = await fitSet(BOXED);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(await fitText(set, 'B')).toContainEqual(['Box', 'boxed letters']);
  });

  it('offers each style that fits as a fix where several do and no original decides', async () => {
    const several: NoMapBack[] = [
      {
        reason: 'several-styles',
        in: 'B',
        words: 'New',
        nth: 0,
        more: 0,
        styles: ['Aside', 'Box'],
      },
    ];
    const added = await fitSet(
      itemChanged(FIT_ITEMS, 'B', {
        text: `Bee text${PARA}${PARA}${headingPara('New')}${PARA}${PARA}${headingPara('boxed words')}`,
      }),
    );
    expect(added.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([several]);
    const off = await fitSet(BOXED, { originalStyle: false });
    expect(off.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
      [{ ...several[0]!, words: 'boxed letters' }],
    ]);
  });
});

/** Bare sections, in a format whose counts take in the main text. */
function counting(format: Scrformat) {
  bare(format);
  format.statistics = {
    excludeFrontMatter: true,
    excludeBackMatter: true,
    countAllText: false,
    countMainText: true,
    includeFootnotes: false,
  };
}

describe('a count in a compile that maps back', () => {
  it('takes an edit that changes the count, in its own document and in another', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: 'First words' },
      { id: 'B', title: 'Beta', text: 'It has <$wc> words' },
    ];
    const versions = await models({ items, fixture: { format: counting } });
    const compiled = await compileModel(versions.committed);
    expect(compiled).toContain('It has 6 words');
    for (const [was, now] of [
      ['First words', 'First two words'],
      ['It has 6 words', 'It now has 6 words'],
    ] as const) {
      // The person's edit leaves the count as the compile wrote it, as no state of the project does.
      const set = await uncompile({
        ...versions,
        output: 'out.md',
        read: async () => compiled.replace(was, now),
      });
      expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
      expect(set.items).toHaveLength(1);
    }
  });
});

describe('uncompile, a script in the place of a step', () => {
  it.each(['source', 'styles', 'options', 'metadata'])(
    'brings a change back with the output that the script gave for the committed project, for %s',
    async (type) => {
      const { committed, project } = await models({});
      const runs = await runSteps(await changedOrder(committed, (steps) => steps));
      const { state } = runs.find((run) => run.type === type)!;
      const output = () => ({ version: STEP_STATE_VERSION, state: stateDocument(state) }) as const;
      const scripted = await changedOrder(committed, (steps) =>
        steps.map((step) => (step.type === type ? { ...step, output } : step)),
      );
      const markdown = await editedText(textB('Bee words'), '', { format: bare });
      const set = await uncompile({
        committed: scripted,
        project,
        output: 'out.md',
        read: async () => markdown,
      });
      expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
      expect(set.items.map(({ item }) => item)).toEqual(['B']);
    },
  );
});

/** The change set of `out.md`, where the tools after Write made `base` and a person made `now`. */
async function toolSet(
  base: (compiled: string) => string,
  now: (piped: string) => string,
  takeWords: UncompileInput['takeWords'] = [],
  versions: Versions = {},
) {
  const { committed, project } = await models(versions);
  const piped = base(await compileModel(committed));
  const markdown = now(piped);
  expect(markdown).not.toBe(piped);
  return await uncompile({
    committed,
    project,
    output: 'out.md',
    read: async () => markdown,
    base: () => piped,
    takeWords,
  });
}

/** One item with a paragraph of several words, and one after it. */
const WORDY: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: `One two three four five six${PARA}${PARA}Other words` },
];

describe('uncompile, a block that a tool rewrote and a person changed', () => {
  it("brings back the person's words, and leaves the tool's out", async () => {
    const set = await toolSet(replaced('two', 'TWO TWO'), replaced('five', '5'), [], {
      items: WORDY,
    });
    expect(set.unsureWords).toEqual([]);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(await itemText(set, 'A')).toEqual(['One two three four 5 six', '', 'Other words']);
  });

  it.each([
    ['a word before a word of the tool', 'One', '1', '1 two three four five six'],
    ['words on both sides of it', 'One 2 three', '1 2 3', '1 two 3 four five six'],
    ["the tool's word put back", '2', 'two', undefined],
    ['a word that went', ' five', '', 'One two three four six'],
  ])('tells the words apart: %s', async (_, was, now, first) => {
    const set = await toolSet(replaced('two', '2'), replaced(was, now), [], { items: WORDY });
    expect(set.unsureWords).toEqual([]);
    const text = first === undefined ? undefined : [first, '', 'Other words'];
    expect(set.items.length === 0 ? undefined : await itemText(set, 'A')).toEqual(text);
  });

  it("leaves out a change to the tool's own words, unless the person takes the file's", async () => {
    const versions = { items: WORDY };
    const now = (piped: string) => replaced('2', 'second')(piped).replace('six', '6');
    const set = await toolSet(replaced('two', '2'), now, [], versions);
    const words = { tool: '2', now: 'second' };
    expect(set.unsureWords).toEqual([{ file: 'out.md', ...words }]);
    expect(set.items).toEqual([]);
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
      [{ reason: 'tool-words', ...words }],
    ]);
    const taken = await toolSet(replaced('two', '2'), now, set.unsureWords, versions);
    expect(taken.unsureWords).toEqual([]);
    expect(await itemText(taken, 'A')).toEqual(['One second three four five 6', '', 'Other words']);
  });

  it("brings back each other change beside one that can't be told apart", async () => {
    const set = await toolSet(
      replaced('two', '2'),
      (piped) => replaced('2', 'second')(piped).replace('Other', 'More'),
      [],
      { items: WORDY },
    );
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack?.[0]?.reason)).toEqual([
      'tool-words',
      undefined,
    ]);
    expect(await itemText(set, 'A')).toEqual(['One two three four five six', '', 'More words']);
  });

  it('asks of a paragraph that stands where a tool added another', async () => {
    const added = (text: string) => replaced('Other words', 'Made by a tool\n\nOther words')(text);
    const now = replaced('Made by a tool', 'Made by hand');
    const words = { file: 'out.md', tool: 'Made by a tool', now: 'Made by hand' };
    const set = await toolSet(added, now, [], { items: WORDY });
    expect(set.unsureWords).toEqual([words]);
    expect(set.items).toEqual([]);
    const taken = await toolSet(added, now, [words], { items: WORDY });
    expect((await itemText(taken, 'A')).join('\n')).toContain('Made by hand');
  });

  it("brings back a list item where the tool changed only the list's marks", async () => {
    const set = await toolSet(
      (compiled) => compiled.replaceAll('* ', '- '),
      replaced('two', 'second'),
      [],
      { items: [{ id: 'A', title: 'Alpha', text: `${LIST}${bullets('one', 'two')}` }] },
    );
    expect(set.unsureWords).toEqual([]);
    expect((await itemText(set, 'A')).join('\n')).toContain('second');
  });
});

/** Two items: A with two paragraphs, and B with one. */
const JOINED: ItemSpec[] = [
  {
    id: 'A',
    title: 'Alpha',
    text: `One two three four five six${PARA}${PARA}Other words here now`,
  },
  { id: 'B', title: 'Beta', text: 'Bee text' },
];

/** The text of an item with the changes of a set, or none where the set leaves it as it is. */
async function textAfter(set: ChangeSet, id: string) {
  return set.items.some(({ item }) => item === id)
    ? (await itemText(set, id)).filter((line) => line !== '')
    : undefined;
}

/** What each change that stays out says. */
const outReasons = (set: ChangeSet) =>
  set.files.flatMap(({ changes }) =>
    changes.flatMap(({ noMapBack }) => (noMapBack ?? []).map(({ reason }) => reason)),
  );

const SIX = 'One two three four five six';
const HERE = 'Other words here now';

/** What a tool makes of `JOINED` that ends the paragraph of each item with a mark. */
const punctuated = (text: string) =>
  replaced('Bee text', 'Bee text!')(replaced('six', 'six.')(text));

describe("uncompile, a person's move beside a tool's words", () => {
  it('joins two paragraphs where the tool added a period, and loses no word', async () => {
    const set = await toolSet(replaced('six', 'six.'), replaced('six.\n\n', 'six. '), [], {
      items: JOINED,
    });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual([`${SIX} ${HERE}`]);
  });

  it('splits a paragraph that the tool rewrote, and doubles no word', async () => {
    const set = await toolSet(replaced('five', '5'), replaced('three ', 'three\n\n'), [], {
      items: JOINED,
    });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual(['One two three', 'four five six', HERE]);
  });

  it.each([
    ['in the next item', `\n\n${HERE}`, 'text!'],
    ['in the item before', '\n\nBee text!', 'six.'],
  ])("leaves out both halves of a paste beside a tool's word: %s", async (_, cut, beside) => {
    const words = cut.trim();
    const now = (piped: string) => replaced(beside, `${beside} ${words}`)(replaced(cut, '')(piped));
    const set = await toolSet(punctuated, now, [], { items: JOINED });
    expect(set.unsureWords).toHaveLength(1);
    expect(set.items).toEqual([]);
    expect(outReasons(set)).toEqual(expect.arrayContaining(['tool-words', 'tool-words-half']));
    const taken = await toolSet(punctuated, now, set.unsureWords, { items: JOINED });
    expect(outReasons(taken)).toEqual([]);
    const all = (await Promise.all(['A', 'B'].map((id) => textAfter(taken, id)))).flat();
    expect(all.join('\n').split(words)).toHaveLength(2);
  });

  it.each([
    ['moves', (text: string) => replaced('One two three four 5 six\n\n', '')(text)],
    ['copies', (text: string) => text],
  ])("a paragraph that the tool rewrote and the person %s keeps Write's words", async (_, cut) => {
    const now = (piped: string) =>
      replaced('Bee text', 'Bee text\n\nOne two three four 5 six')(cut(piped));
    const set = await toolSet(replaced('five', '5'), now, [], { items: JOINED });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'B')).toEqual(['Bee text', SIX]);
  });

  it.each([
    ['at the end of the copy', 'four 5 six', 'One two three 4 5 6', '5'],
    ['inside it', '2 three four five six', '1 2 3 three four five', '2'],
  ])(
    "asks of a copy that the person changed on both sides of the tool's word: %s",
    async (_, tooled, copy, tool) => {
      const was = tooled.replace('5', 'five').replace('2', 'two');
      const now = replaced('Bee text', `Bee text\n\n${copy}`);
      const set = await toolSet(replaced(was, tooled), now, [], { items: JOINED });
      expect(set.unsureWords).toEqual([{ file: 'out.md', tool, now: copy }]);
      expect(set.items).toEqual([]);
    },
  );

  it("asks of a tool's word that moved with none of the words beside it", async () => {
    const now = (piped: string) =>
      replaced('Bee text', 'Bee new 5')(replaced('four 5 six', 'four six')(piped));
    const set = await toolSet(replaced('five', '5'), now, [], { items: JOINED });
    expect(set.unsureWords).toEqual([{ file: 'out.md', tool: '5', now: 'new 5' }]);
    expect(set.items).toEqual([]);
  });

  it("doubles no word where the person takes a move out of a tool's paragraphs", async () => {
    const tool = replaced('One two', 'Made here\n\nOne\n\ntwo');
    const now = (piped: string) =>
      replaced('Bee text', 'Bee text\n\nOne')(replaced('One\n\n', '')(piped));
    const set = await toolSet(tool, now, [], { items: JOINED });
    const taken = await toolSet(tool, now, set.unsureWords, { items: JOINED });
    const all = (await Promise.all(['A', 'B'].map((id) => textAfter(taken, id)))).flat();
    expect(all.join('\n').split('One')).toHaveLength(2);
  });

  it("puts back a word that the tool left out of a copy, and leaves out the tool's paragraph", async () => {
    const set = await toolSet(
      (text) => replaced(HERE, `Made by a tool\n\n${HERE}`)(replaced('four ', '')(text)),
      replaced('Bee text', 'Bee text\n\nOne two three five six\n\nMade by a tool'),
      [],
      { items: JOINED },
    );
    expect(await textAfter(set, 'B')).toEqual(['Bee text', SIX]);
  });
});

describe('uncompile, a tool that moves, splits or adds a block', () => {
  it("renames no item for a tool's rewrite of its heading, beside a new section", async () => {
    const set = await toolSet(
      (text) => replaced('# Beta', '# 2. Beta')(replaced('# Alpha', '# 1. Alpha')(text)),
      (piped) => `${piped.trimEnd()}\n\n# Gamma\n\nNew text\n`,
      [],
      { items: JOINED },
    );
    expect(set.items).toEqual([]);
    expect(set.unsureWords).toEqual([]);
    expect(set.files.flatMap(({ changes }) => changes)).toHaveLength(2);
  });

  it("leaves out a tool's paragraph where the person rewrites the one beside it", async () => {
    const set = await toolSet(
      replaced(HERE, `Made by a tool\n\n${HERE}`),
      replaced(HERE, 'All of it new'),
      [],
      { items: JOINED },
    );
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual([SIX, 'All of it new']);
  });

  it('takes an edit of the second half of a paragraph that the tool split', async () => {
    const set = await toolSet(replaced('three ', 'three\n\n'), replaced('six', '6'), [], {
      items: JOINED,
    });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual(['One two three four five 6', HERE]);
  });

  it.each([
    ['edits', 'Other words there now', ['Other words there now', SIX]],
    ['deletes', '', [SIX]],
  ])(
    'doubles and loses no word where the person %s a paragraph that the tool moved',
    async (_, put, after) => {
      const tool = (text: string) =>
        replaced(SIX, `${HERE}\n\n${SIX}`)(replaced(`\n\n${HERE}`, '')(text));
      const now = put === '' ? replaced(`${HERE}\n\n`, '') : replaced(HERE, put);
      const set = await toolSet(tool, now, [], { items: JOINED });
      const taken = await toolSet(tool, now, set.unsureWords, { items: JOINED });
      expect(await textAfter(taken, 'A')).toEqual(after);
    },
  );

  it("reports one change for the person's edit of a tool's front matter", async () => {
    const set = await toolSet(
      (text) => `---\nlayout: page\n---\n\n${text}`,
      replaced('page', 'post'),
      [],
      { items: JOINED },
    );
    expect(set.items).toEqual([]);
    expect(set.unsureWords).toHaveLength(1);
    expect(outReasons(set)).toEqual(['tool-words']);
  });
});

/** Bare sections, whose compile writes emphasis as Markdown. */
const EMPHASIZED: Partial<FixtureOptions> = {
  format: bare,
  compile: ({ projectSettings }) => {
    projectSettings.options.convertRichTextToMmd = { convert: true };
  },
};

describe('uncompile, markup that a tool rewrote', () => {
  it.each([
    ['between two others', replaced('- two', '- new\n- two'), 'one new two'],
    ['at the end', replaced('- two', '- two\n- new'), 'one two new'],
  ])('adds a list item where the tool changed the marks and a word: %s', async (_, now, after) => {
    const items = [{ id: 'A', title: 'Alpha', text: `${LIST}${bullets('one', 'two', 'three')}` }];
    const set = await toolSet(
      (compiled) => replaced('three', '3')(compiled.replaceAll('* ', '- ')),
      now,
      [],
      { items },
    );
    expect(set.unsureWords).toEqual([]);
    expect(set.items).toHaveLength(1);
    const words = (await itemText(set, 'A')).join(' ').replaceAll(/[^a-z0-9 ]/g, ' ');
    expect(words.split(/ +/).filter(Boolean).join(' ')).toBe(`${after} three`);
  });

  it('asks nothing of emphasis that the tool writes with other marks', async () => {
    const items = [{ id: 'A', title: 'Alpha', text: 'One \\i two\\i0  three' }];
    const set = await toolSet(replaced('*two*', '_two_'), replaced('_two_', '_second_'), [], {
      fixture: EMPHASIZED,
      items,
    });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual(['One second three']);
  });

  it('asks nothing of a line that the tool wrapped', async () => {
    const set = await toolSet(
      replaced('three four', 'three\nfour'),
      replaced('three\nfour', '3\nfour'),
      [],
      {
        items: JOINED,
      },
    );
    expect(set.unsureWords).toEqual([]);
    expect((await textAfter(set, 'A'))!.join(' ')).toContain('One two 3 four');
  });

  it("leaves out a person's own change of a tool's marks alone", async () => {
    const items = [{ id: 'A', title: 'Alpha', text: 'One \\i two\\i0  three' }];
    const set = await toolSet(replaced('*two*', '__two__'), replaced('__two__', '**two**'), [], {
      fixture: EMPHASIZED,
      items,
    });
    expect(set.files).toEqual([]);
    expect(set.unsureWords).toEqual([]);
  });

  it('reads a file with CRLF line ends as the same words', async () => {
    const set = await toolSet(
      (text) => replaced('five', '5')(text).replaceAll('\n', '\r\n'),
      replaced('One', '1'),
      [],
      { items: JOINED },
    );
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual(['1 two three four five six', HERE]);
  });
});

/** What a tool makes of `GRID` that pads one cell and rewrites another. */
const padded = (text: string) => text.replace(/a1 *\|/, 'a1        |').replace('a2', 'A2');

/** An edit of the cell that `padded` pads. */
const celled = (piped: string) => piped.replace(/a1 *\|/, 'cell one  |');

describe('uncompile, a block of each kind that a tool rewrote', () => {
  it('takes a cell of a table that the tool padded', async () => {
    const items = [{ id: 'A', title: 'Alpha', text: `${GRID}After` }];
    const set = await toolSet(padded, celled, [], { items });
    expect(set.unsureWords).toEqual([]);
    expect(outReasons(set)).toEqual([]);
    const words = (await textAfter(set, 'A'))!;
    expect(words.map((word) => word.trim())).toEqual(
      expect.arrayContaining(['cell one', 'a2', 'After']),
    );
  });

  it("takes a footnote's words beside the tool's", async () => {
    const text = `Text${footnote('note one two')}.`;
    const items = [{ id: 'A', title: 'Alpha', text }];
    const fixture = { format: bare, compile: withFootnotes };
    const versions = { items, fixture };
    const set = await toolSet(replaced('one', '1'), replaced('two', 'second'), [], versions);
    expect(set.unsureWords).toEqual([]);
    expect(outReasons(set)).toEqual([]);
    expect(set.items.map(({ item }) => item)).toEqual(['A']);
    const { project } = await models({ items });
    const own = JSON.stringify(readParagraphs(project.project, set.items[0]!.text!.document));
    expect(own).toContain('note one second');
  });

  it("takes a line of code beside the tool's, and asks of the spaces that the tool put in it", async () => {
    const items = withA(codeLines('let a = 1', 'let b = 2'));
    const spaced = replaced('let a = 1', 'let a  =  1');
    const set = await toolSet(spaced, replaced('b = 2', 'c = 2'), [], { items });
    expect(set.unsureWords).toEqual([]);
    expect(await textAfter(set, 'A')).toEqual(['let a = 1', 'let c = 2']);
    const asked = await toolSet(spaced, replaced('a  =  1', 'a   =  1'), [], { items });
    expect(asked.unsureWords).toHaveLength(1);
    expect(asked.items).toEqual([]);
  });

  it('keeps both halves of a move between two files out, and the tool out of a move', async () => {
    const items = [
      { ...JOINED[0]!, custom: { targetfile: 'a.md' } },
      { ...JOINED[1]!, custom: { targetfile: 'b.md' } },
    ];
    const { committed, project } = await models({ items });
    const written = await docsFiles(items);
    const piped = new Map([
      ['docs/a.md', replaced('five', '5')(written.get('docs/a.md')!)],
      ['docs/b.md', replaced('Bee text', 'Bee text!')(written.get('docs/b.md')!)],
    ]);
    const moved = async (cut: string, now: string) => {
      const files = new Map([
        ['docs/a.md', replaced(cut, '')(piped.get('docs/a.md')!)],
        ['docs/b.md', replaced('Bee text!', now)(piped.get('docs/b.md')!)],
      ]);
      return await uncompile({
        committed,
        project,
        output: 'docs',
        read: async (file) => files.get(file),
        base: (file) => piped.get(file),
      });
    };
    const beside = await moved(`\n\n${HERE}`, `Bee text! ${HERE}`);
    expect(beside.items).toEqual([]);
    expect(outReasons(beside)).toEqual(['tool-words-half', 'tool-words']);
    const alone = await moved(
      'One two three four 5 six\n\n',
      'Bee text!\n\nOne two three four 5 six',
    );
    expect(alone.unsureWords).toEqual([]);
    expect(await textAfter(alone, 'A')).toEqual([HERE]);
    expect(await textAfter(alone, 'B')).toEqual(['Bee text', SIX]);
  });
});

describe("uncompile, words of the script in Write's place", () => {
  it('names the script in the reason', async () => {
    const { committed, project } = await models({ items: WORDY });
    const piped = replaced('two', '2')(await compileModel(committed));
    const set = await uncompile({
      committed,
      project,
      output: 'out.md',
      read: async () => replaced('2', 'too')(piped),
      base: () => piped,
      writeScript: '/bin/write',
    });
    const words = { tool: '2', now: 'too', script: '/bin/write' };
    expect(set.unsureWords).toEqual([{ file: 'out.md', ...words }]);
    expect(set.files[0]!.changes[0]!.noMapBack).toEqual([{ reason: 'tool-words', ...words }]);
  });
});

describe('uncompile, a Markdown file that a tool makes', () => {
  it('is no new file for the ingest', async () => {
    const { committed, project } = await models({ items: FILED });
    const files = await docsFiles(FILED);
    const input = (made: string[]) => ({
      committed,
      project,
      output: path.join(MEMORY_FOLDER, 'docs'),
      read: async (file: string) => files.get(path.join('docs', path.basename(file))),
      made,
    });
    const index = path.join(MEMORY_FOLDER, 'docs', 'index.md');
    await project.project.files.writeAll([[index, textBytes('# Index\n')]]);
    expect((await uncompile(input([]))).newFiles.map(({ file }) => file)).toEqual([index]);
    expect((await uncompile(input([index]))).newFiles).toEqual([]);
    // One that is not in UTF-8 stops the uncompile only where it would come in.
    await project.project.files.writeAll([[index, new Uint8Array([0x63, 0xe9])]]);
    await expect(uncompile(input([]))).rejects.toThrow('index.md, since it is not in UTF-8');
    expect((await uncompile(input([index]))).newFiles).toEqual([]);
  });
});
