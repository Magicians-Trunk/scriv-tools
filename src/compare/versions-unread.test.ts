/**
 * The calls that take versions of a project, on files held by their paths alone: each waits for the
 * files that it needs, reads no other, and gives what it gives for files already read.
 */
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { refusalOf, unreadFiles, unreadVersion } from '../../test/unread-project.ts';
import type { UnreadVersion } from '../../test/unread-project.ts';
import { binderPlaces } from '../binder/binder-compare.ts';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { projectDocuments } from '../document/document.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyProjectEdits, projectEdits } from '../edit/project-edits.ts';
import type { ProjectEdit } from '../edit/project-edit-types.ts';
import { openInMemory } from '../project/project.ts';
import { writeScrivx } from '../project/scrivx.ts';
import { mergePage } from './page-merge.ts';
import type { Page } from './page-merge.ts';
import { compareProjects } from './project-compare.ts';
import { mergeProjects } from './project-merge.ts';
import { plainText } from './text-compare.ts';

/** The time of each merge here. */
const NOW = new Date(2031, 1, 2, 3, 4, 5);

/** The project's compile format. */
const FORMAT = 'Settings/Compile Formats/Fixture-Format.scrformat';

/** The path of an item's file inside the project. */
const fileOf = (id: string, name: string) => `Files/Data/${id}/${name}`;

/** An item of a file of its own, which no compare or merge reads. */
const SCAN: ItemSpec = {
  id: 'SCAN',
  title: 'Scan',
  type: 'PDF',
  file: { extension: 'pdf', content: '%PDF' },
};

/** The version that both sides came from. */
const base = () =>
  fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'first words here', notes: 'noted' },
      { id: 'B', title: 'B', text: 'kept', synopsis: 'gist' },
      { id: 'U', text: 'named by its text' },
      SCAN,
    ],
  });

/** A version that changes a document, its notes and a synopsis, and has an item of its own. */
const ours = () =>
  fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'OURS words here', notes: 'noted by ours' },
      { id: 'B', title: 'B', text: 'kept', synopsis: 'our gist' },
      { id: 'U', text: 'named by its text' },
      SCAN,
      { id: 'O', title: 'O', text: 'only ours' },
    ],
  });

/** A version that changes the same document and synopsis, and has no untitled item. */
const theirs = () =>
  fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'THEIRS words there', notes: 'noted' },
      { id: 'B', title: 'B', text: 'kept by theirs', synopsis: 'their gist' },
      SCAN,
    ],
  });

/** The files of the documents that every version has. */
const SHARED = [
  fileOf('A', 'content.rtf'),
  fileOf('A', 'notes.rtf'),
  fileOf('B', 'content.rtf'),
  fileOf('B', 'synopsis.txt'),
];

const UNTITLED = fileOf('U', 'content.rtf');

/** A version whose files are all read in. */
async function readVersion({ dir, files }: FixtureFiles): Promise<ProjectVersion> {
  return { project: await openInMemory(dir, files), documents: projectDocuments(dir, files) };
}

/** The files that calls read of a version, in the order of their paths. */
const readOf = ({ asked }: UnreadVersion) => asked.toSorted();

/** Two versions whose files are held by their paths alone, and the same two read in. */
const pairs = async () => ({
  unread: [await unreadVersion(base()), await unreadVersion(theirs())] as const,
  read: [await readVersion(base()), await readVersion(theirs())] as const,
});

describe('a compare of versions whose files are not read', () => {
  it('gives the same changes, and reads the documents and formats alone', async () => {
    const { unread, read } = await pairs();
    const compared = await compareProjects(...unread);
    expect(compared).toEqual(await compareProjects(...read));
    expect(compared.documents.map(({ item, part }) => [item, part])).toEqual([
      ['A', 'content'],
      ['B', 'content'],
      ['U', 'content'],
    ]);
    expect(readOf(unread[0])).toEqual([...SHARED, UNTITLED, FORMAT]);
    expect(readOf(unread[1])).toEqual([...SHARED, FORMAT]);
  });

  it('reads only the items asked for, and what names an untitled item', async () => {
    const { unread } = await pairs();
    await compareProjects(...unread, new Set(['B']));
    const ofB = [fileOf('B', 'content.rtf'), fileOf('B', 'synopsis.txt')];
    expect(readOf(unread[0])).toEqual([...ofB, UNTITLED, FORMAT]);
    expect(readOf(unread[1])).toEqual([...ofB, FORMAT]);
  });

  it('finds the places of a binder from the text of its untitled items alone', async () => {
    const version = await unreadVersion(base());
    expect((await binderPlaces(version)).get('U')!.path).toEqual(['Draft', 'named by its text']);
    expect(readOf(version)).toEqual([UNTITLED]);
  });

  it('stops with the file that a read fails on', async () => {
    const [was, now] = (await pairs()).unread;
    const file = fileOf('B', 'synopsis.txt');
    now.locked.add(file);
    await expect(compareProjects(was, now)).rejects.toThrow(refusalOf(file));
    await expect(projectEdits(was, now)).rejects.toThrow(refusalOf(file));
  });
});

describe('the edits between versions whose files are not read', () => {
  it('are the same, and read nothing of an item that only the first version has', async () => {
    const { unread, read } = await pairs();
    expect(await projectEdits(...unread)).toEqual(await projectEdits(...read));
    expect(readOf(unread[0])).toEqual([...SHARED, FORMAT]);
    expect(readOf(unread[1])).toEqual([...SHARED, FORMAT]);
  });

  it('are made from the documents that they change alone', async () => {
    const edits = await projectEdits(...(await pairs()).read);
    const target = await unreadVersion(base());
    const read = await readVersion(base());
    const made = await applyProjectEdits(target, structuredClone(edits));
    expect(made.documents).toEqual((await applyProjectEdits(read, edits)).documents);
    expect(readOf(target)).toEqual([fileOf('A', 'content.rtf'), fileOf('B', 'content.rtf')]);
  });

  it('read a document once, whose edits come one at a time', async () => {
    const edits = await projectEdits(...(await pairs()).read);
    const each = edits.flatMap((edit): ProjectEdit[] =>
      edit.kind === 'document'
        ? edit.edits.toReversed().map((one) => ({ ...edit, edits: [one] }))
        : [edit],
    );
    expect(each.length).toBeGreaterThan(edits.length);
    const target = await unreadVersion(base());
    const promised = vi.spyOn(target.documents.promises, 'text');
    const made = await applyProjectEdits(target, each);
    expect(promised.mock.calls).toEqual([
      ['A', 'content'],
      ['B', 'content'],
    ]);
    expect(
      plainText(readParagraphs(target.project, made.documents!.get('A')!.content!)[0]!.text),
    ).toBe('THEIRS words there');
  });

  it('change nothing when a read fails', async () => {
    const edits = await projectEdits(...(await pairs()).read);
    const target = await unreadVersion(base());
    const before = writeScrivx(target.project);
    const file = fileOf('B', 'content.rtf');
    target.locked.add(file);
    await expect(applyProjectEdits(target, edits)).rejects.toThrow(refusalOf(file));
    expect(writeScrivx(target.project)).toBe(before);
  });
});

describe('a merge of versions whose files are not read', () => {
  it('gives the same conflicts and changes, and reads the documents and formats alone', async () => {
    const sides = [
      await unreadVersion(base()),
      await unreadVersion(ours()),
      await unreadVersion(theirs()),
    ] as const;
    const merged = await mergeProjects(...sides, { now: NOW });
    const same = await mergeProjects(
      await readVersion(base()),
      await readVersion(ours()),
      await readVersion(theirs()),
      { now: NOW },
    );
    expect(merged.conflicts).toMatchObject([
      { kind: 'document', item: 'A', part: 'content' },
      { kind: 'value', path: ['synopsis', 'B'] },
    ]);
    expect(merged.conflicts).toEqual(same.conflicts);
    expect(merged.changes).toEqual(same.changes);
    const [was, mine, other] = sides.map(readOf);
    expect(was).toEqual([...SHARED, FORMAT]);
    expect(mine).toEqual([...SHARED, fileOf('O', 'content.rtf'), FORMAT]);
    expect(other).toEqual([...SHARED, FORMAT]);
  });

  it('leaves ours as it was when a read fails', async () => {
    const mine = await unreadVersion(ours());
    const other = await unreadVersion(theirs());
    const before = writeScrivx(mine.project);
    const file = fileOf('B', 'content.rtf');
    other.locked.add(file);
    await expect(mergeProjects(await unreadVersion(base()), mine, other)).rejects.toThrow(
      refusalOf(file),
    );
    expect(writeScrivx(mine.project)).toBe(before);
  });
});

/** The three versions of a rebase, their files held by their paths alone. */
const rebased = async () => ({
  base: await unreadVersion(base()),
  ours: await unreadVersion(ours()),
  theirs: await unreadVersion(theirs()),
});

describe('a rebase of one document whose files are not read', () => {
  it('reads that document of each version, and no other file', async () => {
    const versions = await rebased();
    const { conflicts } = await rebaseDocument(versions, 'A', 'content');
    expect(conflicts).toHaveLength(1);
    for (const version of Object.values(versions)) {
      expect(readOf(version)).toEqual([fileOf('A', 'content.rtf')]);
    }
  });

  it('moves nothing of an item that theirs does not have', async () => {
    expect(await rebaseDocument(await rebased(), 'U', 'content')).toEqual({
      edits: [],
      conflicts: [],
    });
  });
});

describe('a merge of a page whose files are not read', () => {
  const { dir } = base();
  const page = (id: string, part: Page['part'] = 'content'): Page => ({ dir, id, part });
  const sides = () => ({
    base: unreadFiles(base()),
    ours: unreadFiles(ours()),
    theirs: unreadFiles(theirs()),
  });
  const filesOf = ({ base: was, ours: mine, theirs: other }: ReturnType<typeof sides>) => ({
    base: was.files,
    ours: mine.files,
    theirs: other.files,
  });

  it('reads the page and the styles, and gives the same files and conflicts', async () => {
    const unread = sides();
    const merged = await mergePage(page('A'), filesOf(unread));
    expect(merged).toEqual(
      await mergePage(page('A'), {
        base: base().files,
        ours: ours().files,
        theirs: theirs().files,
      }),
    );
    expect(merged.conflicts).toHaveLength(1);
    for (const { asked } of Object.values(unread)) {
      expect(asked.toSorted()).toEqual([fileOf('A', 'content.rtf'), 'Files/styles.xml']);
    }
  });

  it('reads no styles where one side alone changed the page', async () => {
    const unread = sides();
    const merged = await mergePage(page('A', 'notes'), filesOf(unread));
    expect(merged.conflicts).toEqual([]);
    expect(unread.ours.asked).toEqual([fileOf('A', 'notes.rtf')]);
  });

  it('stops with the file that a read fails on, and never takes it as not there', async () => {
    const unread = sides();
    const file = fileOf('A', 'content.rtf');
    unread.theirs.locked.add(file);
    await expect(mergePage(page('A'), filesOf(unread))).rejects.toThrow(refusalOf(file));
  });
});
