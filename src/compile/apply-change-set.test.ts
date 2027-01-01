import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readSnapshots } from '../project/snapshots.ts';
import { applyChangeSet, UNCOMPILE_SNAPSHOT, withEdits } from './apply-change-set.ts';
import type { ChangeSet } from './change-set.ts';

/** Two items, each with a paragraph of text. */
const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'Alpha words' },
  { id: 'B', title: 'Beta', text: 'Beta words' },
];

/** A change set with nothing in it, to fill in. */
const EMPTY: ChangeSet = {
  was: [],
  files: [],
  items: [],
  documents: [],
  ties: [],
  sections: [],
  unsureMoves: [],
  unsureWords: [],
  unsureLinks: [],
  unsureHeadings: [],
  unsureComments: [],
  moved: [],
  newFiles: [],
  gone: [],
  now: { items: new Map(), texts: new Map(), compiled: new Map() },
};

/** A project in memory, read with its compile format, and its folder and files. */
async function opened(options: FixtureOptions) {
  const trash: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
  const { dir, files } = fixtureFiles({ topLevel: [trash], ...options });
  return { dir, files, model: await readModel(await openInMemory(dir, files)) };
}

/** The titles of the items, each with the titles of the items under it. */
const tree = (items: readonly BinderItem[]): unknown[] =>
  items.map(({ title, children }) =>
    children.length === 0 ? title : { [title!]: tree(children) },
  );

/** The Draft folder's tree, and the Trash's. */
function draftAndTrash(binder: readonly BinderItem[]) {
  const of = (type: string) => tree(binder.find((item) => item.type === type)!.children);
  return { draft: of('DraftFolder'), trash: of('TrashFolder') };
}

describe('applyChangeSet', () => {
  it("makes an item's title, text, synopsis and notes, with a snapshot of its text first", async () => {
    const { dir, files, model } = await opened({ items: ITEMS });
    const text = await model.documents.promises.text('B');
    const set: ChangeSet = {
      ...EMPTY,
      items: [
        {
          item: 'A',
          file: 'out.md',
          title: { title: 'Alpha 2' },
          text: { document: text, conflicts: [] },
          synopsis: { synopsis: 'In short' },
          notes: { document: text, conflicts: [] },
        },
      ],
    };
    const documents = applyChangeSet(model, set, model.project);
    expect(documents.get('A')).toEqual({
      content: text,
      synopsis: 'In short',
      notes: text,
      snapshot: UNCOMPILE_SNAPSHOT,
    });
    await saveProject(model.project, { documents, now: new Date('2026-12-12T10:00:00Z') });
    const saved = await readModel(await openInMemory(dir, files));
    const words = async (part?: 'notes') =>
      readParagraphs(saved.project, await saved.documents.promises.text('A', part)).map((each) =>
        plainText(each.text),
      );
    expect(draftAndTrash(saved.project.binder).draft).toEqual(['Alpha 2', 'Beta']);
    expect(await words()).toEqual(['Beta words']);
    expect(await words('notes')).toEqual(['Beta words']);
    expect(await readSnapshots(dir, 'A', files.promises)).toEqual([
      expect.objectContaining({ title: UNCOMPILE_SNAPSHOT }),
    ]);
  });

  it('renames an item, and takes no snapshot of it, as its text stays', async () => {
    const { dir, files, model } = await opened({ items: [...ITEMS, { id: 'E', title: 'Empty' }] });
    const set: ChangeSet = {
      ...EMPTY,
      items: [{ item: 'E', file: 'out.md', title: { title: 'Full' } }],
    };
    const documents = applyChangeSet(model, set, model.project);
    expect(documents.get('E')).toEqual({});
    await saveProject(model.project, { documents, now: new Date('2026-12-12T10:00:00Z') });
    const saved = await readModel(await openInMemory(dir, files));
    expect(draftAndTrash(saved.project.binder).draft).toEqual(['Alpha', 'Beta', 'Full']);
    expect(await readSnapshots(dir, 'E', files.promises)).toEqual([]);
  });

  it('takes no snapshot where the text stays as the item holds it, as after a conflict', async () => {
    const { dir, files, model } = await opened({ items: ITEMS });
    const set: ChangeSet = {
      ...EMPTY,
      items: [
        {
          item: 'A',
          file: 'out.md',
          text: { document: await model.documents.promises.text('A'), conflicts: [] },
        },
      ],
    };
    const documents = applyChangeSet(model, set, model.project);
    const { written } = await saveProject(model.project, {
      documents,
      now: new Date('2026-12-12T10:00:00Z'),
    });
    expect(written).toEqual([]);
    expect(await readSnapshots(dir, 'A', files.promises)).toEqual([]);
  });

  it('gives each item of a moved file the TargetFile of its new path, where it takes one', async () => {
    const items = ITEMS.map((item) => ({ ...item, custom: { targetfile: 'old.md' } }));
    const { model } = await opened({ items });
    const set: ChangeSet = {
      ...EMPTY,
      moved: [
        {
          from: 'old.md',
          to: 'new.md',
          items: [
            { item: 'A', targetFile: 'new.md' },
            { item: 'B', noMapBack: [{ reason: 'folder-target', value: 'old.md' }] },
          ],
        },
      ],
    };
    expect(applyChangeSet(model, set, model.project)).toEqual(new Map());
    const [alpha, beta] = model.project.binder[0]!.children;
    expect(alpha!.metadata!.custom.targetfile).toBe('new.md');
    expect(beta!.metadata!.custom.targetfile).toBe('old.md');
  });

  it('leaves an item that it takes out of the compile with no metadata, where it held no more', async () => {
    const { model } = await opened({ items: ITEMS });
    const set: ChangeSet = {
      ...EMPTY,
      sections: [{ item: 'A', file: 'out.md', fix: 'exclude' }],
    };
    applyChangeSet(model, set, model.project);
    const [alpha, beta] = model.project.binder[0]!.children;
    expect(alpha).not.toHaveProperty('metadata');
    expect(beta!.metadata!.includeInCompile).toBe(true);
  });

  it('puts each new document in its place, with its text, and takes no snapshot of it', async () => {
    const { model } = await opened({ items: ITEMS });
    const item = newBinderItem('Text', 'Gamma');
    const text = await model.documents.promises.text('B');
    const set: ChangeSet = {
      ...EMPTY,
      documents: [{ item, place: { after: 'A' }, collections: [], file: 'out.md', text }],
    };
    expect(applyChangeSet(model, set, model.project)).toEqual(
      new Map([[item.id, { content: text }]]),
    );
    expect(draftAndTrash(model.project.binder).draft).toEqual(['Alpha', 'Gamma', 'Beta']);
  });

  it("moves a gone file's items to the Trash, and leaves the subdocuments that stay out in their place", async () => {
    const items: ItemSpec[] = [
      {
        id: 'A',
        title: 'Alpha',
        children: [
          { id: 'C', title: 'Gamma', children: [{ id: 'E', title: 'Epsilon' }] },
          { id: 'D', title: 'Delta' },
        ],
      },
      { id: 'B', title: 'Beta' },
    ];
    const { model } = await opened({ items });
    const set: ChangeSet = {
      ...EMPTY,
      gone: [
        { file: 'a.md', items: ['A', 'D', 'E'] },
        { file: 'b.md', items: ['B'], noMapBack: [{ reason: 'file-gone' }] },
      ],
    };
    applyChangeSet(model, set, model.project);
    expect(draftAndTrash(model.project.binder)).toEqual({
      draft: ['Gamma', 'Beta'],
      trash: [{ Alpha: ['Delta'] }, 'Epsilon'],
    });
  });

  it('adds each style that a document names from the committed side, where the project lacks it', async () => {
    const extra: FixtureStyle = { name: 'Extra', id: 'S-EXTRA', type: 'Para' };
    const committed = (await opened({ items: ITEMS, styles: [extra] })).model;
    const { model } = await opened({ items: ITEMS });
    const held = model.project.styles.length;
    const text = await model.documents.promises.text('B');
    const named = { ...text, styleIds: [...text.styleIds, 'S-EXTRA'] };
    const set: ChangeSet = {
      ...EMPTY,
      items: [{ item: 'B', file: 'out.md', text: { document: named, conflicts: [] } }],
    };
    applyChangeSet(model, set, committed.project);
    applyChangeSet(model, set, committed.project);
    expect(model.project.styles).toHaveLength(held + 1);
    expect(model.project.styles.at(-1)).toEqual(expect.objectContaining({ name: 'Extra' }));
  });
});

describe('withEdits', () => {
  it("puts each edited item's text in place of its content, and keeps the rest of its change", async () => {
    const { model } = await opened({ items: ITEMS });
    const changed = new Map([
      ['A', { synopsis: 'Kept', snapshot: UNCOMPILE_SNAPSHOT }],
      ['B', { synopsis: 'Beside' }],
    ]);
    const edit = { kind: 'replace', paragraph: 0, start: 0, end: 5, text: 'Gamma' } as const;
    const documents = await withEdits(model, changed, [{ item: 'A', edit }]);
    expect(documents.get('A')).toMatchObject({ synopsis: 'Kept', snapshot: UNCOMPILE_SNAPSHOT });
    const paragraphs = readParagraphs(model.project, documents.get('A')!.content!);
    expect(paragraphs.map(({ text }) => plainText(text))).toEqual(['Gamma words']);
    expect(documents.get('B')).toEqual({ synopsis: 'Beside' });
    expect(changed.get('A')).not.toHaveProperty('content');
  });
});
