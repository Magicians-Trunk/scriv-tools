/**
 * A merge of three versions of a project leaves what only one side changed as that side saved it,
 * keeps each list of a document both sides changed as its own list, and stamps what it made with
 * the time of the merge.
 */
import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { copiedFiles } from '../../test/held-fixture.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { BULLET, CIRCLE, LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { itemFolder } from '../project/item-folders.ts';
import { saveProject } from '../project/save.ts';
import { checksumKey, checksumOf, readChecksums } from '../project/search-index.ts';
import { mergeProjects } from './project-merge.ts';
import { plainText } from './text-compare.ts';
import { dateStamp } from '../xml/dates.ts';

/** A list of bullets with an item under its first, then a numbered list. */
const LISTS_BEFORE =
  `${LIST}${listItem(1, 0, BULLET, 'one')}${listItem(1, 1, CIRCLE, 'one inside')}` +
  `${listItem(1, 0, BULLET, 'two')}${PLAIN}between${PARA}` +
  `${LIST}${listItem(2, 0, '1.', 'first')}${listItem(2, 0, '2.', 'second')}${PLAIN}after`;

/** What theirs adds after the lists: a new list of bullets, nested, and a new numbered list. */
const LISTS_ADDED =
  `${PARA}${LIST}${listItem(3, 0, BULLET, 'new')}${listItem(3, 1, CIRCLE, 'new inside')}` +
  `${PLAIN}gap${PARA}` +
  `${LIST}${listItem(4, 0, '1.', 'new first')}${listItem(4, 0, '2.', 'new second')}${PLAIN}end`;

/** Numbered steps, and the text around them, with `added` after the middle. */
const steps = (intro: string, added = '') =>
  `${intro}${PARA}${LIST}${listItem(2, 0, '1.', 'step one')}${listItem(2, 0, '2.', 'step two')}` +
  `${listItem(2, 0, '3.', 'step three')}${PLAIN}middle${added}${PARA}end`;

/** What theirs puts between `middle` and `end`: four new steps, then a new nested list. */
const STEPS_ADDED =
  `${PARA}${LIST}${listItem(3, 0, '1.', 'Choose the page.')}` +
  `${listItem(3, 0, '2.', 'Choose the paper.')}${listItem(3, 0, '3.', 'Set the scale.')}` +
  `${listItem(3, 0, '4.', 'Press Save.')}${PLAIN}more${PARA}` +
  `${LIST}${listItem(4, 0, BULLET, 'outer')}${listItem(4, 1, CIRCLE, 'inner')}${PLAIN}`;

/** The lists of a document theirs added two to: bullets, then numbers. */
const MORE_LISTS = ['bullets', 'numbers', 'bullets', 'numbers'] as const;

/** The lists of the steps theirs added to: new numbers, then new bullets. */
const MORE_STEPS = ['bullets', 'numbers', 'numbers', 'bullets'] as const;

/** The base's lists, which only theirs changes. */
const LISTS: ItemSpec = {
  id: 'L',
  title: 'Lists',
  text: LISTS_BEFORE,
  notes: 'a note',
  synopsis: 'gist',
};

/** The base's steps, which both change. */
const STEPS: ItemSpec = { id: 'S', title: 'Steps', text: steps('intro words') };

/** The base's page that only ours changes. */
const OWN: ItemSpec = { id: 'O', title: 'Ours', text: 'only ours' };

/** Each version's items, from the base's. */
function itemsOf(version: 'base' | 'ours' | 'theirs'): ItemSpec[] {
  if (version === 'ours') {
    return [LISTS, { ...STEPS, text: steps('intro WORDS') }, { ...OWN, text: 'ours changed' }];
  }
  if (version === 'theirs') {
    return [
      {
        ...LISTS,
        text: LISTS_BEFORE + LISTS_ADDED,
        lists: [...MORE_LISTS],
        notes: `their note${PARA}${LIST}${listItem(1, 0, BULLET, 'noted')}${PLAIN}`,
        synopsis: 'their gist',
      },
      { ...STEPS, text: steps('intro words', STEPS_ADDED), lists: [...MORE_STEPS] },
      OWN,
    ];
  }
  return [LISTS, STEPS, OWN];
}

/** Items of list `list`, each drawn with `marker` of its place, from 1. */
const listItems = (list: number, marker: (place: number) => string, ...texts: string[]) =>
  `${LIST}${texts.map((text, at) => listItem(list, 0, marker(at + 1), text)).join('')}`;

/** A numbered list. */
const numbers = (list: number, ...texts: string[]) => listItems(list, (n) => `${n}.`, ...texts);

/** A list of bullets. */
const bullets = (list: number, ...texts: string[]) => listItems(list, () => BULLET, ...texts);

/** A page's text, and the lists its list table defines. */
type ListPage = Pick<ItemSpec, 'text' | 'lists'>;

/** Pages whose lists the two sides change, each as the base, ours and theirs write it. */
const LIST_CASES = {
  /** Ours makes the bullets of list 1 plain text, so its numbered list is list 1. */
  relisted: {
    base: {
      text: `${bullets(1, 'one', 'two')}${PLAIN}between${PARA}${numbers(2, 'first', 'second')}${PLAIN}after`,
    },
    ours: {
      text: `one${PARA}two${PARA}between${PARA}${numbers(1, 'first', 'second')}${PLAIN}after`,
      lists: ['numbers'],
    },
    theirs: {
      text: `${bullets(1, 'one', 'one and a half', 'two')}${PLAIN}between${PARA}${numbers(2, 'first', 'second')}${PLAIN}after`,
    },
  },
  /** Two numbered lists: ours makes list 1 plain text, so its other numbered list is list 1. */
  renumbered: {
    base: {
      text: `${numbers(1, 'first', 'second')}${PLAIN}between${PARA}${numbers(2, 'one', 'two')}${PLAIN}after`,
      lists: ['numbers', 'numbers'],
    },
    ours: {
      text: `first${PARA}second${PARA}between${PARA}${numbers(1, 'one', 'two')}${PLAIN}after`,
      lists: ['numbers'],
    },
    theirs: {
      text: `${numbers(1, 'first', 'first and a half', 'second')}${PLAIN}between${PARA}${numbers(2, 'one', 'two')}${PLAIN}after`,
      lists: ['numbers', 'numbers'],
    },
  },
  /** Ours gives list 1 another look: bullets in place of numbers. */
  restyled: {
    base: { text: `${numbers(1, 'first', 'second')}${PLAIN}after`, lists: ['numbers'] },
    ours: { text: `${bullets(1, 'first', 'second')}${PLAIN}after`, lists: ['bullets'] },
    theirs: { text: `${numbers(1, 'first', 'second', 'third')}${PLAIN}after`, lists: ['numbers'] },
  },
} satisfies Record<string, Record<Side, ListPage>>;

type Side = 'base' | 'ours' | 'theirs';

/** A version's project, made once in memory, for each test to take a copy of its own. */
interface Version {
  /** The project's made-up folder. */
  dir: string;
  /** A new copy of its files, with no changes yet. */
  held: () => MemoryFiles;
}

/** A version's project of these items. */
function written(items: ItemSpec[]): Version {
  const { dir, files } = fixtureFiles({ items });
  return { dir, held: () => copiedFiles(files.all()) };
}

/** The time each merge here gives, which its stamps take. */
const MERGED_AT = new Date(2001, 1, 3, 4, 5, 6);

let held: Record<Side | 'same', Version>;

/** Each list case's versions, each a project with the page `R`. */
let listCases: Record<keyof typeof LIST_CASES, Record<Side, Version>>;

beforeAll(() => {
  held = {
    base: written(itemsOf('base')),
    ours: written(itemsOf('ours')),
    theirs: written(itemsOf('theirs')),
    same: written(itemsOf('base')),
  };
  const page = (version: ListPage) => written([{ id: 'R', title: 'Lists', ...version }]);
  const sides = (versions: Record<Side, ListPage>) => ({
    base: page(versions.base),
    ours: page(versions.ours),
    theirs: page(versions.theirs),
  });
  listCases = {
    relisted: sides(LIST_CASES.relisted),
    renumbered: sides(LIST_CASES.renumbered),
    restyled: sides(LIST_CASES.restyled),
  };
});

/** A version's project and documents, from its files held in memory. */
async function opened(folder: Version) {
  const files = folder.held();
  const project = await openInMemory(folder.dir, files);
  return { project, documents: projectDocuments(project.dir, files), files };
}

/** Merges `theirs` into `ours` over `base` at `MERGED_AT`, and saves the merge into ours' files. */
async function merged(ours: Version, base = held.base, theirs = held.theirs) {
  const mine = await opened(ours);
  const result = await mergeProjects(await opened(base), mine, await opened(theirs), {
    now: MERGED_AT,
  });
  await saveProject(result.project, result.changes);
  return { ...mine, conflicts: result.conflicts };
}

/** Merges a list case's theirs into its ours, and saves the merge into ours' files. */
async function mergedCase(name: keyof typeof LIST_CASES) {
  const { base, ours, theirs } = listCases[name];
  return await merged(ours, base, theirs);
}

/** A file of an item's folder, as its bytes. */
const itemFile =
  ({ project, files }: { project: Project; files: MemoryFiles }) =>
  async (id: string, name: string) =>
    Buffer.from(await files.promises.readFile(path.join(itemFolder(project.dir, id), name)));

/** Each paragraph's text, with the list it is an item of and the marker it draws. */
function listed(project: Project, document: DocumentText) {
  return readParagraphs(project, document).map(({ paragraph, text }) => {
    const { format, marker } = document.paragraphs[paragraph]!;
    return {
      text: plainText(text),
      list: format.list ?? null,
      marker: marker?.map((run) => run.text).join('') ?? null,
    };
  });
}

/** An item's stamp in the project file. */
const stamp = (project: Project, id: string) =>
  flatten(project.binder).find((item) => item.id === id)!.modified;

describe('a merge of three versions of a project', () => {
  it('leaves the text, notes and synopsis that only theirs changed as theirs saved them', async () => {
    const result = await merged(held.ours);
    const theirs = await opened(held.theirs);
    expect(result.conflicts).toEqual([]);
    for (const name of ['content.rtf', 'notes.rtf', 'synopsis.txt']) {
      expect((await itemFile(result)('L', name)).toString('latin1')).toBe(
        (await itemFile(theirs)('L', name)).toString('latin1'),
      );
    }
  });

  it('puts each stale docs.checksum line right, as a merge can leave one that no longer matches', async () => {
    const mine = await opened(held.ours);
    const { project, files } = mine;
    const file = path.join(project.dir, 'Files', 'Data', 'docs.checksum');
    const id = flatten(project.binder)
      .map((item) => item.id)
      .find((each) => files.stamps().has(path.join(itemFolder(project.dir, each), 'content.rtf')));
    const key = checksumKey(id!, 'content.rtf');
    await files.writeAll([[file, new TextEncoder().encode(`${key}=stale\n`)]]);
    const result = await mergeProjects(await opened(held.base), mine, await opened(held.theirs));
    await saveProject(result.project, result.changes);
    const sum = checksumOf(await itemFile(mine)(id!, 'content.rtf'));
    expect(
      readChecksums(new TextDecoder().decode(await files.promises.readFile(file))).get(key),
    ).toBe(sum);
  });

  it('takes away a setting theirs removed', async () => {
    const [base, mine] = [await opened(held.same), await opened(held.same)];
    for (const { project } of [base, mine]) {
      project.templateFolderId = 'L';
    }
    const result = await mergeProjects(base, mine, await opened(held.same), { now: MERGED_AT });
    expect('templateFolderId' in result.project).toBe(false);
  });

  it('keeps the stamp theirs gave an item only theirs changed', async () => {
    const result = await merged(held.ours);
    expect(stamp(result.project, 'L')).toBe(stamp((await opened(held.theirs)).project, 'L'));
  });

  it('gives a project only theirs changed as theirs saved it, its project file too', async () => {
    const result = await merged(held.same);
    const theirs = await opened(held.theirs);
    const files = (version: typeof theirs) =>
      new Map(
        [...version.files.all()].map(([file, bytes]) => [
          path.relative(version.project.dir, file),
          Buffer.from(bytes).toString('latin1'),
        ]),
      );
    expect(files(result)).toEqual(files(theirs));
  });

  it('keeps each new list of a document both changed as its own, with its own numbers', async () => {
    const result = await merged(held.ours);
    const theirs = await opened(held.theirs);
    const both = listed(result.project, await result.documents.promises.text('S'));
    const expected = listed(theirs.project, await theirs.documents.promises.text('S')).map(
      (paragraph) =>
        paragraph.text === 'intro words' ? { ...paragraph, text: 'intro WORDS' } : paragraph,
    );
    expect(both).toEqual(expected);
    const step = (text: string) => both.find((paragraph) => paragraph.text === text)!;
    expect([step('Choose the page.').marker, step('Press Save.').marker]).toEqual([
      '\t1.\t',
      '\t4.\t',
    ]);
    expect(step('Choose the page.').list?.override).not.toBe(step('step one').list?.override);
    expect(step('inner').list).toEqual({ override: step('outer').list!.override, level: 1 });
  });

  it('keeps a bullet theirs added to a list ours took away as a list of bullets of its own', async () => {
    const result = await mergedCase('relisted');
    expect(result.conflicts).toEqual([]);
    const page = listed(result.project, await result.documents.promises.text('R'));
    const paragraph = (text: string) => page.find((each) => each.text === text)!;
    expect(page.map(({ text }) => text)).toEqual([
      'one',
      'one and a half',
      'two',
      'between',
      'first',
      'second',
      'after',
    ]);
    expect(page.map(({ marker }) => marker)).toEqual([
      null,
      '\t\u2022\t',
      null,
      null,
      '\t1.\t',
      '\t2.\t',
      null,
    ]);
    expect(paragraph('one and a half').list?.override).not.toBe(paragraph('first').list?.override);
  });

  it('stamps an item both sides changed with the time of the merge', async () => {
    const result = await merged(held.ours);
    expect(stamp(result.project, 'S')).toBe(dateStamp(MERGED_AT));
  });

  it("stamps a project file that is neither side's with the time of the merge, and a new ModID", async () => {
    const result = await merged(held.ours);
    const sides = [(await opened(held.ours)).project, (await opened(held.theirs)).project];
    expect(result.project.modified).toBe(dateStamp(MERGED_AT));
    expect(sides.map(({ modId }) => modId)).not.toContain(result.project.modId);
  });

  it('keeps the ModID theirs gave a project only theirs changed', async () => {
    const result = await merged(held.same);
    const theirs = (await opened(held.theirs)).project;
    expect([result.project.modified, result.project.modId]).toEqual([
      theirs.modified,
      theirs.modId,
    ]);
  });

  it("keeps an item theirs added to a list ours made plain text out of ours' other list of that look", async () => {
    const result = await mergedCase('renumbered');
    expect(result.conflicts).toEqual([]);
    const page = listed(result.project, await result.documents.promises.text('R'));
    expect(page.map(({ text, marker }) => [text, marker])).toEqual([
      ['first', null],
      ['first and a half', '\t1.\t'],
      ['second', null],
      ['between', null],
      ['one', '\t1.\t'],
      ['two', '\t2.\t'],
      ['after', null],
    ]);
    const override = (text: string) => page.find((each) => each.text === text)!.list?.override;
    expect(override('first and a half')).not.toBe(override('one'));
  });

  it('puts an item theirs added to a list ours gave another look in that list, as ours draws it', async () => {
    const result = await mergedCase('restyled');
    expect(result.conflicts).toEqual([]);
    const page = listed(result.project, await result.documents.promises.text('R'));
    const override = (text: string) => page.find((each) => each.text === text)!.list?.override;
    expect(page.map(({ text, marker }) => [text, marker])).toEqual([
      ['first', '\t\u2022\t'],
      ['second', '\t\u2022\t'],
      ['third', '\t\u2022\t'],
      ['after', null],
    ]);
    expect(override('third')).toBe(override('first'));
  });
});

/** A list case's page, ours with theirs' edits rebased over it made. */
async function rebased(name: keyof typeof LIST_CASES) {
  const [base, ours, theirs] = await Promise.all(
    (['base', 'ours', 'theirs'] as const).map((side) => opened(listCases[name][side])),
  );
  const { edits, conflicts } = await rebaseDocument(
    { base: base!, ours: ours!, theirs: theirs! },
    'R',
    'content',
  );
  const document = await ours!.documents.promises.text('R');
  await makeEdits(ours!.project, document, edits);
  return { conflicts, page: listed(ours!.project, document) };
}

/** A version of a project whose one page holds a text. */
async function pageOf(text: string) {
  const project = await fixtureProject({ items: [{ id: 'R', title: 'Page', text }] });
  return { project, documents: projectDocuments(project.dir, project.files) };
}

describe('a rebase of theirs over ours', () => {
  it("keeps an item added to a list that ours made plain text out of ours' other list", async () => {
    const { conflicts, page } = await rebased('renumbered');
    expect(conflicts).toEqual([]);
    expect(page.map(({ marker }) => marker)).toEqual([
      null,
      '\t1.\t',
      null,
      null,
      '\t1.\t',
      '\t2.\t',
      null,
    ]);
  });

  it('puts an item added to a list ours gave another look in that list', async () => {
    const { page } = await rebased('restyled');
    expect(page.map(({ marker }) => marker)).toEqual([
      '\t\u2022\t',
      '\t\u2022\t',
      '\t\u2022\t',
      null,
    ]);
  });

  it('moves nothing of a change that ours holds already beside other words', async () => {
    const versions = {
      base: await pageOf('The river and its boats.'),
      ours: await pageOf('The wide river and its boats. A closing one.'),
      theirs: await pageOf('The river and its boats. A closing one.'),
    };
    expect(await rebaseDocument(versions, 'R', 'content')).toEqual({ edits: [], conflicts: [] });
  });

  it.each([
    ['before', 'after', ['one', 'News.', 'Bring the old', ' map to camp.', 'two']],
    ['after', 'before', ['one', 'Bring the old', ' map to camp.', 'News.', 'two']],
  ] as const)(
    'adds a paragraph %s one that ours split, never between its parts',
    async (_where, ties, made) => {
      const whole = 'Bring the old map to camp.';
      const around = ties === 'after' ? ['News.', whole] : [whole, 'News.'];
      const versions = {
        base: await pageOf(['one', whole, 'two'].join(PARA)),
        ours: await pageOf(['one', 'Bring the old', ' map to camp.', 'two'].join(PARA)),
        theirs: await pageOf(['one', ...around, 'two'].join(PARA)),
      };
      const { edits, conflicts } = await rebaseDocument(versions, 'R', 'content', ties);
      expect(conflicts).toEqual([]);
      const { project, documents } = versions.ours;
      const document = await documents.promises.text('R');
      await makeEdits(project, document, edits);
      expect(readParagraphs(project, document).map(({ text }) => plainText(text))).toEqual(made);
    },
  );

  it('adds a paragraph before one that ours adds at its place, for the ties `before`', async () => {
    const versions = {
      base: await pageOf(`one${PARA}two`),
      ours: await pageOf(`one${PARA}Ours is here.${PARA}two`),
      theirs: await pageOf(`one${PARA}News.${PARA}two`),
    };
    const { edits } = await rebaseDocument(versions, 'R', 'content', 'before');
    expect(edits).toMatchObject([{ kind: 'paragraphs', first: 1, count: 0 }]);
  });

  it('leaves out a paragraph that both add with other words, as a conflict', async () => {
    const versions = {
      base: await pageOf('one'),
      ours: await pageOf(`one${PARA}Bring the old map to camp.`),
      theirs: await pageOf(`one${PARA}Bring the old map to town.`),
    };
    const { edits, conflicts } = await rebaseDocument(versions, 'R', 'content');
    expect(edits).toEqual([]);
    expect(conflicts).toMatchObject([{ reason: 'paragraphs' }]);
  });
});
