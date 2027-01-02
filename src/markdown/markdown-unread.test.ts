/**
 * The calls that take Markdown out of a project and into it, over files held by their path alone:
 * each reads only the files that it needs, and one that fails to read changes nothing.
 */
import * as path from 'pathe';
import { describe, expect, it, vi } from 'vite-plus/test';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { withTargetFile } from '../../test/compile-project.ts';
import { fencedBy } from '../../test/fence-languages-project.ts';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { plainText } from '../compare/text-compare.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import type { EditingModel } from '../edit/editable.ts';
import { isFailedRead } from '../project/held-files.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { itemTrails } from '../project/item-trails.ts';
import { findItem, flatten, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestMarkdown } from './ingest.ts';
import { exportItems, readItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { unwritten } from './import-check.ts';
import { styleRoles } from './style-mapping.ts';

/** The folder of Markdown files beside the project, in its files. */
const ROOT = path.join(MEMORY_FOLDER, 'markdown');

/** The path of one of those files as a read of the project's files names it. */
const beside = (name: string) => `../markdown/${name}`;

/** The project's one compile format, as a read names it. */
const FORMAT = 'Settings/Compile Formats/Fixture-Format.scrformat';

/** A, whose title the binder has, and U, which has none. */
const ITEMS: FixtureOptions['items'] = [
  {
    id: 'A',
    title: 'Alpha',
    text: 'First words',
    notes: 'A note',
    synopsis: 'In brief',
    custom: { targetfile: 'alpha.md' },
  },
  { id: 'U', text: 'Proper Nouns', custom: { targetfile: 'nouns.md' } },
];

/**
 * A project with a TargetFile field and these files beside it, each file held by its path alone once
 * the project is open, with each read made since.
 */
async function opened(folder: Record<string, string> = {}, options: Partial<FixtureOptions> = {}) {
  const fixture = fixtureFiles({ items: ITEMS, scrivx: withTargetFile, ...options });
  for (const [name, text] of Object.entries(folder)) {
    await fixture.files.writeAll([[path.join(ROOT, name), textBytes(text)]]);
  }
  const version = await unreadVersion(fixture);
  const index = indexBinder(version.project.binder);
  return {
    ...version,
    item: (id: string) => findItem(index, id),
    roles: styleRoles(version.project),
  };
}

/** Fences the format's Code Block on lines of their own, so that a language can follow the fence. */
const fencedOnLines = (format: Scrformat) =>
  fencedBy('```\n', '\n```')(
    format.styles!.find(({ name }) => name === 'Code Block')!,
    format,
  );

/** What a call can change in the project: its binder, its styles and its custom fields. */
const stateOf = ({ binder, styles, customFields }: Project) =>
  structuredClone({ binder, styles, customFields });

/** What a call that stopped says, which must be a read that failed. */
async function stoppedBy(call: Promise<unknown>): Promise<string> {
  const failed: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(isFailedRead(failed)).toBe(true);
  return String(failed);
}

/** The words of an item's text once the edits are made. */
async function wordsAfter(
  model: EditingModel,
  edits: Parameters<typeof applyEdits>[2],
  id: string,
) {
  const own = edits.filter(({ item }) => item === id);
  const { content } = (await applyEdits(model.project, model.documents.promises, own)).get(id)!;
  return readParagraphs(model.project, content).map(({ text }) => plainText(text));
}

describe('an export of items', () => {
  it('reads the text of its own items alone, one after another', async () => {
    const { project, documents, item, asked } = await opened();
    const [alpha] = await readItems({ project, documents }, [item('A')]);
    expect(alpha).toMatchObject({ item: 'A', title: 'Alpha', first: 0, count: 1 });
    expect(asked).toEqual(['Files/Data/A/content.rtf']);
  });

  it('gives each item in binder order, with the title that its text gives', async () => {
    const version = await opened();
    const { item, asked } = version;
    const found = [item('A'), item('U')];
    const { structured, markdown } = await exportItems(version, found, version);
    expect(structured.map(({ title }) => title)).toEqual(['Alpha', 'Proper Nouns']);
    expect(markdown.indexOf('First words')).toBeLessThan(markdown.indexOf('Proper Nouns'));
    expect(asked.filter((file) => file.startsWith('Files/Data/'))).toEqual([
      'Files/Data/A/content.rtf',
      'Files/Data/U/content.rtf',
    ]);
  });

  it('stops on a read that fails, and takes it for no empty item', async () => {
    const { project, documents, item, locked } = await opened();
    locked.add('Files/Data/U/content.rtf');
    const failed = await stoppedBy(readItems({ project, documents }, [item('U')]));
    expect(failed).toContain(refusalOf('Files/Data/U/content.rtf'));
  });
});

describe('the binder paths of items', () => {
  it('read an untitled item alone, and stop on a read that fails', async () => {
    const { project, documents, item, asked } = await opened();
    const found = [item('A'), item('U')];
    expect(await itemTrails(project, documents.promises, found)).toEqual([
      { id: 'A', trail: 'Draft/Alpha', title: 'Alpha' },
      { id: 'U', trail: 'Draft/Proper Nouns', title: 'Proper Nouns' },
    ]);
    expect(asked).toEqual(['Files/Data/U/content.rtf']);
    const other = await opened();
    other.locked.add('Files/Data/U/content.rtf');
    expect(await stoppedBy(itemTrails(project, other.documents.promises, found))).toContain(
      refusalOf('Files/Data/U/content.rtf'),
    );
  });

  it('read the document of an untitled item once, whatever is under it', async () => {
    const children = ['K', 'L'].map((id) => ({ id, title: id, text: '' }));
    const project = await fixtureProject({
      items: [{ id: 'F', type: 'Folder', text: 'First words', children }],
    });
    const { documents } = await readForEditing(project);
    const read = vi.spyOn(documents.promises, 'text');
    const { byId } = indexBinder(project.binder);
    const found = ['F', 'K', 'L'].map((id) => byId.get(id)!);
    const trails = await itemTrails(project, documents.promises, found);
    expect(trails.map(({ trail }) => trail)).toEqual([
      'Draft/First words',
      'Draft/First words/K',
      'Draft/First words/L',
    ]);
    expect(read.mock.calls.map(([id]) => id)).toEqual(['F']);
  });
});

/** What A and U say now: a heading in a style that the project lacks, and code in `ts`. */
const CHANGED = [
  [{ style: 'Heading 2', text: [{ text: 'New' }] }],
  [{ style: 'Code Block ts', text: [{ text: 'let x;' }] }],
];

/** The project with a style for code in `ts` that its compile format does not have. */
const WITH_TS: Partial<FixtureOptions> = {
  styles: [{ name: 'Code Block ts', id: 'S-TS', type: 'Para+Char' }],
};

describe('an import of items', () => {
  it('makes the edits of its file, from the format and the text of its own items alone', async () => {
    const whole = await opened();
    const { markdown } = await exportItems(whole, [whole.item('A'), whole.item('U')], whole);
    const version = await opened();
    const { edits, problems, refused } = await importItems(
      version,
      [version.item('A')],
      { file: 'a.md', content: markdown.split('<!-- item U')[0]!.replace('First', 'Other') },
      version,
    );
    expect({ problems, refused }).toEqual({ problems: [], refused: [] });
    expect(await wordsAfter(version, edits, 'A')).toEqual(['Other words']);
    expect(version.asked).toEqual(['Files/Data/A/content.rtf', FORMAT]);
  });

  it('refuses an item whose edits the check cannot make, and goes on', async () => {
    const { project, documents, roles } = await opened();
    const edit = { kind: 'replace' as const, paragraph: 9, start: 0, end: 0, text: 'x' };
    const refused = await unwritten(
      { project, documents },
      [{ item: 'A', edit }],
      [{ item: 'A', paragraphs: [{ text: [{ text: 'x' }] }] }],
      roles,
    );
    expect(refused).toEqual([{ item: 'A', reason: expect.any(String) }]);
  });

  it('checks the edits on a copy, so that the caller makes them once', async () => {
    const { project, documents, roles } = await opened();
    const held = await documents.promises.text('A');
    const before = structuredClone(held);
    const shared = { ...documents, promises: { ...documents.promises, text: async () => held } };
    const edit = { kind: 'replace' as const, paragraph: 0, start: 0, end: 5, text: 'Other' };
    const refused = await unwritten(
      { project, documents: shared },
      [{ item: 'A', edit }],
      [{ item: 'A', paragraphs: [{ text: [{ text: 'Other words' }] }] }],
      roles,
    );
    expect(refused).toEqual([]);
    expect(held).toEqual(before);
  });

  it('stops on a read that fails, and calls it no refusal', async () => {
    const { project, documents, roles, locked } = await opened();
    locked.add('Files/Data/A/content.rtf');
    const edit = { kind: 'replace' as const, paragraph: 0, start: 0, end: 5, text: 'Other' };
    const asked = [{ item: 'A', paragraphs: [{ text: [{ text: 'Other words' }] }] }];
    const call = unwritten({ project, documents }, [{ item: 'A', edit }], asked, roles);
    expect(await stoppedBy(call)).toContain(refusalOf('Files/Data/A/content.rtf'));
  });

  it('adds no style where a later read fails', async () => {
    const whole = await opened({}, WITH_TS);
    const { structured } = await exportItems(whole, [whole.item('A'), whole.item('U')], whole);
    const content = JSON.stringify(
      structured.map((each, at) => ({ ...each, paragraphs: CHANGED[at] })),
    );
    const version = await opened({}, WITH_TS);
    const { project, item, locked } = version;
    // A style for code in a language takes itself as its next style.
    project.styles.find(({ id }) => id === 'S-TS')!.next = 'S-TS';
    const roles = styleRoles(project);
    locked.add(FORMAT);
    const before = stateOf(project);
    const heldRoles = structuredClone(roles);
    const call = importItems(
      version,
      [item('A'), item('U')],
      { file: 'a.json', content },
      { roles },
    );
    expect(await stoppedBy(call)).toContain(refusalOf(FORMAT));
    expect(stateOf(project)).toEqual(before);
    expect(roles).toEqual(heldRoles);
  });
});

/** Takes the folder in under the Draft, by the TargetFile field. */
const ingest = (version: Awaited<ReturnType<typeof opened>>) =>
  ingestMarkdown(version, version.item('DRAFT'), ROOT, version.roles, 'targetfile');

describe('an ingest of a folder', () => {
  /** Files in a folder and beside it, one of them an item's, and one that is no Markdown. */
  const FOLDER = {
    'zeta.md': 'Last words\n',
    'sub/two.md': 'Second\n',
    'sub/one.mdx': 'First\n',
    'skip.txt': 'No',
    'alpha.md': 'Other words\n',
  };

  it('adds the items in name order, and reads the Markdown, the format and the items that it changes', async () => {
    const version = await opened(FOLDER);
    const { asked } = version;
    const { added, edits, problems } = await ingest(version);
    expect(problems).toEqual([]);
    expect(added).toEqual(['sub', 'one', 'two', 'zeta']);
    const draft = version.item('DRAFT');
    expect(flatten([draft]).map(({ title }) => title)).toEqual([
      'Draft',
      'Alpha',
      undefined,
      'sub',
      'one',
      'two',
      'zeta',
    ]);
    expect(await wordsAfter(version, edits, 'A')).toEqual(['Other words']);
    expect(asked).toEqual([
      FORMAT,
      beside('alpha.md'),
      beside('sub/one.mdx'),
      beside('sub/two.md'),
      beside('zeta.md'),
      'Files/Data/A/content.rtf',
    ]);
  });

  it.each([beside('zeta.md'), 'Files/Data/A/content.rtf'])(
    'leaves the project as it was where the read of %s fails',
    async (file) => {
      const version = await opened(FOLDER);
      version.locked.add(file);
      const before = stateOf(version.project);
      expect(await stoppedBy(ingest(version))).toContain(refusalOf(file));
      expect(stateOf(version.project)).toEqual(before);
    },
  );

  it('gives the roles no language of a file that it does not take in', async () => {
    const files = {
      'code [A].md': '```ts\nlet x;\n```\n',
      'two [U].md': '```ts\none\n```\n\n```ts\ntwo\n```\n',
    };
    const version = await opened(files, { format: fencedOnLines });
    const held = structuredClone(version.roles);
    const before = stateOf(version.project);
    const { problems } = await ingest(version);
    expect(problems).toEqual([expect.stringMatching(/^two \[U\]\.md: Two of its code fences/u)]);
    expect(version.roles).toEqual(held);
    expect(stateOf(version.project)).toEqual(before);
  });
});

/**
 * How many documents an ingest of `count` files and its edits ask for, in a project with no plain
 * text, so that nothing near gives new words their look.
 */
async function documentsAskedFor(count: number): Promise<number> {
  const names = Array.from({ length: count }, (_, at) => `note-${at}.md`);
  const version = await opened(
    Object.fromEntries(names.map((name) => [name, `Words of ${name}\n`])),
    {
      items: [{ id: 'E', title: 'Empty' }],
    },
  );
  const { project, documents } = version;
  let asked = 0;
  const text: typeof documents.promises.text = async (id, part) => {
    asked += 1;
    return await documents.promises.text(id, part);
  };
  const counted = {
    project,
    documents: { ...documents, promises: { ...documents.promises, text } },
  };
  const { edits } = await ingestMarkdown(counted, version.item('DRAFT'), ROOT, version.roles);
  expect((await applyEdits(project, counted.documents.promises, edits)).size).toBe(count);
  expect(version.asked.filter((file) => file.startsWith('../'))).toHaveLength(count);
  return asked;
}

describe('an ingest of many files', () => {
  it('asks for no more documents for a file, however many come before it', async () => {
    const ten = await documentsAskedFor(10);
    const twenty = await documentsAskedFor(20);
    expect((await documentsAskedFor(30)) - twenty).toBe(twenty - ten);
  });
});

/** The project's model, with the folder's files still held by their path alone. */
async function modelWith(files: Record<string, string>) {
  const { project, documents, ...rest } = await opened(files);
  const read = { ...(await readModel(project)), documents };
  rest.asked.length = 0;
  return { read, ...rest };
}

describe('the classification of a folder', () => {
  const FOLDER = { 'b.md': '# B\n', 'a/c.mdx': 'C\n', 'a/D.MD': 'D\n', 'a/skip.txt': 'No' };

  it('reads the Markdown files in name order, and no document of the project', async () => {
    const { read, roles, asked } = await modelWith(FOLDER);
    const { files } = await classifyFolder(read, ROOT, roles);
    expect(files.map(({ file }) => file)).toEqual(['a/c.mdx', 'a/D.MD', 'b.md']);
    expect(asked).toEqual([beside('a/c.mdx'), beside('a/D.MD'), beside('b.md')]);
  });

  it('stops on a file whose read fails', async () => {
    const { read, roles, locked } = await modelWith(FOLDER);
    locked.add(beside('b.md'));
    expect(await stoppedBy(classifyFolder(read, ROOT, roles))).toContain(refusalOf(beside('b.md')));
  });
});
