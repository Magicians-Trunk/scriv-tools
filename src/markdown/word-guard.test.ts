import { describe, expect, it } from 'vite-plus/test';
import { blank, ingested, modelOf } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { ChangeSet, ItemBack } from '../compile/change-set.ts';
import type { NewDocument } from '../compile/new-documents.ts';
import { readForEditing } from '../edit/editable.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { keepingWords } from './word-guard.ts';

const ROOT = '/docs';
const FILE = '/docs/a.md';

const none: ChangeSet = {
  was: [],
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
  now: { items: new Map(), texts: new Map(), compiled: new Map() },
};

/** The project again, with the items that each file went to, and the text of each. */
async function opened({ dir, files }: Blank) {
  const model = await readForEditing(await openInMemory(dir, files));
  const items = flatten(model.project.binder);
  const of = (name: string) =>
    items.find(({ metadata }) => metadata?.custom['targetfile'] === name)!;
  return { model, of, text: (name: string) => model.documents.promises.text(of(name).id) };
}

/** A project with three texts, the compiled text of one, and the change of it to `now`. */
async function changing(now: string) {
  const texts = { 'a.md': 'One two.\n', 'b.md': 'One three.\n', 'c.md': 'One.\n' };
  const project = await blank(texts);
  await ingested(project);
  const { model, of, text } = await opened(project);
  const { format } = await modelOf(project, 'GitHub');
  const held = {
    changed: new Map([[FILE, now]]),
    texts: new Map([[FILE, now]]),
    asWritten: new Map(),
    compiled: new Map([[FILE, texts['a.md']]]),
    frontItems: new Map(),
    fronts: [],
    left: [],
    standing: [],
  };
  const guarded = (change: Partial<ChangeSet>) =>
    keepingWords({ ...model, format }, { ...none, ...change }, held, ROOT);
  return { guarded, of, text };
}

const LEFT = (words: string) =>
  `a.md: its changes stay out, since the project would lose or repeat words that the file did not change: ${words}.`;

describe('keepingWords', () => {
  it('keeps a change whose words are the words that the file changed', async () => {
    const { guarded, of, text } = await changing('One three.\n');
    const items: ItemBack[] = [
      { item: of('a.md').id, file: FILE, text: { document: await text('b.md'), conflicts: [] } },
    ];
    expect(await guarded({ items })).toEqual({ set: { ...none, items }, left: [] });
  });

  it('leaves out, and names, a change that takes away a word that the file holds', async () => {
    const { guarded, of, text } = await changing('One two three.\n');
    const items: ItemBack[] = [
      { item: of('a.md').id, file: FILE, text: { document: await text('c.md'), conflicts: [] } },
      { item: of('b.md').id, file: '/docs/b.md', title: { title: 'New' } },
    ];
    expect(await guarded({ items })).toEqual({
      set: { ...none, items: [items[1]] },
      left: [LEFT('two')],
    });
  });

  it('leaves out a title and a new document that repeat a word', async () => {
    const { guarded, of, text } = await changing('One two. Four\n');
    const back = { item: of('a.md').id, file: FILE };
    const title = { ...back, title: { title: 'a one' } };
    expect(await guarded({ items: [title] })).toMatchObject({ left: [LEFT('one')] });
    const untitled = { ...back, title: { title: undefined } };
    expect(await guarded({ items: [untitled] })).toMatchObject({ left: [LEFT('a')] });
    of('c.md').title = undefined;
    const named = { item: of('c.md').id, file: FILE, title: { title: 'two' } };
    expect(await guarded({ items: [named] })).toMatchObject({ left: [LEFT('two')] });
    const document: NewDocument = {
      item: of('c.md'),
      place: { under: 'DRAFT' },
      collections: [],
      file: FILE,
      text: await text('c.md'),
    };
    const set = await guarded({ documents: [document] });
    expect(set).toEqual({ set: none, left: [LEFT('One')] });
  });

  it('leaves each change with its new document, where that of another file stays out', async () => {
    const { guarded, of, text } = await changing('One two. Four\n');
    const made = { place: { under: 'DRAFT' as const }, collections: [], text: await text('c.md') };
    const documents = [
      { ...made, item: of('c.md'), file: FILE },
      { ...made, item: of('b.md'), file: '/docs/b.md' },
    ];
    const part = { kind: 'text' as const, item: 'C' };
    const files = documents.map(({ file }, document) => ({ file, changes: [{ part, document }] }));
    const { set } = await guarded({ files, documents });
    expect(set).toMatchObject({
      files: [
        { file: FILE, changes: [] },
        { file: '/docs/b.md', changes: [{ document: 0 }] },
      ],
      documents: [documents[1]],
    });
  });
});
