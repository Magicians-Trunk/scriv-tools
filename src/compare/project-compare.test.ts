import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureFiles, FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { setItem } from '../binder/binder-edit.ts';
import { addItem, moveItem, trashItem } from '../binder/binder-place.ts';
import { emptyMetadata, newBinderItem } from '../binder/binder-item.ts';
import type { ItemMetadata } from '../binder/binder-item.ts';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { compileModel } from '../compile/compile.ts';
import { FORMAT_EXTENSION } from '../compile/compile-format.ts';
import { projectDocuments } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import {
  comparedFile,
  compareProjects,
  readComparedFormats,
  styleFace,
} from './project-compare.ts';
import type { ProjectComparison } from './project-compare.ts';
import { applyProjectEdits, projectEdits } from '../edit/project-edits.ts';
import type { Choose } from './document-merge.ts';
import { mergeProjects } from './project-merge.ts';
import { markupText } from '../rtf/markup.ts';
import { readModel } from '../project/model.ts';
import { saveProject } from '../project/save.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import * as path from 'node:path';
import { readTextAsync, textBytes } from '../project/files.ts';

const STAMP = new Date(2030, 0, 1);

/** The count of copies made, which gives each copy a folder of its own in memory. */
let copies = 0;

/** A fixture project in memory, in a made-up folder of its own. */
function copy(options: FixtureOptions): FixtureFiles {
  copies += 1;
  return fixtureFiles(options, path.join(MEMORY_FOLDER, `copy-${copies}`, 'Fixture.scriv'));
}

/** A folder project of three items: a fresh copy each call, under one identity of IDs. */
function template() {
  return copy({
    scrivx: (scrivx) => void scrivx.binder.push({ ...newBinderItem('TrashFolder'), id: 'TRASH' }),
    items: [
      { id: 'A', title: 'A', text: 'first words here', styles: [STYLES.heading, STYLES.codeSpan] },
      { id: 'B', title: 'B', text: 'second words here', notes: 'a note here', synopsis: 'gist' },
      {
        id: 'C',
        title: 'C',
        text: 'third words here',
        children: [{ id: 'D', title: 'D', text: 'under' }],
      },
    ],
  });
}

/** A project read anew from its files, as they are now. */
async function open({ dir, files }: Pick<Project, 'dir' | 'files'>): Promise<ProjectVersion> {
  const project = await openInMemory(dir, files);
  return { project, documents: projectDocuments(project.dir, files) };
}

/** What a change to a project gives its save, if it gives anything. */
type Changed = Parameters<typeof saveProject>[1] | void;

/** Two copies of the template: the second as `change` left it, saved. */
async function versions(change: (now: ProjectVersion) => Changed | Promise<Changed>) {
  const was = template();
  const now = template();
  const held = await open(now);
  const changes = await change(held);
  await saveProject(held.project, { ...changes, now: STAMP });
  return { was: await open(was), now: await open(now) };
}

const item = ({ project }: ProjectVersion, id: string) =>
  flatten(project.binder).find((each) => each.id === id)!;

/** A second format beside the project's own, as a copy of it under another name. */
async function addFormat({ dir, files }: Pick<Project, 'dir' | 'files'>): Promise<void> {
  const folder = path.join(dir, 'Settings', 'Compile Formats');
  const [name] = await files.promises.readdir(folder);
  const text = await readTextAsync(files.promises, path.join(folder, name!));
  const renamed = text.replace(/<CompileFormat Name="[^"]*"/, '<CompileFormat Name="Other"');
  await files.writeAll([[path.join(folder, 'Other.scrformat'), textBytes(renamed)]]);
}

/** The project's own format with a layout renamed. */
async function renameLayout({ dir, files }: FixtureFiles): Promise<void> {
  const folder = path.join(dir, 'Settings', 'Compile Formats');
  const [name] = await files.promises.readdir(folder);
  const file = path.join(folder, name!);
  const text = await readTextAsync(files.promises, file);
  await files.writeAll([
    [file, textBytes(text.replace('<Layout Name="Heading"', '<Layout Name="Head"'))],
  ]);
}

const plain = () => copy({ items: [{ id: 'A', title: 'A', text: 'words' }] });

/** Two versions of a project with items of one letter in one folder, before and after. */
async function lettered(before: string, after: string) {
  const items = before.split('').map((id) => ({ id, title: id, text: 'words' }));
  const [was, now] = [await open(copy({ items })), await open(copy({ items }))];
  const held = flatten(now.project.binder).find(({ children }) =>
    children.some(({ title }) => title === 'A'),
  )!;
  held.children = after.split('').map((id) => held.children.find(({ title }) => title === id)!);
  return { was, now };
}

const empty: ProjectComparison = {
  items: [],
  documents: [],
  synopses: [],
  styles: [],
  compile: [],
  formats: [],
  settings: [],
};

/** Makes the edits on `was`, saves, and says what still differs from `now`. */
async function proved({ was, now }: { was: ProjectVersion; now: ProjectVersion }) {
  const changes = await applyProjectEdits(was, await projectEdits(was, now));
  await saveProject(was.project, changes);
  return await compareProjects(await open(was.project), now);
}

describe('comparing projects', () => {
  it('finds nothing in a project saved again, whatever its stamps say', async () => {
    const pair = await versions(({ project }) => {
      project.modId = 'OTHER';
      project.modified = '2030-01-01 00:00:00 -0500';
      item({ project, documents: projectDocuments(project.dir, project.files) }, 'A').textSettings =
        {
          textSelection: [5, 5],
        };
    });
    expect(await compareProjects(pair.was, pair.now)).toEqual(empty);
    expect(await projectEdits(pair.was, pair.now)).toEqual([]);
  });

  it('says items were added, moved, trashed, renamed and reordered, with their paths', async () => {
    const pair = await versions((now) => {
      const { project } = now;
      const draft = project.binder[0]!;
      addItem(project, 'Text', 'New', { parent: draft, index: 0 });
      moveItem(project, item(now, 'D'), { parent: item(now, 'A') });
      setItem(project, item(now, 'A'), { title: 'Renamed' });
      trashItem(project, item(now, 'B'));
    });
    const { items } = await compareProjects(pair.was, pair.now);
    expect(items.map(({ kind }) => kind).toSorted()).toEqual([
      'added',
      'moved',
      'moved',
      'renamed',
    ]);
    const moved = items.filter((each) => each.kind === 'moved');
    expect(moved.find(({ id }) => id === 'B')).toMatchObject({ trashed: true });
    expect(moved.find(({ id }) => id === 'D')).toMatchObject({
      trashed: false,
      from: [pair.was.project.binder[0]!.title, 'C'],
      to: [pair.was.project.binder[0]!.title, 'Renamed'],
    });
    expect(await proved(pair)).toEqual(empty);
  });

  it('says what changed of an item, by the names the project gives', async () => {
    const pair = await versions((now) => {
      const held = item(now, 'A');
      held.metadata = { ...held.metadata, custom: { X: 'value' }, includeInCompile: false };
      held.keywords = ['K'];
    });
    pair.was.project.customFields = [{ id: 'X', type: 'Text', title: 'Field' }];
    pair.now.project.customFields = [{ id: 'X', type: 'Text', title: 'Field' }];
    const word = { id: 'K', title: 'Word', color: [0, 0, 0], children: [] };
    pair.now.project.keywords = [{ id: 'P', title: 'Topic', color: [0, 0, 0], children: [word] }];
    const [change] = (await compareProjects(pair.was, pair.now)).items;
    expect(change).toMatchObject({ kind: 'changed', id: 'A' });
    const fields = change?.kind === 'changed' ? change.fields : [];
    expect(fields.find(({ field }) => field === 'keywords')).toMatchObject({ now: ['Word'] });
    expect(fields.map(({ field }) => field).toSorted()).toEqual(
      ['custom.Field', 'includeInCompile', 'keywords'].toSorted(),
    );
  });

  it("keeps custom fields apart from the item's own, and two things of one name from each other", async () => {
    const pair = await versions((now) => {
      const held = item(now, 'A');
      held.metadata = {
        ...held.metadata!,
        custom: { X: 'novel', Y: 'one', Z: 'two' },
        labelId: 'L2',
        statusId: 'GONE',
      };
    });
    const fields = [
      { id: 'X', type: 'Text' as const, title: 'type' },
      { id: 'Y', type: 'Text' as const, title: 'Twin' },
      { id: 'Z', type: 'Text' as const, title: 'Twin' },
    ];
    for (const { project } of [pair.was, pair.now]) {
      project.customFields = fields;
      project.labelSettings.labels.push({ id: 'L1', name: 'Red' }, { id: 'L2', name: 'Red' });
    }
    const [change] = (await compareProjects(pair.was, pair.now)).items;
    const found = change?.kind === 'changed' ? change.fields : [];
    const [type, one, two] = fields.map((field) => ({ was: field, now: field }));
    expect(found).toEqual([
      { field: 'label', was: undefined, now: 'Red (L2)' },
      { field: 'status', was: undefined, now: 'GONE' },
      { field: 'custom.type', was: undefined, now: 'novel', customField: type },
      { field: 'custom.Twin (Y)', was: undefined, now: 'one', customField: one },
      { field: 'custom.Twin (Z)', was: undefined, now: 'two', customField: two },
    ]);
  });

  it('says the choice of a list field by its name, and one that is gone by its ID', async () => {
    const pair = await versions((now) => {
      const held = item(now, 'A');
      held.metadata = { ...held.metadata!, custom: { X: '1', Y: '9' } };
    });
    const listOptions = { none: 'None', options: [{ id: '1', name: 'Calm' }] };
    const fields = ['X', 'Y'].map((id) => ({ id, type: 'List' as const, title: id, listOptions }));
    for (const { project } of [pair.was, pair.now]) {
      project.customFields = fields;
    }
    const [change] = (await compareProjects(pair.was, pair.now)).items;
    const [x, y] = fields.map((field) => ({ was: field, now: field }));
    expect(change?.kind === 'changed' && change.fields).toEqual([
      { field: 'custom.X', was: undefined, now: 'Calm', customField: x },
      { field: 'custom.Y', was: undefined, now: '9', customField: y },
    ]);
  });

  it('gives a custom field as each version defines it, and none for one that the version lacks', async () => {
    const pair = await versions((now) => {
      const held = item(now, 'A');
      held.metadata = { ...held.metadata!, custom: { X: 'a' } };
    });
    const field = { id: 'X', type: 'Text' as const, title: 'Mood' };
    pair.now.project.customFields = [field];
    const [change] = (await compareProjects(pair.was, pair.now)).items;
    expect(change?.kind === 'changed' && change.fields).toEqual([
      {
        field: 'custom.Mood',
        was: undefined,
        now: 'a',
        customField: { was: undefined, now: field },
      },
    ]);
  });

  it('says a changed writing target, of the project and of an item, and the edits set it', async () => {
    const pair = await versions((now) => {
      now.project.targets.draft.count = 50_000;
      now.project.targets.session.count = 700;
      item(now, 'A').textSettings = {
        textSelection: [0, 0],
        target: { type: 'Words', notify: false, count: 1200 },
      };
    });
    const { items, settings } = await compareProjects(pair.was, pair.now);
    expect(settings.map((each) => [each.path.join('.'), each.now])).toEqual([
      ['targets.draft.count', 50_000],
      ['targets.session.count', 700],
    ]);
    expect(items).toMatchObject([
      { id: 'A', kind: 'changed', fields: [{ field: 'target', now: { count: 1200 } }] },
    ]);
    expect(await proved(pair)).toEqual(empty);
  });

  it('takes the target from an item that has none after the change, and gives one to an item with no text settings', async () => {
    const target = { type: 'Words', notify: false, count: 1200 };
    const held = await open(template());
    const bare = { ...item(held, 'A'), children: [] };
    const { textSettings: _settings, ...none } = bare;
    const aimed = { ...bare, textSettings: { textSelection: [3, 1], target } };
    delete item(held, 'A').textSettings;
    await applyProjectEdits(held, [{ kind: 'set-item', item: aimed, was: none }]);
    expect(item(held, 'A').textSettings).toEqual({ textSelection: [0, 0], target });
    await applyProjectEdits(held, [{ kind: 'set-item', item: none, was: aimed }]);
    expect(item(held, 'A').textSettings).toEqual({ textSelection: [0, 0] });
  });

  it('says nothing of what Scrivener records of the writing sessions', async () => {
    const pair = await versions(({ project: { targets } }) => {
      targets.previousSession.words += 10;
      targets.session.nextResetDate = '2030-01-01 00:00:00 -0500';
    });
    expect(await compareProjects(pair.was, pair.now)).toEqual(empty);
    for (const { project } of [pair.was, pair.now]) {
      project.targets.session.determinedFromDeadline = true;
    }
    pair.now.project.targets.session.count += 5;
    expect(await compareProjects(pair.was, pair.now)).toEqual(empty);
  });

  it("says a change to the section type a group gives its subdocuments, by the type's name", async () => {
    const pair = await versions((now) => {
      setItem(now.project, item(now, 'A'), { subdocumentSection: 'Heading' });
    });
    const [change] = (await compareProjects(pair.was, pair.now)).items;
    const fields = change?.kind === 'changed' ? change.fields : [];
    expect(fields).toEqual([{ field: 'subdocumentSectionType', was: undefined, now: 'Heading' }]);
    expect(await proved(pair)).toEqual(empty);
  });

  it('says a reorder only of what changed its place among the same items', async () => {
    const pair = await versions(({ project }) => {
      const { children } = project.binder[0]!;
      children.push(children.shift()!);
    });
    const { items } = await compareProjects(pair.was, pair.now);
    expect(items).toMatchObject([{ kind: 'reordered', id: 'A', was: 0, now: 2 }]);
    expect(await proved(pair)).toEqual(empty);
  });

  it.each([
    ['the first two change places', ['B', 'A', 'C']],
    ['the last two change places', ['A', 'C', 'B']],
    ['the first goes last', ['B', 'C', 'A']],
    ['the last goes first', ['C', 'A', 'B']],
    ['all in the other order', ['C', 'B', 'A']],
  ])('moves the very items that it says changed their place: %s', async (_name, order) => {
    const pair = await versions(({ project }) => {
      const { children } = project.binder[0]!;
      const all = new Map(children.map((child) => [child.id, child]));
      children.splice(0, children.length, ...order.map((id) => all.get(id)!));
    });
    const { items } = await compareProjects(pair.was, pair.now);
    const edits = await projectEdits(pair.was, pair.now);
    const moved = edits.flatMap((edit) => (edit.kind === 'move-item' ? [edit.item] : []));
    expect(moved.toSorted()).toEqual(items.map(({ id }) => id).toSorted());
    expect(await proved(pair)).toEqual(empty);
  });

  it('says what was removed from the binder, and takes it out', async () => {
    const pair = await versions(({ project }) => void project.binder[0]!.children.shift());
    const { items, documents } = await compareProjects(pair.was, pair.now);
    expect(items).toMatchObject([{ kind: 'removed', id: 'A' }]);
    expect(documents.map((change) => [change.item, change.title])).toEqual([['A', 'A']]);
    expect(documents[0]!.lines.every(({ kind }) => kind === 'removed')).toBe(true);
    expect(await proved(pair)).toEqual(empty);
  });

  it('compares text, notes and synopses by item, with a title and path', async () => {
    const pair = await versions(async ({ documents }) => {
      const content = await documents.promises.text('A');
      const [node] = content.paragraphs[0]!.content;
      if (node?.kind === 'text') {
        node.text = 'first words changed';
      }
      return {
        documents: new Map([
          ['A', { content }],
          ['B', { synopsis: 'new gist' }],
        ]),
      };
    });
    const { documents, synopses } = await compareProjects(pair.was, pair.now);
    expect(documents).toMatchObject([{ item: 'A', title: 'A', part: 'content' }]);
    expect(synopses).toMatchObject([{ item: 'B', was: 'gist', now: 'new gist' }]);
    expect(await proved(pair)).toEqual(empty);
  });

  it('compares the text, notes and synopses of only the items asked for, and the rest whole', async () => {
    const pair = await versions(async (now) => {
      const content = await now.documents.promises.text('A');
      const [node] = content.paragraphs[0]!.content;
      if (node?.kind === 'text') {
        node.text = 'first words changed';
      }
      setItem(now.project, item(now, 'C'), { title: 'Renamed' });
      return {
        documents: new Map([
          ['A', { content }],
          ['B', { synopsis: 'new gist' }],
        ]),
      };
    });
    const whole = await compareProjects(pair.was, pair.now);
    const read = vi.spyOn(pair.now.documents.promises, 'text');
    const ofB = await compareProjects(pair.was, pair.now, new Set(['B']));
    // The Trash has no title of its own, so its text is read for the one the binder shows.
    expect(new Set(read.mock.calls.map(([id]) => id))).toEqual(new Set(['TRASH', 'B']));
    expect(ofB).toEqual({ ...whole, documents: [] });
    expect(ofB.items).toMatchObject([{ id: 'C', kind: 'renamed' }]);
    const ofA = await compareProjects(pair.was, pair.now, new Set(['A']));
    expect(ofA).toEqual({ ...whole, synopses: [] });
    expect(await compareProjects(pair.was, pair.now, new Set())).toEqual({
      ...whole,
      documents: [],
      synopses: [],
    });
  });

  it('says which files a comparison reads, and for which item', () => {
    const own = ['p.scrivx', 'Files/styles.xml', 'Settings/compile.xml'];
    expect([...own, 'Settings/Compile Formats/Mine.scrformat'].map(comparedFile)).toEqual([
      {},
      {},
      {},
      {},
    ]);
    const held = ['content.rtf', 'content.styles', 'content.comments', 'notes.rtf'];
    expect(
      [...held, 'notes.styles', 'notes.comments', 'synopsis.txt'].map((name) =>
        comparedFile(`Files/Data/5A0C/${name}`),
      ),
    ).toEqual(Array.from({ length: 7 }, () => ({ item: '5A0C' })));
    const unread = [
      'Files/Data/5A0C/content.pdf',
      'Files/Data/5A0C/card.png',
      'Files/Data/5A0C/deep/content.rtf',
      'Files/Data/content.rtf',
      'Files/search.indexes',
      'Files/binder.backup',
      'Files/ProjectNotes/notes.rtf',
      'QuickLook/Preview.html',
      'Snapshots/5A0C.snapshots/2030.rtf',
      'Settings/ui.plist',
      'Settings/Compile Formats/Mine.txt',
      'Settings/Other/Mine.scrformat',
      'notes.txt',
    ];
    expect(unread.map(comparedFile)).toEqual(unread.map(() => undefined));
  });

  it('compares styles, a renamed one only as itself, and settings and compile choices', async () => {
    const pair = await versions(({ project }) => {
      project.styles[0]!.name = 'Renamed';
      project.styles.push({ ...project.styles[1]!, id: 'NEW', name: 'New' });
      project.styles.splice(1, 1);
      project.labelSettings.title = 'Tags';
      project.compileSettings!.currentFileType = 'other';
    });
    const compared = await compareProjects(pair.was, pair.now);
    expect(compared.documents).toEqual([]);
    expect(compared.styles.map(({ kind }) => kind).toSorted()).toEqual([
      'added',
      'changed',
      'removed',
    ]);
    expect(compared.settings).toMatchObject([{ path: ['labelSettings', 'title'], now: 'Tags' }]);
    expect(compared.compile).toHaveLength(1);
    expect(await proved(pair)).toEqual(empty);
  });

  it('reads no compile format when the caller gives them, and finds the same', async () => {
    const was = template();
    const now = template();
    await addFormat(now);
    await renameLayout(now);
    const pair = { was: await open(was), now: await open(now) };
    const formats = await readComparedFormats(pair.was.project, pair.now.project);
    const reads = [was, now].map(({ files }) => vi.spyOn(files.promises, 'readFile'));
    const given = await compareProjects(pair.was, pair.now, undefined, formats);
    const formatReads = reads.flatMap((read) =>
      read.mock.calls.map(([file]) => file).filter((file) => file.endsWith(FORMAT_EXTENSION)),
    );
    expect(formatReads).toEqual([]);
    expect(given.formats.map(({ kind }) => kind).toSorted()).toEqual(['added', 'changed']);
    expect(given).toEqual(await compareProjects(pair.was, pair.now));
  });

  it("compares the project's own formats, added, changed and removed", async () => {
    const pair = await versions(() => {});
    await addFormat(pair.now.project);
    const compared = await compareProjects(pair.was, pair.now);
    expect(compared.formats).toMatchObject([{ kind: 'added' }]);
    expect(await proved(pair)).toEqual(empty);
    expect((await compareProjects(pair.now, await open(template()))).formats).toMatchObject([
      { kind: 'removed' },
    ]);
  });
});

const removing = (kind: 'remove-item') => [{ kind, item: 'NONE' }];

describe('edits between projects', () => {
  it('takes a format that went, and changes one that changed', async () => {
    const was = template();
    await addFormat(was);
    const now = template();
    await renameLayout(now);
    const { formats } = await compareProjects(await open(was), await open(now));
    expect(formats.map(({ kind }) => kind).toSorted()).toEqual(['changed', 'removed']);
    expect(await proved({ was: await open(was), now: await open(now) })).toEqual(empty);
  });

  it('says a keyword it has no title for by its ID, and needs no trash', async () => {
    expect((await compareProjects(await open(plain()), await open(plain()))).items).toEqual([]);
    const { was, now } = await versions((version) => void item(version, 'A').keywords.push('NOPE'));
    const [change] = (await compareProjects(was, now)).items;
    expect(JSON.stringify(change)).toContain('NOPE');
  });

  it('says a custom field it has no title for by its ID', async () => {
    const { was, now } = await versions((version) => {
      item(version, 'A').metadata!.custom.NOPE = 'value';
    });
    expect(JSON.stringify((await compareProjects(was, now)).items)).toContain('NOPE');
  });

  it('says that the item that went up moved, where two trade places', async () => {
    const pair = await versions(({ project }) => {
      const { children } = project.binder[0]!;
      children.unshift(...children.splice(1, 1));
    });
    const { items } = await compareProjects(pair.was, pair.now);
    expect(items).toMatchObject([{ kind: 'reordered', was: 1, now: 0 }]);
  });

  it.each([
    ['a swap', 'ABCD', 'ACBD', [['C', 2, 1]]],
    ['the first put last', 'ABCD', 'BCDA', [['A', 0, 3]]],
    ['the last put first', 'ABCD', 'DABC', [['D', 3, 0]]],
    [
      'all the other way round',
      'ABCD',
      'DCBA',
      [
        ['D', 3, 0],
        ['C', 2, 1],
        ['A', 0, 3],
      ],
    ],
    [
      'the ends of three',
      'ABC',
      'CBA',
      [
        ['C', 2, 0],
        ['A', 0, 2],
      ],
    ],
    [
      'two pairs',
      'ABCD',
      'CDAB',
      [
        ['C', 2, 0],
        ['D', 3, 1],
      ],
    ],
    [
      'three swaps',
      'ABCDEF',
      'BADCFE',
      [
        ['B', 1, 0],
        ['D', 3, 2],
        ['F', 5, 4],
      ],
    ],
  ])(
    'moves the items that the comparison says moved, in %s',
    async (_name, before, after, rows) => {
      const { was, now } = await lettered(before, after);
      const { items } = await compareProjects(was, now);
      expect(
        items.map((each) => each.kind === 'reordered' && [each.title, each.was, each.now]),
      ).toEqual(rows);
      const moves = (await projectEdits(was, now)).map((edit) => 'item' in edit && edit.item);
      expect(moves).toHaveLength(rows.length);
      expect(new Set(moves)).toEqual(new Set(items.map(({ id }) => id)));
      expect(await proved({ was, now })).toEqual(empty);
    },
  );

  it('says no item moved to the place it had, beside one that goes', async () => {
    const { was, now } = await lettered('RAB', 'BA');
    const { items } = await compareProjects(was, now);
    expect(items).toMatchObject([
      { kind: 'reordered', title: 'B', was: 2, now: 0 },
      { kind: 'removed', title: 'R' },
    ]);
    expect(await proved({ was, now })).toEqual(empty);
  });

  it('moves only the item that goes, not each one after it', async () => {
    const { was, now } = await versions((held) => trashItem(held.project, item(held, 'A')));
    expect(await projectEdits(was, now)).toMatchObject([
      { kind: 'move-item', item: 'A', parent: 'TRASH', index: 0 },
    ]);
  });

  it('adds one item in place of another that goes, and one that goes under its neighbour', async () => {
    const { was, now } = await versions((held) => {
      const { project } = held;
      moveItem(project, item(held, 'A'), { parent: item(held, 'B') });
      moveItem(project, item(held, 'D'), { parent: item(held, 'A') });
      trashItem(project, item(held, 'C'));
      addItem(project, 'Text', 'New', { parent: project.binder[0]!, index: 0 });
    });
    const edits = await projectEdits(was, now);
    expect(edits.map(({ kind }) => kind).toSorted()).toEqual([
      'add-item',
      'move-item',
      'move-item',
      'move-item',
    ]);
    await saveProject(was.project, await applyProjectEdits(was, edits));
    expect(await projectEdits(await open(was.project), now)).toEqual([]);
  });

  it('gives the documents changed, and leaves those of the version as they were', async () => {
    const { was, now } = await versions(reworded('A', 'first', 'other'));
    const text = await was.documents.promises.text('A');
    const before = structuredClone(text);
    const { promises } = was.documents;
    const sharing: ProjectVersion = {
      ...was,
      documents: { promises: { ...promises, text: async () => text } },
    };
    const edits = await projectEdits(was, now);
    const { documents } = await applyProjectEdits(sharing, edits);
    const { paragraphs } = documents!.get('A')!.content!;
    expect(paragraphs.map(({ content }) => markupText(content)).join('')).toContain('other');
    expect(text).toEqual(before);
  });

  it('adds an item at the top of the binder', async () => {
    const pair = await versions(
      ({ project }) => void project.binder.push(newBinderItem('Text', 'Top')),
    );
    expect(await proved(pair)).toEqual(empty);
  });

  it('takes the metadata an item no longer has', async () => {
    const version = await open(template());
    const { metadata: _metadata, ...bare } = item(version, 'A');
    await applyProjectEdits(version, [{ kind: 'set-item', item: bare, was: item(version, 'A') }]);
    expect(item(version, 'A').metadata).toBeUndefined();
  });

  it('carries every setting a project holds', async () => {
    const was = await open(template());
    const now = await open(template());
    const held = {
      keywords: [],
      projectBookmarks: [],
      templateFolderId: 'A',
      bookmarksFolderId: 'B',
      autoComplete: [],
      externalSyncMap: [],
    };
    Object.assign(now.project, held);
    expect(await projectEdits(was, now)).toMatchObject([{ kind: 'settings', settings: held }]);
    await applyProjectEdits(now, await projectEdits(now, was));
    expect(Object.keys(held).filter((key) => key in now.project)).toEqual([]);
  });

  it('reads the sample of a style as a reader sees it', async () => {
    const { project, documents } = await open(template());
    const format = await documents.promises.text('A');
    const { sample } = styleFace(project, { ...project.styles[0]!, format });
    expect(sample).toHaveLength(format.paragraphs.length);
  });

  it('stops on an item that is not there, as when what it follows was left out', async () => {
    const { project, documents } = await open(template());
    const version = { project, documents };
    await expect(applyProjectEdits(version, removing('remove-item'))).rejects.toThrow(
      'no item NONE',
    );
    const added = { kind: 'add-item', item: item(version, 'A'), parent: 'NONE', index: 0 } as const;
    await expect(applyProjectEdits(version, [added])).rejects.toThrow('no item NONE');
    const none = { ...item(version, 'A'), id: 'NONE' };
    const set = { kind: 'set-item', item: none, was: none } as const;
    await expect(applyProjectEdits(version, [set])).rejects.toThrow('no item NONE');
  });
});

const words = async ({ documents }: ProjectVersion) =>
  markupText((await documents.promises.text('A')).paragraphs[0]!.content);

/** Base, and two sides as `ours` and `theirs` leave copies of it, saved. */
async function sides(
  ours: Parameters<typeof versions>[0],
  theirs: Parameters<typeof versions>[0],
  choose?: Choose,
) {
  const base = await open(template());
  const mine = (await versions(ours)).now;
  const other = (await versions(theirs)).now;
  const result = await mergeProjects(base, mine, other, { choose });
  await saveProject(result.project, result.changes);
  return { ...result, merged: await open(mine.project), other };
}

const reworded =
  (id: string, from: string, to: string) =>
  async ({ documents }: ProjectVersion) => {
    const content = await documents.promises.text(id);
    const [node] = content.paragraphs[0]!.content;
    if (node?.kind === 'text') {
      node.text = node.text.replace(from, to);
    }
    return { documents: new Map<string, ItemDocumentsChange>([[id, { content }]]) };
  };

async function oursWords(now: ProjectVersion) {
  const changes = await reworded('A', 'first', 'ours')(now);
  changes.documents.set('B', { synopsis: 'ours' });
  return changes;
}

async function theirsWords(now: ProjectVersion) {
  const changes = await reworded('A', 'first', 'theirs')(now);
  changes.documents.set('B', { synopsis: 'theirs' });
  return changes;
}

/** The project's collections by type, and each one's colour. */
const colours = ({ project }: Pick<ProjectVersion, 'project'>) =>
  Object.fromEntries(project.collections.map(({ type, color }) => [type, color]));

/** Gives a project's collection of a type another colour, as Scrivener elsewhere would write it. */
const recolour = (type: string, color: number[]) => (version: ProjectVersion) => {
  version.project.collections.find((each) => each.type === type)!.color = color;
};

/** A copy of the template as `change` left it, saved, as the project stands when edits land on it. */
async function changedSince(change: (version: ProjectVersion) => void) {
  const version = await open(template());
  change(version);
  await saveProject(version.project, { now: STAMP });
  return await open(version.project);
}

/** Item A's metadata after a change from `was` to `now` lands where A holds `held`. */
async function metadataAfter(
  held: ItemMetadata | undefined,
  was: ItemMetadata | undefined,
  now: ItemMetadata | undefined,
) {
  const target = await open(template());
  const bare = (metadata: ItemMetadata | undefined) => {
    const { metadata: _metadata, ...rest } = structuredClone(item(target, 'A'));
    return metadata ? { ...rest, metadata } : rest;
  };
  const [from, to] = [bare(was), bare(now)];
  if (held) {
    item(target, 'A').metadata = held;
  } else {
    delete item(target, 'A').metadata;
  }
  await applyProjectEdits(target, [{ kind: 'set-item', item: to, was: from }]);
  return item(target, 'A').metadata;
}

describe('edits made on a project changed since', () => {
  it("changes only an item's fields the edits change, so its Include in Compile stays", async () => {
    const { was, now } = await versions((version) => {
      setItem(version.project, item(version, 'A'), { title: 'Renamed' });
    });
    const target = await changedSince((version) => {
      setItem(version.project, item(version, 'A'), { include: false });
    });
    await saveProject(
      target.project,
      await applyProjectEdits(target, await projectEdits(was, now)),
    );
    const { title, metadata = emptyMetadata() } = item(await open(target.project), 'A');
    expect([title, metadata.includeInCompile]).toEqual(['Renamed', false]);
  });

  it('gives an item with no metadata no metadata for a change to its title', async () => {
    const { was, now } = await versions((version) => {
      setItem(version.project, item(version, 'A'), { title: 'Renamed' });
    });
    const target = await changedSince((version) => {
      delete item(version, 'A').metadata;
    });
    await saveProject(
      target.project,
      await applyProjectEdits(target, await projectEdits(was, now)),
    );
    const after = item(await open(target.project), 'A');
    expect([after.title, after.metadata]).toEqual(['Renamed', undefined]);
  });

  it('sets on an item the metadata a change gave an item that had none, and keeps the rest', async () => {
    const bare = (version: ProjectVersion) => {
      delete item(version, 'A').metadata;
    };
    const was = await changedSince(bare);
    const target = await open(template());
    const kept = item(target, 'A').metadata;
    const label = target.project.labelSettings.labels.find(({ id }) => id !== kept?.labelId)!;
    const now = await changedSince((version) => {
      bare(version);
      setItem(version.project, item(version, 'A'), { label: label.name });
    });
    await saveProject(
      target.project,
      await applyProjectEdits(target, await projectEdits(was, now)),
    );
    const after = item(await open(target.project), 'A');
    expect(after.metadata).toEqual({ ...kept, labelId: label.id });
  });

  it("changes only the settings and collections the edits change, and no collection's colour", async () => {
    const { was, now } = await versions((version) => {
      version.project.labelSettings.title = 'Colour';
      recolour('Binder', [0.091141, 0.091141, 0.091141])(version);
    });
    const target = await changedSince(recolour('RecentSearch', [0.2, 0.3, 0.4]));
    const before = colours(target);
    await saveProject(
      target.project,
      await applyProjectEdits(target, await projectEdits(was, now)),
    );
    const after = await open(target.project);
    expect([after.project.labelSettings.title, colours(after)]).toEqual(['Colour', before]);
  });

  it('finds no change in the colour Scrivener gives the Binder and search results tabs', async () => {
    const { was, now } = await versions((version) => {
      recolour('Binder', [0.091141, 0.091141, 0.091141])(version);
      recolour('RecentSearch', [0.190666, 0.172706, 0.216531])(version);
    });
    expect(await projectEdits(was, now)).toEqual([]);
    expect((await compareProjects(was, now)).settings).toEqual([]);
  });

  it('adds, changes and removes a collection on its own', async () => {
    const list = { type: 'Arbitrary', title: 'List', color: [0.9, 0.8, 0.7], binderIds: ['A'] };
    const { was, now } = await versions((version) => {
      version.project.collections.push({ ...list, id: 'NEW' });
      version.project.collections.find(({ type }) => type === 'RecentSearch')!.title = 'Found';
    });
    const target = await changedSince((version) =>
      version.project.collections.push({ ...list, id: 'MINE' }),
    );
    await applyProjectEdits(target, await projectEdits(was, now));
    const titles = target.project.collections.map(({ id, title }) => [id, title]);
    expect(titles.slice(1)).toEqual([
      [expect.any(String), 'Found'],
      ['MINE', 'List'],
      ['NEW', 'List'],
    ]);
    await applyProjectEdits(target, await projectEdits(now, was));
    expect(target.project.collections.map(({ id }) => id).slice(2)).toEqual(['MINE']);
    const mine = target.project.collections[2]!;
    const recoloured = { ...mine, color: [0.1, 0.2, 0.3] };
    const settings = { collections: [recoloured] };
    await applyProjectEdits(target, [{ kind: 'settings', settings, was: { collections: [mine] } }]);
    expect(target.project.collections[2]).toEqual(recoloured);
  });

  it('gives an item with no metadata the custom field a change gave one that had none', async () => {
    expect(
      await metadataAfter(undefined, undefined, {
        includeInCompile: false,
        custom: { X: 'value' },
      }),
    ).toEqual({ includeInCompile: false, custom: { X: 'value' } });
  });

  it('leaves an item with no metadata without any when a change empties its metadata', async () => {
    const was = { includeInCompile: false, custom: { X: 'value' } };
    expect(await metadataAfter(undefined, was, emptyMetadata())).toBeUndefined();
  });

  it('takes the metadata off an item when a change empties it', async () => {
    const field = { includeInCompile: false, custom: { X: 'value' } };
    expect(await metadataAfter(field, field, emptyMetadata())).toBeUndefined();
  });

  it('keeps the empty metadata of an item that a change leaves as it was', async () => {
    expect(await metadataAfter(emptyMetadata(), undefined, undefined)).toEqual(emptyMetadata());
  });
});

describe('merging projects', () => {
  it('saves a format the other side changed to the file it came from', async () => {
    const theirs = template();
    await renameLayout(theirs);
    const mine = await open(template());
    const result = await mergeProjects(await open(template()), mine, await open(theirs));
    await saveProject(result.project, result.changes);
    expect((await compareProjects(await open(mine.project), await open(theirs))).formats).toEqual(
      [],
    );
  });

  it('keeps the colour ours gives the Binder tab, which Scrivener writes from its own settings', async () => {
    const mine = await changedSince(recolour('Binder', [0.2, 0.2, 0.2]));
    const theirs = await changedSince((version) => {
      const binder = version.project.collections.find(({ type }) => type === 'Binder')!;
      Object.assign(binder, { color: [0.091141, 0.091141, 0.091141], title: 'All' });
    });
    const { project, conflicts } = await mergeProjects(await open(template()), mine, theirs);
    const binder = project.collections.find(({ type }) => type === 'Binder')!;
    expect([binder.title, binder.color, conflicts]).toEqual(['All', [0.2, 0.2, 0.2], []]);
  });

  it('takes the colour of a search results tab only theirs has', async () => {
    const withoutSearch = async () =>
      await changedSince(({ project }) => {
        project.collections = project.collections.filter(({ type }) => type !== 'RecentSearch');
      });
    const theirs = await changedSince(recolour('RecentSearch', [0.3, 0.3, 0.3]));
    const { project } = await mergeProjects(await withoutSearch(), await withoutSearch(), theirs);
    expect(colours({ project }).RecentSearch).toEqual([0.3, 0.3, 0.3]);
  });

  it('keeps both sides: binder, documents and stamps, with no conflict', async () => {
    const { conflicts, merged } = await sides(
      (now) => {
        addItem(now.project, 'Text', 'Ours', { parent: now.project.binder[0]! });
        return reworded('A', 'first', 'FIRST')(now);
      },
      (now) => {
        addItem(now.project, 'Text', 'Theirs', { parent: now.project.binder[0]! });
        return reworded('A', 'here', 'HERE')(now);
      },
    );
    expect(conflicts).toEqual([]);
    const titles = merged.project.binder[0]!.children.map(({ title }) => title);
    expect(titles.slice(-2)).toEqual(['Ours', 'Theirs']);
    expect(await words(merged)).toBe('FIRST words HERE');
    const model = await readModel(merged.project);
    await expect(compileModel(model, { onLeftAsWritten: () => {} })).resolves.toContain('HERE');
  });

  it('gives typed conflicts for words and a synopsis, and keeps ours until chosen', async () => {
    const { conflicts, merged } = await sides(oursWords, theirsWords);
    expect(conflicts).toMatchObject([
      { kind: 'document', item: 'A', part: 'content', conflict: { reason: 'words' } },
      { kind: 'value', path: ['synopsis', 'B'] },
    ]);
    expect(await words(merged)).toBe('ours words here');
    expect(await words((await sides(oursWords, theirsWords, () => 'theirs')).merged)).toBe(
      'theirs words here',
    );
  });

  it('rejects a commit: the parent over the project, with the commit as the base', async () => {
    const parent = await open(template());
    const commit = (await versions(reworded('A', 'first', 'rejected'))).now;
    const later = (
      await versions(async (now) => {
        const content = await now.documents.promises.text('A');
        const [node] = content.paragraphs[0]!.content;
        if (node?.kind === 'text') {
          node.text = 'rejected words kept';
        }
        return { documents: new Map([['A', { content }]]) };
      })
    ).now;
    const { project, changes, conflicts } = await mergeProjects(commit, later, parent);
    await saveProject(project, changes);
    expect(conflicts).toEqual([]);
    expect(await words(await open(later.project))).toBe('first words kept');
  });

  it('takes settings, styles, compile choices and formats from the side that changed them', async () => {
    const { conflicts, merged } = await sides(
      ({ project }) => {
        project.styles[0]!.name = 'Ours';
      },
      async ({ project }) => {
        project.styles[1]!.name = 'Theirs';
        project.compileSettings!.currentFileType = 'other';
        await addFormat(project);
      },
    );
    expect(conflicts).toEqual([]);
    const names = merged.project.styles.map(({ name }) => name);
    expect(names).toContain('Ours');
    expect(names).toContain('Theirs');
    expect(merged.project.compileSettings?.currentFileType).toBe('other');
    const folder = path.join(merged.project.dir, 'Settings', 'Compile Formats');
    expect(await merged.project.files.promises.readdir(folder)).toContain('Other.scrformat');
  });

  it('takes a synopsis only the other side changed', async () => {
    const { conflicts, merged } = await sides(
      () => {},
      () => ({ documents: new Map([['B', { synopsis: 'theirs' }]]) }),
    );
    expect(conflicts).toEqual([]);
    expect(await merged.documents.promises.synopsis('B')).toBe('theirs');
  });

  it('leaves a document whose file differs only in how it is written', async () => {
    const { conflicts, changes } = await sides(
      reworded('A', 'first', 'ours'),
      async ({ project }) => {
        const rtf = path.join(project.dir, 'Files', 'Data', 'A', 'content.rtf');
        await project.files.writeAll([
          [rtf, textBytes(`${await readTextAsync(project.files.promises, rtf)}\n`)],
        ]);
      },
    );
    expect(conflicts).toEqual([]);
    expect(changes.documents?.has('A')).toBe(false);
  });

  it('needs no compile settings', async () => {
    const [base, mine, other] = [
      await open(template()),
      await open(template()),
      await open(template()),
    ];
    for (const { project } of [base, mine, other]) {
      delete project.compileSettings;
    }
    const { project } = await mergeProjects(base, mine, other);
    expect(project.compileSettings).toBeUndefined();
  });
});

describe('the edits between versions that share a document', () => {
  it('look at no paragraph of a document that both versions share', async () => {
    const was = await open(template());
    const now = await open(template());
    let looks = 0;
    const shared: DocumentText = {
      ...(await was.documents.promises.text('B')),
      get paragraphs() {
        looks += 1;
        return [];
      },
    };
    const sharing = ({ project, documents: { promises } }: ProjectVersion): ProjectVersion => ({
      project,
      documents: {
        promises: {
          ...promises,
          text: async (id, part) => (id === 'B' ? shared : await promises.text(id, part)),
        },
      },
    });
    expect(await projectEdits(sharing(was), sharing(now))).toEqual([]);
    expect(looks).toBe(0);
  });
});
