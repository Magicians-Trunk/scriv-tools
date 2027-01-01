/**
 * The calls that edit a project, over files held by their path alone: each reads only the files that
 * it needs, reads them all before it changes anything, and changes nothing where one fails to read.
 */
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { changeItem, replaceNotes, setItemDetails } from '../binder/binder-edit.ts';
import { removeStylesheetStyle } from '../binder/list-styles.ts';
import { plainText } from '../compare/text-compare.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import { isFailedRead } from '../project/held-files.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { filledDocuments } from '../project/template-placeholders.ts';
import { readParagraphs } from './edit-pieces.ts';
import { applyEdits } from './editable.ts';
import type { ItemEdit } from './editable.ts';

/** A and B, each with text of its own, and C, which is empty. */
const ITEMS: FixtureOptions['items'] = [
  { id: 'A', title: 'Alpha', text: '\\fs30 First words', notes: 'A note' },
  { id: 'B', title: 'Beta', text: '\\fs40 <$template_lastName> words', styles: [STYLES.marked] },
  { id: 'C', title: 'Empty' },
];

const textOf = (id: string) => `Files/Data/${id}/content.rtf`;

/** The project, its files held by their paths alone once it is open. */
async function opened(items = ITEMS) {
  const version = await unreadVersion(fixtureFiles({ items }));
  const index = indexBinder(version.project.binder);
  return { ...version, item: (id: string) => findItem(index, id) };
}

type Opened = Awaited<ReturnType<typeof opened>>;

/** The documents that a call read, in order, each by its path in the project. */
const documentsRead = ({ asked }: Opened) =>
  asked.filter((file) => file.startsWith('Files/Data/') && file.endsWith('.rtf'));

/** What an edit can change in the project. */
const stateOf = ({ binder, styles }: Project) => structuredClone({ binder, styles });

/** Documents that give one copy of each text, as an edit of a session has them. */
function oneCopy({ promises }: Opened['documents']): Pick<DocumentReads, 'text'> {
  const read = new Map<string, Promise<DocumentText>>();
  return {
    text(id, part = 'content') {
      const held = read.get(`${part}/${id}`) ?? promises.text(id, part);
      read.set(`${part}/${id}`, held);
      return held;
    },
  };
}

/** Puts `text` in place of the first word of an item's first paragraph. */
const typed = (item: string, text: string): ItemEdit => ({
  item,
  edit: { kind: 'replace', paragraph: 0, start: 0, end: 5, text },
});

/** Adds a paragraph at the start of an item's text. */
const added = (item: string, text: string): ItemEdit => ({
  item,
  edit: { kind: 'insert', at: 0, paragraphs: [{ text: [{ text }] }] },
});

const wordsOf = (project: Project, document: DocumentText) =>
  readParagraphs(project, document).map(({ text }) => plainText(text));

/** The size of the first words of a document's first paragraph, in points. */
const sizeOf = ({ paragraphs }: DocumentText) =>
  paragraphs[0]!.content.find((node) => node.kind === 'text')!.format.size;

describe('applyEdits', () => {
  it('reads the text of its own item alone', async () => {
    const version = await opened();
    const { project, documents } = version;
    const changed = await applyEdits(project, documents.promises, [typed('A', 'Other')]);
    expect([...changed.keys()]).toEqual(['A']);
    expect(wordsOf(project, changed.get('A')!.content)).toEqual(['Other words']);
    expect(new Set(documentsRead(version))).toEqual(new Set([textOf('A')]));
  });

  it('gives new words in an empty item the look of the nearest plain text', async () => {
    const version = await opened();
    const { project, documents } = version;
    const changed = await applyEdits(project, documents.promises, [added('C', 'New')]);
    expect(sizeOf(changed.get('C')!.content)).toBe(20);
    expect(new Set(documentsRead(version))).toEqual(new Set([textOf('B')]));
  });

  it('takes the look from a text as an edit before it left it', async () => {
    const version = await opened([
      { id: 'A', title: 'Alpha', text: '\\fs30 First words' },
      {
        id: 'H',
        title: 'Heads',
        text: `<$Scr_Ps::0>Title${PARA}<!$Scr_Ps::0>\\fs40 Plain`,
        styles: [STYLES.heading],
      },
      { id: 'C', title: 'Empty' },
    ]);
    const { project } = version;
    const edits: ItemEdit[] = [
      { item: 'H', edit: { kind: 'remove', first: 1, count: 1 } },
      added('C', 'New'),
    ];
    const shared = await applyEdits(project, oneCopy(version.documents), edits);
    expect(sizeOf(shared.get('C')!.content)).toBe(15);
    const afresh = await applyEdits(project, version.documents.promises, edits);
    expect(sizeOf(afresh.get('C')!.content)).toBe(20);
  });

  it('changes no text where a later read fails', async () => {
    const version = await opened();
    const { project, locked } = version;
    const documents = oneCopy(version.documents);
    const held = await documents.text('A');
    const before = structuredClone(held);
    locked.add(textOf('B'));
    const failed: unknown = await applyEdits(project, documents, [
      typed('A', 'Other'),
      typed('B', 'Other'),
    ]).catch((error: unknown) => error);
    expect(isFailedRead(failed)).toBe(true);
    expect(String(failed)).toContain(refusalOf(textOf('B')));
    expect(held).toEqual(before);
  });

  it("changes an item's one copy with every edit of it", async () => {
    const version = await opened();
    const { project } = version;
    const documents = oneCopy(version.documents);
    const changed = await applyEdits(project, documents, [
      typed('A', 'Other'),
      typed('B', 'x'),
      added('A', 'New'),
    ]);
    expect(changed.get('A')!.content).toBe(await documents.text('A'));
    expect(wordsOf(project, changed.get('A')!.content)).toEqual(['New', 'Other words']);
  });
});

describe('withEdits', () => {
  it('reads the texts that its edits change, and keeps the rest of each change', async () => {
    const version = await opened();
    const documents = new Map([['A', { synopsis: 'In brief' }]]);
    const merged = await withEdits(version, documents, [typed('A', 'Other')]);
    expect(merged.get('A')).toMatchObject({ synopsis: 'In brief', content: expect.any(Object) });
    expect(new Set(documentsRead(version))).toEqual(new Set([textOf('A')]));
    expect(documents.get('A')).toEqual({ synopsis: 'In brief' });
  });
});

/** Each call that changes an item's details, with new notes and a new title. */
const DETAILS: [string, (version: Opened) => Promise<unknown>][] = [
  [
    'changeItem',
    ({ project, documents, item }) =>
      changeItem(project, documents.promises, item('A'), { title: 'New', notes: 'Other' }),
  ],
  [
    'setItemDetails',
    (version) => setItemDetails(version, version.item('A'), { title: 'New', notes: 'Other' }),
  ],
];

describe.each(DETAILS)('%s', (_name, change) => {
  it("reads the item's notes, and its text for the look of plain text", async () => {
    const version = await opened();
    await change(version);
    expect(version.item('A').title).toBe('New');
    expect(documentsRead(version)).toEqual(['Files/Data/A/notes.rtf', textOf('A')]);
  });

  it.each(['Files/Data/A/notes.rtf', textOf('A')])(
    'leaves the item as it was where the read of %s fails',
    async (file) => {
      const version = await opened();
      version.locked.add(file);
      const before = stateOf(version.project);
      await expect(change(version)).rejects.toThrow(refusalOf(file));
      expect(stateOf(version.project)).toEqual(before);
    },
  );
});

describe('changeItem with no notes', () => {
  it('reads no document', async () => {
    const version = await opened();
    const { project, documents, item } = version;
    const synopsis = 'In brief';
    const change = { title: 'New', synopsis };
    expect(await changeItem(project, documents.promises, item('A'), change)).toEqual({ synopsis });
    expect(version.asked).toEqual([]);
  });
});

describe('replaceNotes', () => {
  it('leaves the notes as they were where the read of the look fails', async () => {
    const version = await opened();
    const documents = oneCopy(version.documents);
    const notes = await documents.text('A', 'notes');
    const before = structuredClone(notes);
    version.locked.add(textOf('A'));
    await expect(
      replaceNotes(version.project, documents, version.item('A'), 'Other'),
    ).rejects.toThrow(refusalOf(textOf('A')));
    expect(notes).toEqual(before);
  });
});

describe('removeStylesheetStyle', () => {
  it('takes the style out of each text that lists it and does not use it', async () => {
    const version = await opened();
    const { project, documents } = version;
    const changed = await removeStylesheetStyle(project, documents.promises, 'Marked');
    expect([...changed.keys()]).toEqual(['B']);
    expect(changed.get('B')!.content!.styleIds).toEqual([]);
    expect(project.styles.some(({ name }) => name === 'Marked')).toBe(false);
  });

  it('keeps the style where the read of a later text fails', async () => {
    const version = await opened();
    version.locked.add(textOf('B'));
    const before = stateOf(version.project);
    await expect(
      removeStylesheetStyle(version.project, version.documents.promises, 'Marked'),
    ).rejects.toThrow(refusalOf(textOf('B')));
    expect(stateOf(version.project)).toEqual(before);
  });
});

describe('the placeholders of a project made from a template', () => {
  it("come from each item's text, and stop on one that fails to read", async () => {
    const version = await opened();
    const author = { lastName: 'Lovelace' };
    const filled = await filledDocuments(version.project, author, 'given-first');
    expect([...filled.keys()]).toEqual(['B']);
    expect(documentsRead(version)).toEqual(['A', 'B'].map(textOf));
    const other = await opened();
    other.locked.add(textOf('B'));
    await expect(filledDocuments(other.project, author, 'given-first')).rejects.toThrow(
      refusalOf(textOf('B')),
    );
  });
});
