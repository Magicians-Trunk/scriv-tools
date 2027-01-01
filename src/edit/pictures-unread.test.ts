/**
 * The pictures that edits put in, over files held by their path alone: each edit reads a picture's
 * file when it comes to it, one after another, and one that stops on a failed read changes nothing.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { pngFile } from '../../test/png-file.ts';
import { footnote, PARA } from '../../test/rtf-builder.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { mergeDocument } from '../compare/document-merge.ts';
import type { DocumentText } from '../document/document.ts';
import { textBytes } from '../project/files.ts';
import { isFailedRead } from '../project/held-files.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { readItems } from '../markdown/item-forms.ts';
import { itemEdits } from '../markdown/item-imports.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { composeEdits, documentEdits, makeEdits, reverseEdits } from './document-edits.ts';
import { insertParagraphs } from './edit.ts';
import { EditError } from './edit-pieces.ts';
import type { Inline } from './edit-pieces.ts';
import { asWritten } from './edit-pictures.ts';
import { shapeTable } from './edit-tables.ts';
import { replaceInlines, replaceNoteText, replaceRange, replaceText } from './edit-text.ts';
import { applyEdits, editDocumentAsync } from './editable.ts';
import type { DocumentEdit } from './editable.ts';
import { applyProjectEdits } from './project-edits.ts';

/** The project, with pictures beside its items, each file held by its path alone once it is open. */
async function opened() {
  const fixture = fixtureFiles({
    items: [
      { id: 'A', title: 'Alpha', text: `one two${PARA}three${footnote('said')}`, notes: 'A note' },
      { id: 'B', title: 'Beta', text: 'four' },
    ],
  });
  const at = (name: string) => path.join(fixture.dir, 'pictures', name);
  await fixture.files.writeAll([[at('first.png'), pngFile(4, 6)]]);
  await fixture.files.writeAll([[at('second.png'), pngFile(8, 2)]]);
  await fixture.files.writeAll([[at('other.png'), pngFile(1, 1)]]);
  await fixture.files.writeAll([[at('damaged.png'), textBytes('not a picture')]]);
  const version = await unreadVersion(fixture);
  const picture = (name: string, note: 'picture' | 'image' = 'picture'): Inline => ({
    text: at(name),
    note,
  });
  return { ...version, picture };
}

type Opened = Awaited<ReturnType<typeof opened>>;

const FIRST = 'pictures/first.png';
const SECOND = 'pictures/second.png';

/** The pictures that a call read, in order. */
const picturesRead = ({ asked }: Opened) => asked.filter((file) => file.startsWith('pictures/'));

/** The kind and the name of each picture and image that a document holds, in order. */
const picturesIn = ({ paragraphs }: DocumentText) =>
  paragraphs.flatMap(({ content }) =>
    content.flatMap((node) => {
      if (node.kind === 'picture') {
        return [node.picture.name];
      }
      return node.kind === 'image' ? [path.basename(node.path, '.png')] : [];
    }),
  );

/** What an edit can change in the project. */
const stateOf = (project: Project) => structuredClone({ ...project, files: undefined });

/** What stopped a call. */
const stopOf = async (call: Promise<unknown>): Promise<unknown> =>
  await call.then(
    () => undefined,
    (error: unknown) => error,
  );

/** Checks that a call stopped on the failed read of the second picture, and not on a refusal. */
async function stopsOnSecond(call: Promise<unknown>) {
  const stopped = await stopOf(call);
  expect(isFailedRead(stopped)).toBe(true);
  expect(stopped).not.toBeInstanceOf(EditError);
  expect(String(stopped)).toContain(refusalOf(SECOND));
}

/** Two paragraphs, each with a picture. */
const twoParagraphs = ({ picture }: Opened) => [
  { text: [picture('first.png')] },
  { text: [picture('second.png', 'image')] },
];

/** Each call that changes one document, with two pictures to put in it. */
const CALLS: [string, (version: Opened, document: DocumentText) => Promise<void>][] = [
  [
    'insertParagraphs',
    (version, document) => insertParagraphs(version.project, document, 1, twoParagraphs(version)),
  ],
  [
    'replaceRange',
    ({ project, picture }, document) =>
      replaceRange(project, document, 0, { start: 0, end: 3 }, [
        picture('first.png'),
        { text: 'new', style: 'Code Span' },
        picture('second.png'),
      ]),
  ],
  [
    'replaceText',
    ({ project, picture }, document) =>
      replaceText(project, document, 0, 'two', [picture('first.png'), picture('second.png')]),
  ],
  [
    'replaceInlines',
    ({ project, picture }, document) =>
      replaceInlines(project, document, 0, 0, 1, [picture('first.png'), picture('second.png')]),
  ],
  [
    'shapeTable',
    ({ project, picture }, document) =>
      shapeTable(project, document, 0, 0, [
        [[{ text: [picture('first.png')] }]],
        [[{ text: [picture('second.png')] }]],
      ]),
  ],
  [
    'makeEdits',
    ({ project, picture }, document) =>
      makeEdits(project, document, [
        { kind: 'insert', at: 0, paragraphs: [{ text: [picture('second.png')] }] },
        { kind: 'insert', at: 1, paragraphs: [{ text: [picture('first.png')] }] },
      ]),
  ],
  [
    'editDocumentAsync',
    (version, document) =>
      editDocumentAsync(version.project, version.documents.promises, 'A', document, [
        { kind: 'remove', first: 1, count: 1 },
        { kind: 'insert', at: 0, paragraphs: twoParagraphs(version) },
      ]),
  ],
];

describe.each(CALLS)('%s', (_name, change) => {
  it('reads the files of its pictures alone, one after another', async () => {
    const version = await opened();
    const document = await version.documents.promises.text('A');
    await change(version, document);
    expect(picturesRead(version)).toEqual([FIRST, SECOND]);
    expect(new Set(picturesIn(document))).toEqual(new Set(['first', 'second']));
  });

  it('leaves the document as it was where the second picture fails to read', async () => {
    const version = await opened();
    const document = await version.documents.promises.text('A');
    const before = structuredClone(document);
    version.locked.add(SECOND);
    await stopsOnSecond(change(version, document));
    expect(picturesRead(version)).toEqual([FIRST]);
    expect(document).toEqual(before);
  });
});

describe('replaceNoteText', () => {
  it('leaves the document as it was where the note cannot take the change', async () => {
    const { project, documents } = await opened();
    const document = await documents.promises.text('A');
    const before = structuredClone(document);
    await expect(replaceNoteText(project, document, 1, 0, 'x')).rejects.toThrow(EditError);
    expect(document).toEqual(before);
  });
});

/** The insert of one picture at the start of a text. */
const withPicture = (picture: Inline): DocumentEdit => ({
  kind: 'insert',
  at: 0,
  paragraphs: [{ text: [picture] }],
});

describe('applyEdits', () => {
  it('changes no text where a picture of a later text fails to read', async () => {
    const version = await opened();
    const { project, documents, picture } = version;
    const texts = { A: await documents.promises.text('A'), B: await documents.promises.text('B') };
    const before = structuredClone(texts);
    version.locked.add(SECOND);
    const edits = [
      { item: 'A', edit: withPicture(picture('first.png')) },
      { item: 'B', edit: withPicture(picture('second.png')) },
    ];
    const held = { text: async (id: string) => texts[id === 'A' ? 'A' : 'B'] };
    await stopsOnSecond(applyEdits(project, held, edits));
    expect(texts).toEqual(before);
    version.locked.clear();
    await applyEdits(project, held, edits);
    expect([texts.A, texts.B].map(picturesIn)).toEqual([['first'], ['second']]);
    expect(picturesRead(version)).toEqual([FIRST, SECOND]);
  });
});

describe('applyProjectEdits', () => {
  it('leaves the project and its documents as they were where a picture fails to read', async () => {
    const version = await opened();
    const { project, documents, picture } = version;
    const item = findItem(indexBinder(project.binder), 'A');
    const text = await documents.promises.text('A');
    const was = { text: structuredClone(text), project: stateOf(project) };
    version.locked.add(SECOND);
    const shared = {
      ...documents,
      promises: { ...documents.promises, text: async () => text },
    };
    const call = applyProjectEdits({ project, documents: shared }, [
      { kind: 'styles', styles: project.styles.slice(1) },
      { kind: 'set-item', item: { ...item, title: 'New', children: [] }, was: item },
      { kind: 'document', item: 'A', part: 'content', edits: [withPicture(picture('first.png'))] },
      { kind: 'document', item: 'A', part: 'content', edits: [withPicture(picture('second.png'))] },
    ]);
    await stopsOnSecond(call);
    expect(stateOf(project)).toEqual(was.project);
    expect(text).toEqual(was.text);
  });
});

/** Text A, and A with a linked image at its file's own size in its first paragraph. */
async function versions() {
  const version = await opened();
  const was = await version.documents.promises.text('A');
  const now = structuredClone(was);
  const image = version.picture('second.png', 'image');
  const edits: DocumentEdit[] = [
    { kind: 'replace', paragraph: 0, start: 3, end: 3, text: [{ text: ' ' }, image] },
  ];
  await makeEdits(version.project, now, edits);
  // The files come anew, so that the comparison reads the image for itself.
  return { ...(await opened()), was, now, edits };
}

describe('a comparison of two versions of a document', () => {
  it('waits for the file of an image, and stops on one that fails to read', async () => {
    const version = await versions();
    const { project, was, now } = version;
    expect((await documentEdits(project, was, now)).map(({ kind }) => kind)).toEqual(['replace']);
    expect(picturesRead(version)).toEqual([SECOND]);
    const other = await versions();
    other.locked.add(SECOND);
    const before = structuredClone([other.was, other.now]);
    await stopsOnSecond(documentEdits(other.project, other.was, other.now));
    await stopsOnSecond(mergeDocument(other.project, other.was, other.was, other.now));
    await stopsOnSecond(composeEdits(other.project, other.was, other.edits, []));
    await stopsOnSecond(reverseEdits(other.project, other.was, other.edits));
    expect([other.was, other.now]).toEqual(before);
  });
});

/** The edits of an import that adds two pictures to A. */
async function imported(version: Opened, names: [string, string]) {
  const { project, documents, picture } = version;
  const model = { project, documents };
  const items = await readItems(model, project.binder);
  const paragraphs = names.map((name) => ({ text: [picture(name)] }));
  return await itemEdits(model, items, [{ item: 'A', paragraphs }], styleRoles(project));
}

describe('an import of paragraphs with pictures', () => {
  it('stops on a picture that fails to read, and refuses no item', async () => {
    const version = await opened();
    version.locked.add(SECOND);
    const before = stateOf(version.project);
    await stopsOnSecond(imported(version, ['first.png', 'second.png']));
    expect(stateOf(version.project)).toEqual(before);
  });

  it.each([
    ['gone.png', 'There is no file at'],
    ['damaged.png', 'has no size this can read.'],
  ])('refuses the item alone for %s', async (name, reason) => {
    const { edits, refused } = await imported(await opened(), ['first.png', name]);
    expect(edits).toEqual([]);
    expect(refused).toEqual([{ item: 'A', reason: expect.stringContaining(reason) }]);
    expect(refused[0]!.reason).toContain(`pictures/${name}`);
  });
});

describe('asWritten', () => {
  it('pairs each picture with the next one that the document holds', async () => {
    const version = await opened();
    const document = await version.documents.promises.text('A');
    await insertParagraphs(version.project, document, 0, [
      { text: [version.picture('first.png'), version.picture('second.png')] },
    ]);
    const swapped = [{ text: [version.picture('first.png'), version.picture('other.png')] }];
    expect(await asWritten(version.files, document, swapped)).toEqual([
      { text: [{ text: 'first', note: 'picture' }, version.picture('other.png')] },
    ]);
  });
});
