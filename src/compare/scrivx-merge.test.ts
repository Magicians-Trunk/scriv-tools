import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { BinderItem } from '../binder/binder-item.ts';
import { flatten } from '../project/project.ts';
import { mergeScrivx, mergeScrivxText } from './scrivx-merge.ts';
import { writeScrivx } from '../project/scrivx.ts';
import type { Scrivx } from '../project/scrivx.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { heldProject } from '../../test/held-fixture.ts';

const dir = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'basic.scriv');

/** The fixture's project file as a model, a fresh copy each time. */
async function scrivx(): Promise<Scrivx> {
  const {
    dir: _dir,
    files: _files,
    file: _file,
    styles: _s,
    unsupported: _u,
    ...held
  } = await heldProject(dir);
  return structuredClone(held);
}

/** Base, and two sides as `change` leaves copies of it. */
async function sides(
  ours: (side: Scrivx) => void = () => {},
  theirs: (side: Scrivx) => void = () => {},
) {
  const [base, mine, other] = [await scrivx(), await scrivx(), await scrivx()];
  ours(mine);
  theirs(other);
  return mergeScrivx(base, mine, other);
}

const draft = (side: Scrivx) => side.binder.find(({ type }) => type === 'DraftFolder')!;
const research = (side: Scrivx) => side.binder.find(({ type }) => type === 'ResearchFolder')!;
const item = (side: Scrivx, id: string) => flatten(side.binder).find((each) => each.id === id)!;
const firstCustom = (side: Scrivx) => draft(side).children[0]!.metadata!.custom;
function reverseTop(side: Scrivx) {
  side.binder = side.binder.toReversed();
}
const rollTop = (side: Scrivx) => void side.binder.push(side.binder.shift()!);
const titles = (items: BinderItem[]) => items.map(({ title }) => title);
const newItem = (id: string, title: string): BinderItem => ({
  id,
  type: 'Text',
  created: '2026-11-06 01:00:00 -0500',
  modified: '2026-11-06 01:00:00 -0500',
  title,
  keywords: [],
  bookmarks: [],
  children: [],
});

/** The types of the folders that Scrivener makes itself, sorted, one for each such folder. */
const ownFolders = (side: Scrivx) =>
  flatten(side.binder)
    .map(({ type }) => type)
    .filter((type) => ['DraftFolder', 'ResearchFolder', 'TrashFolder'].includes(type))
    .toSorted();

const label = (id: string, name: string) => ({ id, name });

/** Gives each own folder and Scrivener's own collection a new ID, as a fresh project does. */
const renew = (tag: string) => (side: Scrivx) => {
  for (const each of [...side.binder, ...side.collections]) {
    each.id = `${tag}-${each.type}`;
  }
};
const types = ({ binder, collections }: Scrivx) =>
  [...binder, ...collections].map(({ type }) => type);

async function stamped(id: string, title: string) {
  const side = await scrivx();
  side.modId = id;
  draft(side).children.push(newItem(id, title));
  return writeScrivx(side);
}

describe('merging the project file', () => {
  it('never conflicts on the stamps, and takes the later', async () => {
    const { merged, conflicts } = await sides(
      (side) => {
        side.modified = '2026-11-06 01:00:00 -0500';
        side.modId = 'OURS';
      },
      (side) => {
        side.modified = '2026-11-06 02:00:00 -0500';
        side.modId = 'THEIRS';
      },
    );
    expect(conflicts).toEqual([]);
    expect(merged.modId).toBe('THEIRS');
    expect((await sides((side) => void (side.modId = 'OURS'))).merged.modId).toBe('OURS');
  });

  it('keeps items both sides added, ours first, and where each put it', async () => {
    const { merged, conflicts } = await sides(
      (side) => void draft(side).children.push(newItem('N1', 'Ours')),
      (side) => void draft(side).children.push(newItem('N2', 'Theirs')),
    );
    expect(conflicts).toEqual([]);
    expect(titles(draft(merged).children).slice(-2)).toEqual(['Ours', 'Theirs']);
    const first = await sides(
      undefined,
      (side) => void draft(side).children.unshift(newItem('N3', 'Top')),
    );
    expect(titles(draft(first.merged).children)[0]).toBe('Top');
  });

  it('merges an item field by field, and conflicts on one changed two ways', async () => {
    const id = draft(await scrivx()).children[0]!.id;
    const both = await sides(
      (side) => void (item(side, id).title = 'Renamed'),
      (side) =>
        void (item(side, id).metadata = {
          ...emptyMetadata(),
          custom: { F: 'value' },
          labelId: '3',
        }),
    );
    expect(both.conflicts).toEqual([]);
    expect(item(both.merged, id)).toMatchObject({
      title: 'Renamed',
      metadata: { labelId: '3', custom: { F: 'value' } },
    });
    const clash = await sides(
      (side) => void (item(side, id).title = 'Ours'),
      (side) => void (item(side, id).title = 'Theirs'),
    );
    expect(clash.conflicts).toMatchObject([{ kind: 'value', path: ['binder', id, 'title'] }]);
    expect(item(clash.merged, id).title).toBe('Ours');
  });

  it('never conflicts on selections and how an item was shown, and takes the later stamp', async () => {
    const id = draft(await scrivx()).children[0]!.id;
    const { merged, conflicts } = await sides(
      (side) => {
        item(side, id).textSettings = { textSelection: [1, 1] };
        item(side, id).corkboardAndOutliner = { expandedIds: ['A'] };
      },
      (side) => {
        item(side, id).textSettings = { textSelection: [2, 2] };
        item(side, id).modified = '2030-01-01 00:00:00 -0500';
        item(side, id).metadata = { ...emptyMetadata(), notesTextSelection: [3, 3] };
      },
    );
    expect(conflicts).toEqual([]);
    expect(item(merged, id).textSettings).toEqual({ textSelection: [1, 1] });
    expect(item(merged, id).modified).toBe('2030-01-01 00:00:00 -0500');
    expect(item(merged, id).metadata?.notesTextSelection).toEqual([3, 3]);
  });

  it('follows a move on one side, and conflicts on two moves or a loop', async () => {
    const [first, second] = draft(await scrivx()).children;
    const move = (side: Scrivx, id: string, to: BinderItem) => {
      const from = draft(side);
      const [held] = from.children.splice(
        from.children.findIndex((each) => each.id === id),
        1,
      );
      to.children.push(held!);
    };
    const moved = await sides(undefined, (side) => move(side, first!.id, research(side)));
    expect(moved.conflicts).toEqual([]);
    expect(research(moved.merged).children.map(({ id }) => id)).toContain(first!.id);
    expect(draft(moved.merged).children.map(({ id }) => id)).not.toContain(first!.id);
    const twice = await sides(
      (side) => move(side, first!.id, research(side)),
      (side) => move(side, first!.id, item(side, second!.id)),
    );
    expect(twice.conflicts).toMatchObject([{ kind: 'binder', item: first!.id, reason: 'moved' }]);
    const loop = await sides(
      (side) => move(side, first!.id, item(side, second!.id)),
      (side) => move(side, second!.id, item(side, first!.id)),
    );
    expect(loop.conflicts.map((each) => each.kind)).toContain('binder');
    expect(flatten(loop.merged.binder).filter(({ id }) => id === first!.id)).toHaveLength(1);
  });

  it('keeps one of each own folder where both sides move it, each to its own place', async () => {
    const { merged } = await sides(
      (side) => {
        reverseTop(side);
        draft(side).children.push(newItem('N1', 'Ours'));
      },
      (side) => {
        rollTop(side);
        draft(side).children.push(newItem('N2', 'Theirs'));
      },
    );
    expect(ownFolders(merged)).toEqual(['DraftFolder', 'ResearchFolder', 'TrashFolder']);
    expect(titles(draft(merged).children).slice(-2)).toEqual(['Ours', 'Theirs']);
    const ids = flatten(merged.binder).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps one of each own folder and collection when each side wrote them with new IDs', async () => {
    const [first, second] = draft(await scrivx()).children;
    const kept = await sides(
      (side) => {
        renew('OURS')(side);
        draft(side).children.push(newItem('N1', 'Ours'));
      },
      (side) => {
        renew('THEIRS')(side);
        item(side, second!.id).title = 'Theirs';
      },
    );
    expect(kept.conflicts).toEqual([]);
    expect(types(kept.merged)).toEqual(types(await scrivx()));
    expect(draft(kept.merged).id).toBe('OURS-DraftFolder');
    expect(kept.merged.collections.map(({ id }) => id)).toEqual([
      'OURS-Binder',
      'OURS-RecentSearch',
    ]);
    expect(titles(draft(kept.merged).children).at(-1)).toBe('Ours');
    expect(item(kept.merged, second!.id).title).toBe('Theirs');
    const moved = await sides(
      (side) => {
        renew('OURS')(side);
        research(side).children.push(draft(side).children.shift()!);
      },
      (side) => {
        renew('THEIRS')(side);
        item(side, second!.id).children.push(draft(side).children.shift()!);
      },
    );
    expect(moved.conflicts).toMatchObject([{ kind: 'binder', item: first!.id, reason: 'moved' }]);
    expect(types(moved.merged)).toEqual(types(await scrivx()));
    expect(research(moved.merged).children.map(({ id }) => id)).toContain(first!.id);
    expect(item(moved.merged, second!.id).children).toEqual(
      item(await scrivx(), second!.id).children,
    );
  });

  it('removes what one side removed, unless the other changed it', async () => {
    const id = draft(await scrivx()).children[0]!.id;
    const remove = (side: Scrivx) => void draft(side).children.shift();
    expect((await sides(remove)).conflicts).toEqual([]);
    expect(flatten((await sides(remove)).merged.binder).map((each) => each.id)).not.toContain(id);
    expect(
      flatten((await sides(remove, remove)).merged.binder).map((each) => each.id),
    ).not.toContain(id);
    const kept = await sides(remove, (side) => void (item(side, id).title = 'Changed'));
    expect(kept.conflicts).toMatchObject([{ kind: 'binder', item: id, reason: 'removed' }]);
    expect(item(kept.merged, id).title).toBe('Changed');
  });

  it('brings back a folder removed from under what the other side added', async () => {
    const id = draft(await scrivx()).children[0]!.id;
    const { merged, conflicts } = await sides(
      (side) => void draft(side).children.shift(),
      (side) => void item(side, id).children.push(newItem('N1', 'Under')),
    );
    expect(conflicts).toMatchObject([{ kind: 'binder', item: id, reason: 'removed' }]);
    expect(titles(item(merged, id).children)).toEqual(['Under']);
  });

  it("takes one side's order, and conflicts when both reordered", async () => {
    const swap = (side: Scrivx) => {
      const folder = draft(side);
      folder.children = folder.children.toReversed();
    };
    const roll = (side: Scrivx) => {
      const { children } = draft(side);
      children.push(children.shift()!);
    };
    const was = titles(draft(await scrivx()).children);
    expect(titles(draft((await sides(undefined, swap)).merged).children)).toEqual(was.toReversed());
    expect((await sides(swap, swap)).conflicts).toEqual([]);
    const clash = await sides(swap, roll);
    expect(clash.conflicts).toMatchObject([{ kind: 'binder', reason: 'order' }]);
  });

  it('conflicts when both reorder the top of the binder', async () => {
    expect((await sides(reverseTop, rollTop)).conflicts).toMatchObject([
      { kind: 'binder', item: '', reason: 'order' },
    ]);
  });

  it('takes away a custom field one side removed', async () => {
    const [base, mine, other] = [await scrivx(), await scrivx(), await scrivx()];
    for (const side of [base, mine]) {
      firstCustom(side).FIELD = 'held';
    }
    expect(firstCustom(mergeScrivx(base, mine, other).merged)).toEqual({});
  });

  it('takes away a setting one side removed', async () => {
    const [base, mine, other] = [await scrivx(), await scrivx(), await scrivx()];
    for (const side of [base, mine]) {
      side.templateFolderId = draft(side).id;
      side.autoComplete = [{ scope: 'all', word: 'word' }];
    }
    const { merged } = mergeScrivx(base, mine, other);
    expect('templateFolderId' in merged).toBe(false);
    expect('autoComplete' in merged).toBe(false);
  });

  it('merges lists of things by ID, and values one side changed', async () => {
    const { merged, conflicts } = await sides(
      (side) => void side.labelSettings.labels.push(label('90', 'Ours')),
      (side) => {
        side.labelSettings.labels.push(label('91', 'Theirs'));
        side.labelSettings.title = 'Tags';
        side.statusSettings.statuses.pop();
        side.keywords = [{ id: 'K', title: 'Word', color: [0, 0, 0], children: [] }];
        side.autoComplete = [{ scope: 'all', word: 'word' }];
      },
    );
    expect(conflicts).toEqual([]);
    expect(merged.labelSettings.title).toBe('Tags');
    expect(merged.labelSettings.labels.map(({ name }) => name).slice(-2)).toEqual([
      'Ours',
      'Theirs',
    ]);
    expect(merged.statusSettings.statuses).toHaveLength(
      (await scrivx()).statusSettings.statuses.length - 1,
    );
    expect(merged.keywords).toHaveLength(1);
    expect(merged.autoComplete).toHaveLength(1);
    const clash = await sides(
      (side) => void (side.labelSettings.labels[0]!.name = 'Ours'),
      (side) => void (side.labelSettings.labels[0]!.name = 'Theirs'),
    );
    expect(clash.conflicts).toHaveLength(1);
    const order = await sides(
      (side) => {
        side.labelSettings.labels = side.labelSettings.labels.toReversed();
      },
      (side) => void side.labelSettings.labels.push(side.labelSettings.labels.shift()!),
    );
    expect(order.conflicts).toHaveLength(1);
  });

  it('merges the text of three files, as a driver gets them, stamp and all', async () => {
    const file = fs.readFileSync(path.join(dir, 'basic.scrivx'), 'utf8');
    const { text, conflicts } = mergeScrivxText(
      file,
      await stamped('A', 'Ours'),
      await stamped('B', 'Theirs'),
    );
    expect(conflicts).toEqual([]);
    expect(text).toContain('<Title>Ours</Title>');
    expect(text).toContain('<Title>Theirs</Title>');
    expect(() => mergeScrivxText('<Other/>', file, file)).toThrow('holds no project');
  });
});

/** A target of so many words for an item. */
const target = (count: number) => ({ type: 'Words', notify: false, count });

describe('the merge of the writing targets', () => {
  it("takes each target that one side changed, and keeps ours' record of the sessions", async () => {
    const base = await scrivx();
    const { merged, conflicts } = await sides(
      ({ targets }) => {
        targets.session.count = 700;
        targets.previousSession.words = 11;
        targets.session.nextResetDate = 'ours';
      },
      ({ targets }) => {
        targets.draft.count = 50_000;
        targets.previousSession.words = 22;
        targets.session.nextResetDate = 'theirs';
      },
    );
    expect(conflicts).toEqual([]);
    expect(merged.targets).toEqual({
      ...base.targets,
      draft: { ...base.targets.draft, count: 50_000 },
      session: { ...base.targets.session, count: 700, nextResetDate: 'ours' },
      previousSession: { ...base.targets.previousSession, words: 11 },
    });
  });

  it('lists a target that both sides changed as a conflict, with the value of ours', async () => {
    const { merged, conflicts } = await sides(
      ({ targets }) => void (targets.draft.count = 1),
      ({ targets }) => void (targets.draft.count = 2),
    );
    expect(merged.targets.draft.count).toBe(1);
    expect(conflicts).toMatchObject([{ kind: 'value', path: ['targets', 'draft'] }]);
  });

  it("takes theirs' target of an item whose selection ours moved", async () => {
    const { id } = draft(await scrivx()).children[0]!;
    const { merged, conflicts } = await sides(
      (side) => void (item(side, id).textSettings = { textSelection: [4, 2] }),
      (side) =>
        void (item(side, id).textSettings = { textSelection: [0, 0], target: target(1200) }),
    );
    expect(conflicts).toEqual([]);
    expect(item(merged, id).textSettings).toEqual({
      textSelection: [4, 2],
      target: target(1200),
    });
  });
});

it('stops on a version that is not whole, which would merge as a smaller project', async () => {
  const whole = writeScrivx(await scrivx());
  const cut = whole.slice(0, whole.indexOf('</Binder>'));
  expect(() => mergeScrivxText(whole, whole, cut)).toThrow('a project that is not whole');
});
