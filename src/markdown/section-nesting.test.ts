import { describe, expect, it } from 'vite-plus/test';
import {
  comingInAs,
  compiled,
  FIELD,
  fromFolder,
  ingested,
  modelOf,
  put,
  ROOT,
  titledTexts,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestByRules } from './ingest-by-rules.ts';
import { nestingLevels } from './section-levels.ts';
import { styleRoles } from './style-mapping.ts';

const FILES = {
  'README.md':
    '# Pebble\n\nCounts words.\n\n## Install\n\nRun it.\n\n### On a Mac\n\nToo.\n\n## Help\n\nAsk.\n',
  'two-tops.md': '# One\n\nFirst.\n\n# Two\n\nSecond.\n\n## Under two\n\nThird.\n',
  'guide/deep.md': '## Starts low\n\nWords.\n\n### Lower\n\nMore.\n',
};

const FRONT = '---\ntitle: x\n---\n';
/** Files whose empty lines, or whose front matter, a page has to hold. */
const SPACED = {
  'headings.md': '# One\n\n\n## Two\n\nx\n\n\n\n### Three\n\n\n\n### Four\n',
  'after-heading.md': '# One\n\n\nWords.\n\n## Two\n\n\n* a\n* b\n\n\n\n## Three\n',
  'code.md': '# One\n\n\n```sh\nrun\n```\n\n\n\n## Two\n\n\n```\nraw\n```\n\n\nWords.\n',
  'quote.md': '# One\n\n\n> Words.\n\n\n## Two\n',
  'table.md':
    '# One\n\n\n| a |\n| :----- |\n| b |\n\n\n\n## Two\n\n| a |\n| :----- |\n| b |\n\n\n## Three\n',
  'raw.md': '# One\n\n\n<p>\n\n\n## Two\n\n\n---\n\n\n## Three\n',
};
const FRONTED = {
  'front.md': `${FRONT}\n# B\n\nwords\n`,
  'front-tight.md': `${FRONT}# B\n\nwords\n\n## C\n\nmore\n`,
  'front-wide.md': `${FRONT}\n\n# B\n\nwords\n\n## C\n\nmore\n`,
  'front-list.md': `${FRONT}\n* a\n* b\n\n## C\n\nmore\n`,
  'front-line.md': `${FRONT}\nA line.\n\n# B\n\nwords\n`,
  'front-line-tight.md': `${FRONT}A line.\n\n# B\n\nwords\n`,
  'front-raw.md': `${FRONT}\n<p>\n\n# B\n`,
  'front-alone.md': FRONT,
  'front-and-lines.md': `${FRONT}\n`,
};
const ALL = { ...FILES, ...SPACED, ...FRONTED };

/** The number of items in each item that the ingest made in the Draft, nested as the binder has them. */
type Shape = Shape[];
const shapeOf = (items: readonly BinderItem[]): Shape =>
  items.map(({ children }) => shapeOf(children));

const draftOf = async ({ dir, files }: Blank) =>
  (await openInMemory(dir, files)).binder.find(({ type }) => type === 'DraftFolder')!;

/** The shape of the item that has a title, where a file gives its item one. */
const shapeAt = (items: readonly BinderItem[], title: string) =>
  shapeOf(items.find((item) => item.title === title)!.children);

describe('a file whose headings stay in its text', () => {
  it('comes in as one item, with its sections under it by the levels of their headings', async () => {
    const project = await fromFolder(FILES);
    await ingested(project);
    const { children } = await draftOf(project);
    expect(shapeAt(children, 'README')).toEqual([[[]], []]);
    expect(shapeAt(children, 'two-tops')).toEqual([[[]]]);
    const guide = children.find(({ title }) => title === 'guide')!;
    expect(shapeAt(guide.children, 'deep')).toEqual([[]]);
  });

  it.each(['items', 'one-item'] as const)(
    'compiles to the same files as %s, and the review says no change',
    async (newFileAs) => {
      const project = await fromFolder(ALL);
      const { classification } = await ingested(project, 'GitHub', undefined, undefined, newFileAs);
      expect(await compiled(project)).toEqual(ALL);
      expect(classification.files.flatMap(({ otherwise = [] }) => otherwise)).toEqual([]);
    },
  );

  it.each(['items', 'one-item'] as const)(
    'is one page with its front matter in it, as %s',
    async (newFileAs) => {
      const project = await fromFolder(FRONTED);
      await ingested(project, 'GitHub', undefined, undefined, newFileAs);
      const { children } = await draftOf(project);
      const [, ...pages] = children;
      expect(pages.map(({ title }) => `${title}.md`).toSorted()).toEqual(
        Object.keys(FRONTED).toSorted(),
      );
      expect(shapeAt(children, 'front-wide')).toEqual(newFileAs === 'items' ? [[]] : []);
    },
  );
});

describe('an edit of a page that holds front matter', () => {
  const was = `${FRONT}\n# B\n\nwords\n\n## C\n\nmore\n`;
  const field = was.replace('title: x', 'title: x\ntags:\n  - one');
  const edits: [name: string, now: string][] = [
    ['a value', was.replace('title: x', 'title: y')],
    ['a new field', field],
    ['the text beside it', was.replace('words', 'other words')],
    ['both at once', field.replace('words', 'other words')],
  ];

  it.each(
    edits.flatMap(([name, now]) =>
      (['items', 'one-item'] as const).map((as) => [name, as, now] as const),
    ),
  )('comes back to the page: %s, as %s', async (_name, as, now) => {
    const project = await fromFolder({ 'a.md': was });
    await ingested(project, 'GitHub', undefined, undefined, as);
    await put(project, { 'a.md': now });
    const { result } = await ingested(project, 'GitHub', undefined, undefined, as);
    expect(result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': now });
  });
});

describe('one empty line between a table and the heading after it', () => {
  const text = '# One\n\n| a |\n| :----- |\n| b |\n\n## Two\n';

  it.each([
    ['one-item', text, []],
    [
      'items',
      text.replace('\n\n## Two', '\n\n\n## Two'),
      ['The compile writes an empty line more before 1 section, the first on line 7.'],
    ],
  ] as const)('comes in as %s, and the review names a line that it adds', async (as, now, said) => {
    const project = await fromFolder({ 'a.md': text });
    const { classification } = await ingested(project, 'GitHub', undefined, undefined, as);
    expect(await compiled(project)).toEqual({ 'a.md': now });
    expect(classification.files.flatMap(({ otherwise = [] }) => otherwise)).toEqual(said);
  });
});

describe('a file whose sections fit more than one layout alike', () => {
  it('gives an item the section type that it takes, where its place can give another', async () => {
    const project = await fromFolder({ 'README.md': FILES['README.md'] }, ({ sectionTypes }) => {
      sectionTypes.levels.containers = sectionTypes.levels.folders;
    });
    await ingested(project);
    const { sectionTypes } = await openInMemory(project.dir, project.files);
    const [type] = sectionTypes.levels.files;
    const { children } = await draftOf(project);
    const readme = children.find(({ title }) => title === 'README')!;
    expect(readme.metadata?.sectionType?.id).toBe(type);
    expect(await compiled(project)).toEqual({ 'README.md': FILES['README.md'] });
  });
});

describe('front matter where a layout writes titles', () => {
  it('is in the page of a section with no title, and in an item over one with a title', async () => {
    const files = {
      'line.md': `${FRONT}\nA line.\n`,
      'list.md': `${FRONT}\n* a\n* b\n`,
      'titled.md': `${FRONT}\n# B\n\nwords\n`,
    };
    const project = await fromFolder(files, titledTexts);
    await ingested(project);
    const { children } = await draftOf(project);
    // The title would stand over the front matter in the text of its own item.
    expect(children.slice(1).map(({ title }) => title)).toEqual([
      undefined,
      undefined,
      undefined,
      'B',
    ]);
    expect(await compiled(project)).toEqual(files);
  });

  it('takes an edit into the item that holds the front matter alone', async () => {
    const was = `${FRONT}\n# B\n\nwords\n`;
    const now = was.replace('title: x', 'title: y');
    const project = await fromFolder({ 'a.md': was }, titledTexts);
    await ingested(project);
    await put(project, { 'a.md': now });
    const { result } = await ingested(project);
    expect(result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': now });
  });
});

/** The model of a project from a folder, whose Source step keeps each new file in one item. */
async function whole() {
  const project = await fromFolder(FILES);
  return comingInAs(await modelOf(project, 'GitHub'), 'one-item');
}

describe('the newFileAs setting', () => {
  it('reads each file as one section, also where a heading could start one', async () => {
    const model = await whole();
    const { files } = await classifyFolder(model, ROOT, styleRoles(model.project));
    expect(files.map(({ sections }) => sections.length)).toEqual([1, 1, 1]);
    expect(files.flatMap(({ unsure = [] }) => unsure).every((place) => place.isAnswered)).toBe(
      true,
    );
  });

  it('starts an item where a person says that a place starts one', async () => {
    const model = await whole();
    const roles = styleRoles(model.project);
    const { files } = await classifyFolder(model, ROOT, roles);
    const readme = files.find(({ file }) => file === 'README.md')!;
    const help = readme.unsure!.find(({ words }) => words === '## Help')!;
    const answers = new Map([[help.id, 'item' as const]]);
    const again = await classifyFolder(model, ROOT, roles, { answers });
    const { sections, unsure } = again.files.find(({ file }) => file === 'README.md')!;
    expect(sections).toHaveLength(2);
    expect(unsure!.find(({ id }) => id === help.id)).toMatchObject({
      taken: 'item',
      isAnswered: true,
    });
  });
});

describe('nestingLevels', () => {
  it('puts each section under the first, by its own heading, where no layout writes a level', () => {
    expect(nestingLevels([{ heading: 2 }, { heading: 1 }, {}, { heading: 3 }])).toEqual([
      0, 1, 1, 3,
    ]);
  });

  it('goes by the levels that the layouts write, where one does', () => {
    expect(nestingLevels([{ heading: 1 }, { level: 2 }])).toEqual([undefined, 2]);
  });
});

describe('how far a classification and an ingest are', () => {
  it('is told after each file of the folder', async () => {
    const project = await fromFolder(FILES);
    const model = await modelOf(project, 'GitHub');
    const roles = styleRoles(model.project);
    const looked: [number, number][] = [];
    const onLooked = (...far: [number, number]) => looked.push(far);
    const each = [
      [1, 3],
      [2, 3],
      [3, 3],
    ];
    const classification = await classifyFolder(model, ROOT, roles, { onLooked });
    expect(looked).toEqual(each);
    looked.length = 0;
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
    await ingestByRules(editing, draft, ROOT, { classification, model, onLooked }, roles, FIELD);
    expect(looked).toEqual(each);
  });
});
