/**
 * The changes to a project's files that belong together: each lands as one step, so that no look at
 * the project, such as an edit, a save or a checkpoint, finds a part of them. Where one fails, the
 * project stays as it was.
 */
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { MACHINE } from '../../test/written-on.ts';
import { copyItems } from './copy-items.ts';
import type { FileStep } from './file-step.ts';
import { textBytes, readTextAsync } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { pasteItems } from './paste-items.ts';
import { writeBinderBackup } from './project-files.ts';
import { draftFolder, flatten } from './project.ts';
import type { Project } from './project.ts';
import { keepSteps, makeSteps, stampsNow } from './save-steps.ts';
import { changeUiState, readUiState } from './window-state.ts';

/** Two files read in, and one held by its path alone. */
const held = () =>
  memoryFiles(
    [
      ['/p/a.txt', textBytes('one')],
      ['/p/in/b.txt', textBytes('two')],
    ],
    ['/p/movie.mov'],
  );

const paths = (files: MemoryFiles) => [...files.stamps().keys()].toSorted();

/**
 * What `look` sees at each moment that other work could run, from the call's start to its end, with
 * each answer once.
 */
async function seenDuring(call: Promise<unknown>, look: () => unknown): Promise<unknown[]> {
  const seen = new Map([[JSON.stringify(look()), look()]]);
  const state = { isDone: false };
  const ended = call.finally(() => (state.isDone = true));
  while (!state.isDone) {
    await Promise.resolve();
    seen.set(JSON.stringify(look()), look());
  }
  await ended;
  return [...seen.values()];
}

describe('files in memory changed together', () => {
  it('hold each change as the call comes, with the folders that the files need', async () => {
    const files = held();
    const made = files.writeAll([
      ['/p/a.txt', textBytes('changed')],
      ['/p/new/c.txt', textBytes('three')],
      ['/p/in/b.txt', undefined],
      ['/p/none.txt', undefined],
    ]);
    expect(paths(files)).toEqual(['/p/a.txt', '/p/movie.mov', '/p/new/c.txt']);
    await made;
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('changed');
    const { written, removed } = files.takeChanges();
    expect([...written.keys()]).toEqual(['/p/a.txt', '/p/new/c.txt']);
    expect([...removed]).toEqual(['/p/in/b.txt']);
  });

  it('take the place of a file held by its path alone, with no read', async () => {
    const files = held();
    await files.writeAll([['/p/movie.mov', textBytes('new')]]);
    expect(await files.promises.readFile('/p/movie.mov', 'utf8')).toBe('new');
    const other = held();
    await other.writeAll([['/p/movie.mov', undefined]]);
    expect([...other.takeChanges().removed]).toEqual(['/p/movie.mov']);
  });

  it('are all as they were where one change fails, with their stamps and what changed before', async () => {
    const files = held();
    await files.writeAll([['/p/in/b.txt', textBytes('before')]]);
    const stamps = new Map(files.stamps());
    const failing = files.writeAll([
      ['/p/a.txt', textBytes('changed')],
      ['/p/a.txt', textBytes('changed twice')],
      ['/p/in/b.txt', undefined],
      ['/p/movie.mov', textBytes('new')],
      ['/p/new.txt', textBytes('new')],
      ['/p/a.txt/c.txt', textBytes('a file is in the place of its folder')],
    ]);
    await expect(failing).rejects.toMatchObject({ code: 'EEXIST' });
    expect(new Map(files.stamps())).toEqual(stamps);
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('one');
    await expect(files.promises.readFile('/p/movie.mov')).rejects.toThrow(
      'scriv-tools did not read in the bytes of /p/movie.mov.',
    );
    const { written, removed } = files.takeChanges();
    expect([...written]).toEqual([['/p/in/b.txt', textBytes('before')]]);
    expect(removed.size).toBe(0);
  });

  it('name the path that stopped them as the caller gave it', async () => {
    const failing = held().writeAll([['/p/in', textBytes('a folder is there')]]);
    await expect(failing).rejects.toThrow(/'\/p\/in'/u);
  });

  it('go back to a checkpoint, one that a failed call came after too', async () => {
    const files = held();
    const goBack = files.checkpoint();
    await files.writeAll([['/p/a.txt', textBytes('changed')]]);
    await expect(files.writeAll([['/p/in', textBytes('')]])).rejects.toThrow('EISDIR');
    goBack();
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('one');
    expect(files.takeChanges().written.size).toBe(0);
  });
});

/** The steps of a save: a write, a removal, then a write. */
const STEPS: FileStep[] = [
  { kind: 'write', file: '/p/a.txt', bytes: textBytes('saved') },
  { kind: 'remove', file: '/p/in/b.txt' },
  { kind: 'write', file: '/p/p.scrivx', bytes: textBytes('binder') },
];

describe('a save of a project in memory', () => {
  it('lands whole, so that nothing finds a part of it', async () => {
    const files = held();
    const seen = await seenDuring(makeSteps(files, undefined, STEPS), () => paths(files));
    expect(seen).toEqual([['/p/a.txt', '/p/movie.mov', '/p/p.scrivx']]);
  });

  it('leaves the files as they were where one step fails', async () => {
    const files = held();
    const failing: FileStep = { kind: 'write', file: '/p/in', bytes: textBytes('') };
    const steps = [STEPS[0]!, failing];
    await expect(makeSteps(files, undefined, steps)).rejects.toThrow('EISDIR');
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('one');
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('that stopped puts back all that it took from the record as one step', async () => {
    const files = held();
    await files.writeAll([['/p/in/b.txt', undefined]]);
    files.takeChanges();
    const steps: FileStep[] = [
      { kind: 'remove', file: '/p/in/b.txt' },
      { kind: 'write', file: '/p/a.txt', bytes: textBytes('kept') },
    ];
    const seen = await seenDuring(keepSteps(files, steps, stampsNow(files)), () => paths(files));
    expect(seen).toEqual([['/p/a.txt', '/p/movie.mov']]);
    const { written, removed } = files.takeChanges();
    expect([...written.keys()]).toEqual(['/p/a.txt']);
    expect([...removed]).toEqual(['/p/in/b.txt']);
  });
});

/** A change to the window state that says it changed something. */
const change = () => true;

/** A source with an item A, whose label and style the target does not have. */
async function copiedA() {
  const { project } = await unreadVersion(
    fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one', synopsis: 'In short' }] }),
  );
  const copied = await copyItems(project, ['A']);
  copied.names.labels.push({ id: '9', name: 'Odd' });
  Object.assign(copied.items[0]!.metadata!, { labelId: '9' });
  return copied;
}

const target = () =>
  unreadVersion(fixtureFiles({ items: [{ id: 'B', title: 'B', text: 'two' }] }, '/work/T.scriv'));

/** The parts of a project's model that a paste changes. */
const modelOf = ({ binder, labelSettings, keywords, customFields, styles }: Project) =>
  structuredClone({ binder, labelSettings, keywords, customFields, styles });

describe('a paste', () => {
  it('puts the items in the binder and their files in the project in one step', async () => {
    const { project, files, asked } = await target();
    const look = () => ({
      item: flatten(project.binder).some(({ title }) => title === 'A'),
      file: [...files.stamps().keys()].some((file) => file.endsWith('synopsis.txt')),
    });
    const copied = await copiedA();
    const pasting = pasteItems(project, copied, { parent: draftFolder(project) });
    expect(await seenDuring(pasting, look)).toEqual([
      { item: false, file: false },
      { item: true, file: true },
    ]);
    expect(asked).toEqual([]);
  });

  it.each([
    ['under a folder', (project: Project) => ({ parent: draftFolder(project), index: 0 })],
    ['at the top', () => ({ index: 0 })],
  ])('%s whose files the project does not take leaves the project as it was', async (_, where) => {
    const { project, files } = await target();
    // A file is in the place of the folder that the copy's files need.
    files.takeIn(`${project.dir}/Files/Data/A`, textBytes(''));
    const before = modelOf(project);
    const stamps = new Map(files.stamps());
    const pasting = pasteItems(project, await copiedA(), where(project), 'keep', { ids: 'kept' });
    await expect(pasting).rejects.toMatchObject({ code: 'EEXIST' });
    expect(modelOf(project)).toEqual(before);
    expect(new Map(files.stamps())).toEqual(stamps);
    expect(files.takeChanges().written.size).toBe(0);
  });
});

describe('a new project', () => {
  it('leaves no file behind where one of its files fails', async () => {
    const files = memoryFiles([['/p/kept.txt', textBytes('mine')]]);
    const failing: MemoryFiles = {
      ...files,
      writeAll: (changes) => files.writeAll([...changes, ['/p/kept.txt/x', textBytes('')]]),
    };
    await expect(createProject('/p', 'New', MACHINE, failing)).rejects.toThrow('EEXIST');
    expect(paths(files)).toEqual(['/p/kept.txt']);
  });
});

describe('a change to one of the project’s own files', () => {
  it('to the window state reads that file alone, and names it where the read fails', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = 'Settings/ui-common.xml';
    const made = await createProject('/n', 'New', MACHINE, memoryFiles());
    const state = await made.files.promises.readFile(`/n/New.scriv/${file}`);
    await fixture.files.writeAll([[`${fixture.dir}/${file}`, state]]);
    const { project, files, asked, locked } = await unreadVersion(fixture);
    locked.add(file);
    await expect(changeUiState(project, change)).rejects.toThrow(refusalOf(file));
    expect(files.takeChanges().written.size).toBe(0);
    locked.clear();
    expect(await changeUiState(project, change)).toEqual([`${project.dir}/${file}`]);
    expect(asked).toEqual([file]);
  });

  it('to the window state reads a Yes or No setting that is neither, and refuses to write', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = `${fixture.dir}/Settings/ui-common.xml`;
    const made = await createProject('/n', 'New', MACHINE, memoryFiles());
    const state = await readTextAsync(made.files.promises, '/n/New.scriv/Settings/ui-common.xml');
    expect(state).toContain('<Binder Show="Yes">');
    const odd = state.replace('<Binder Show="Yes">', '<Binder Show="">');
    await fixture.files.writeAll([[file, textBytes(odd)]]);
    expect([...(await readUiState(fixture)).unread.unknown]).toEqual([
      'the Yes or No value "" of the Show attribute of Binder',
    ]);
    await expect(changeUiState(fixture, change)).rejects.toThrow(
      'Unsupported: a write of Settings/ui-common.xml, which holds the Yes or No value "" of the Show attribute of Binder',
    );
    expect(await readTextAsync(fixture.files.promises, file)).toBe(odd);
  });

  it('to a binder backup held by its path alone reads nothing', async () => {
    const files = held();
    await writeBinderBackup('/p/movie.mov', 'p.scrivx', 'text', files);
    expect([...files.takeChanges().written.keys()]).toEqual(['/p/movie.mov']);
  });
});
