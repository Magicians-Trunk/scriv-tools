/** The cheap look at the compiled files, held to what the whole change set says of them. */
import * as path from 'node:path';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { FILED, ITEMS } from '../../test/committed-files.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import { layouts } from '../../test/compile-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import { orderedSteps } from '../compile/compile-order.ts';
import { drifted } from '../compile/drift-report.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { folderDrift } from './folder-drift.ts';
import type { DriftLook, KeptDrift } from './folder-drift.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';
import type { UncompileFiles } from './uncompile-models.ts';

type Made = Awaited<ReturnType<typeof inMemory>>;

/** The Trash, which a file that goes sends its items to. */
const TRASH: ItemSpec[] = [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }];

/** A minute after the files were made, so that each file's time tells its bytes. */
const LATER = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 31, 12) });
});

afterEach(() => {
  vi.useRealTimers();
});

/** The project of two items, each compiled to a file of its own, a while ago. */
async function filed(): Promise<Made> {
  const made = await inMemory(FILED, { filed: true, format: bare, topLevel: TRASH });
  vi.advanceTimersByTime(LATER);
  return made;
}

/** The files that differ, by their paths from the output, and what the look kept. */
async function look(given: UncompileFiles, how?: DriftLook) {
  const drift = await folderDrift(given, how);
  if (drift.state !== 'compared') {
    throw new Error(drift.state);
  }
  return { files: drift.files.map((file) => path.basename(file)), kept: drift.kept };
}

/** Whether the whole change set of the same files has a change that the project does not have. */
const hasDrifted = async (given: UncompileFiles) =>
  drifted((await uncompileChanges(await readUncompile(given))).report);

/** The files that the change set of the same files has something to say of, by their names. */
async function saidOf(given: UncompileFiles): Promise<string[]> {
  const { changes, moved, newFiles, gone } = (await uncompileChanges(await readUncompile(given)))
    .report;
  const files = [changes, moved, newFiles, gone].flat().map(({ file }) => path.basename(file));
  return [...new Set(files)].toSorted();
}

/** Brings back what the files have, with the first fix of each choice, as a person does. */
async function broughtBack({ given }: Made): Promise<boolean> {
  const read = await readUncompile(given);
  const picks = pickedFixes(new Set(), async ({ fixes }) => fixes[0]);
  return (await applyUncompile(read, await uncompileChanges(read, picks))).isWhole;
}

/** Changes the text of an item in the project, as another app does. */
function inProject(made: Made, item: string, was: string, now: string): void {
  const file = path.join(made.dir, 'Files', 'Data', item, 'content.rtf');
  expect(made.text(file)).toContain(was);
  made.write(file, made.text(file).replace(was, now));
}

/** Bare sections, whose code style has fences and a line end after the last one. */
const fenced: FixtureOptions['format'] = (format) => {
  bare(format);
  const code = format.styles!.find(({ name }) => name === 'Code Block')!;
  Object.assign(code, { prefix: '```\n', suffix: '\n```\n' });
};

/** Watches the reads of a file system, and gives the names of the Markdown files that it read. */
function readsOf(fileSystem: FileCalls): () => string[] {
  const read = vi.spyOn(fileSystem, 'readFile');
  read.mockClear();
  return () =>
    read.mock.calls
      // isomorphic-git calls the read with no path once, to see which form it has.
      .map(([file]) => path.basename(file ?? ''))
      .filter((file) => file.endsWith('.md'));
}

/** A model whose Source step leaves out the file `c.md`. */
const withSource = async (model: ScrivenerModel): Promise<ScrivenerModel> => ({
  ...model,
  order: { steps: orderedSteps(model), source: { rules: {}, ignore: ['c.md'] } },
});

describe('a look at the compiled files', () => {
  it('finds nothing where the files are as the compile wrote them', async () => {
    const made = await filed();
    expect((await look(made.given)).files).toEqual([]);
    expect(await hasDrifted(made.given)).toBe(false);
  });

  it.each<[string, (made: Made) => void, string[]]>([
    ['an edit', (made) => made.edit('First', 'Other', path.join(made.output, 'a.md')), ['a.md']],
    ['a new file', (made) => made.write(path.join(made.output, 'c.md'), '# C\n'), ['c.md']],
    ['a file that went', (made) => made.remove(path.join(made.output, 'b.md')), ['b.md']],
  ])('counts %s, as the change set does', async (_, change, files) => {
    const made = await filed();
    change(made);
    expect((await look(made.given)).files).toEqual(files);
    expect(await hasDrifted(made.given)).toBe(true);
  });

  it.each<[string, string, Record<string, string>]>([
    ['is not there', 'no-folder', {}],
    ['holds only another file', 'others', { 'other.md': '# Other\n' }],
    ['holds no Markdown file', 'empty', { 'sub/picture.svg': '<svg/>' }],
    ['has files that iCloud has not loaded', 'not-loaded', { 'sub/.a.md.icloud': 'bplist' }],
  ])(
    'says that no compiled file is there, and names none as gone, where the folder %s',
    async (_, why, files) => {
      const made = await filed();
      await made.given.fileSystem.rm(made.output, { recursive: true });
      for (const [name, text] of Object.entries(files)) {
        made.write(path.join(made.output, name), text);
      }
      const drift = await folderDrift(made.given);
      expect(drift).toMatchObject({ state: 'no-files', why });
      expect(drift).not.toHaveProperty('files');
      made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOther words\n');
      expect((await look(made.given)).files).toEqual(expect.arrayContaining(['a.md', 'b.md']));
    },
  );

  it('says that the folder is not there where a file has its place', async () => {
    const made = await filed();
    await made.given.fileSystem.rm(made.output, { recursive: true });
    made.write(made.output, '# Alpha\n');
    expect(await folderDrift(made.given)).toMatchObject({ state: 'no-files', why: 'no-folder' });
  });

  it('knows no new file as one of the project, where the project lost its TargetFile field', async () => {
    const made = await filed();
    await made.given.fileSystem.rm(made.output, { recursive: true });
    made.write(path.join(made.output, 'other.md'), '# Other\n');
    const scrivx = path.join(made.dir, 'Fixture.scrivx');
    made.write(scrivx, made.text(scrivx).replaceAll('ID="targetfile"', 'ID="elsewhere"'));
    expect(await folderDrift(made.given)).toMatchObject({ state: 'no-files', why: 'others' });
  });

  it('looks at the folder of a project whose items name no file at the last commit', async () => {
    const made = await inMemory(ITEMS, { filed: true, format: bare, topLevel: TRASH });
    vi.advanceTimersByTime(LATER);
    made.write(path.join(made.output, 'c.md'), '# C\n');
    expect((await look(made.given)).files).toEqual(['c.md']);
  });

  it('knows a file that has a new name, with no word of git', async () => {
    const made = await filed();
    for (const name of ['a.md', 'b.md']) {
      const file = path.join(made.output, name);
      made.write(path.join(made.output, `new-${name}`), made.text(file));
      made.remove(file);
    }
    const { files } = await look(made.given);
    expect(files.toSorted((one, other) => one.localeCompare(other))).toEqual([
      'a.md',
      'b.md',
      'new-a.md',
      'new-b.md',
    ]);
  });

  it('says first that no commit holds the project, where the folder is not there either', async () => {
    const made = await filed();
    await made.given.fileSystem.rm(made.output, { recursive: true });
    const project = path.join(path.dirname(made.dir), 'Other.scriv');
    await made.given.fileSystem.rename(made.dir, project);
    expect(await folderDrift({ ...made.given, project })).toEqual({ state: 'not-committed' });
  });

  it('knows the files where each one moved in the folder', async () => {
    const made = await filed();
    for (const name of ['a.md', 'b.md']) {
      await made.move(`docs/${name}`, `docs/more-${name}`);
    }
    expect((await look(made.given)).files).toEqual(['more-a.md', 'more-b.md']);
  });

  it('counts no line end and no byte order mark', async () => {
    const made = await filed();
    const file = path.join(made.output, 'a.md');
    made.write(file, `\uFEFF${made.text(file).replaceAll('\n', '\r\n')}`);
    expect((await look(made.given)).files).toEqual([]);
    expect(await hasDrifted(made.given)).toBe(false);
  });

  it('counts a file that moved once, by its new path', async () => {
    const made = await filed();
    await made.move('docs/a.md', 'docs/moved.md');
    made.write(path.join(made.output, 'c.md'), '# C\n');
    expect((await look(made.given)).files).toEqual(['c.md', 'moved.md']);
  });

  it.each<[string, string, (made: Made) => void]>([
    [
      'a new file',
      'c.md',
      (made) => made.write(path.join(made.output, 'c.md'), '# Gamma\n\nSea words'),
    ],
    ['a file that went', 'b.md', (made) => made.remove(path.join(made.output, 'b.md'))],
  ])('counts no edit and not %s once the project has them', async (_, file, change) => {
    const made = await filed();
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    change(made);
    const { files, kept } = await look(made.given);
    expect(files).toEqual(['a.md', file]);
    const read = await readUncompile(made.given);
    await applyUncompile(read, await uncompileChanges(read));
    expect((await look(made.given, { kept })).files).toEqual([]);
    expect(await hasDrifted(made.given)).toBe(false);
  });

  it('looks at the one file of a compile to one file, and at no other', async () => {
    const made = await inMemory(ITEMS);
    made.write(path.join(made.folder, 'c.md'), '# C\n');
    expect((await look(made.given)).files).toEqual([]);
    made.edit('First', 'Other');
    expect((await look(made.given)).files).toEqual(['out.md']);
    made.remove(made.output);
    expect((await look(made.given)).files).toEqual(['out.md']);
  });

  it('passes over a file that the Source step leaves out', async () => {
    const made = await filed();
    made.write(path.join(made.output, 'c.md'), '# C\n');
    const order: OrderReader = { ...SCRIVENER_ORDER_READER, ordered: withSource };
    expect((await look({ ...made.given, order })).files).toEqual([]);
    expect(await hasDrifted({ ...made.given, order })).toBe(false);
  });

  it('holds the files to what the tools after Write give, and runs them for the last commit alone', async () => {
    const made = await filed();
    const file = path.join(made.output, 'a.md');
    const other = path.join(made.output, 'list.md');
    const tooled = (runs: string[], name: string): OrderReader => ({
      ...SCRIVENER_ORDER_READER,
      files: [path.join(made.folder, 'README.txt'), made.output, path.join(made.folder, 'none')],
      whole: async (_, files) => {
        runs.push(name);
        return {
          texts: new Map(files.map((each) => [each.file, `${each.text}\nTooled\n`])),
          made: new Map([[other, 'A list\n']]),
        };
      },
      again: () => tooled(runs, 'again'),
    });
    const runs: string[] = [];
    const given = { ...made.given, order: tooled(runs, 'first') };
    for (const [at, { text }] of (await made.compiled()).entries()) {
      made.write(path.join(made.output, ['a.md', 'b.md'][at]!), `${text}\nTooled\n`);
    }
    made.write(other, 'A list\n');
    expect((await look(given)).files).toEqual([]);
    expect(runs).toEqual(['first']);
    made.edit('First', 'Other', file);
    made.write(other, 'Another list\n');
    expect((await look(given)).files).toEqual(['a.md', 'list.md']);
    // The change set asks no tool for the project now: each tool file and text is held already.
    expect(runs).toEqual(['first', 'first']);
  });

  it.each([
    ['none' as const, 'no-repository'],
    ['no-commit' as const, 'not-committed'],
  ])('says so where git holds no commit of the project: %s', async (git, state) => {
    const made = await inMemory(ITEMS, { git });
    expect(await folderDrift(made.given)).toEqual({ state });
  });

  it('says so where the output is in no git repository, with an edit and without', async () => {
    const made = await inMemory(ITEMS);
    const given = { ...made.given, output: '/else/out.md' };
    made.write(given.output, made.text(made.output));
    expect(await folderDrift(given)).toEqual({ state: 'no-repository' });
    made.edit('First', 'Other', given.output);
    expect(await folderDrift(given)).toEqual({ state: 'no-repository' });
  });

  it('gives any other error as it is', async () => {
    const made = await filed();
    await expect(folderDrift({ ...made.given, project: '/no.scriv' })).rejects.toThrow(
      'Project not found: /no.scriv',
    );
  });
});

/** An edit, the files that differ with it, and those that still do once a person brought it back. */
type Kind = [
  string,
  {
    options?: Partial<FixtureOptions>;
    change: (made: Made) => unknown;
    before: string[];
    after?: string[];
  },
];

const KINDS: Kind[] = [
  ['no edit', { change: () => undefined, before: [] }],
  ['new words', { change: (made) => made.edit('First', 'Other'), before: ['out.md'] }],
  ['a new title', { change: (made) => made.edit('# Alpha', '# Aleph'), before: ['out.md'] }],
  [
    'a section that went',
    { change: (made) => made.edit('\n\n# Beta\n\nBee words', ''), before: ['out.md'] },
  ],
  [
    'a new section',
    { change: (made) => made.edit('# Beta', '# Gamma\n\nSea\n\n# Beta'), before: ['out.md'] },
  ],
  [
    'one line end more at the end',
    { change: (made) => made.write(made.output, `${made.text(made.output)}\n`), before: [] },
  ],
  [
    'new words and a line end more',
    {
      change: (made) => {
        made.write(made.output, `${made.text(made.output)}\n`);
        made.edit('Bee', 'Sea');
      },
      before: ['out.md'],
    },
  ],
  [
    'a change of the project alone',
    { change: (made) => inProject(made, 'B', 'Bee', 'Sea'), before: [] },
  ],
  [
    'a change of the project beside one of the file',
    {
      change: (made) => {
        inProject(made, 'B', 'Bee', 'Sea');
        made.edit('First', 'Other');
      },
      before: ['out.md'],
    },
  ],
  [
    'the same words that both changed',
    {
      change: (made) => {
        inProject(made, 'B', 'Bee', 'Sea');
        made.edit('Bee', 'Dee');
      },
      before: ['out.md'],
      after: ['out.md'],
    },
  ],
  [
    'a table that cannot come in',
    {
      change: (made) => made.edit('First words', '| a | b |\n|---|---|\n| 1<br>2 | 3 |'),
      before: ['out.md'],
      after: ['out.md'],
    },
  ],
  [
    'a title that a setting keeps out',
    {
      options: {
        format: (format) => {
          bare(format);
          layouts(format).textSection.titles = { titleCase: 'Uppercase' };
        },
      },
      change: (made) => {
        made.edit('# ALPHA', '# Aleph');
        made.edit('# BETA', '# Beth');
      },
      before: ['out.md'],
    },
  ],
];

describe('a look and the change set', () => {
  it.each(KINDS)('say the same of %s, also once it came in', async (_, kind) => {
    const { options, change, before, after = [] } = kind;
    const made = await inMemory(ITEMS, { format: bare, topLevel: TRASH, ...options });
    change(made);
    expect([(await look(made.given)).files, await saidOf(made.given)]).toEqual([before, before]);
    await broughtBack(made);
    expect([(await look(made.given)).files, await saidOf(made.given)]).toEqual([after, after]);
  });

  it('say the same of a file that moved, also once it came in', async () => {
    const made = await filed();
    await made.move('docs/a.md', 'docs/moved.md');
    made.edit('First', 'Other', path.join(made.output, 'moved.md'));
    expect([(await look(made.given)).files, await saidOf(made.given)]).toEqual([
      ['moved.md'],
      ['moved.md'],
    ]);
    await broughtBack(made);
    expect([(await look(made.given)).files, await saidOf(made.given)]).toEqual([[], []]);
  });

  it('counts a file that the project compiles otherwise than, as the end of the uncompile names it', async () => {
    const made = await inMemory(ITEMS, { format: fenced, topLevel: TRASH });
    made.edit('First words', 'First words\n\n```\nlet one\n```');
    expect((await look(made.given)).files).toEqual(['out.md']);
    expect(await broughtBack(made)).toBe(false);
    expect((await look(made.given)).files).toEqual(['out.md']);
    // The command says so again, with nothing left to bring in.
    expect(await broughtBack(made)).toBe(false);
  });
});

/** The files that a look read, and what it found. */
async function again(made: Made, kept: KeptDrift) {
  const names = readsOf(made.given.fileSystem);
  const found = await look(made.given, { kept });
  return { ...found, read: names() };
}

describe('a look with what the last one kept', () => {
  it('reads only the files that changed, and no document where nothing did', async () => {
    const made = await filed();
    const first = await look(made.given);
    const opened = vi.spyOn(made.given.fileSystem, 'readdir');
    expect(await again(made, first.kept)).toMatchObject({ files: [], read: [] });
    expect(opened.mock.calls.map(([folder]) => folder)).toEqual([made.output]);
    vi.advanceTimersByTime(LATER);
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    vi.advanceTimersByTime(LATER);
    const second = await again(made, first.kept);
    // The look reads it, and then the change set. Neither reads the file that did not change.
    expect(second).toMatchObject({ files: ['a.md'], read: ['a.md', 'a.md'] });
    const third = await again(made, second.kept);
    expect(third).toMatchObject({ files: ['a.md'], read: [] });
    expect(third.kept.found).toBe(second.kept.found);
  });

  it('reads a file again that was written right before the last look', async () => {
    const made = await inMemory(FILED, { filed: true });
    const { kept } = await look(made.given);
    // As many bytes, in the same tick of the clock.
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    expect(await again(made, kept)).toMatchObject({
      files: ['a.md'],
      read: ['a.md', 'b.md', 'a.md'],
    });
  });

  it('compiles the project again once its files change', async () => {
    const made = await filed();
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    vi.advanceTimersByTime(LATER);
    const { kept } = await look(made.given);
    made.write(path.join(made.dir, 'Files', 'Data', 'A', 'notes.rtf'), String.raw`{\rtf1 x}`);
    const { files, kept: next } = await look(made.given, { kept });
    expect(files).toEqual(['a.md']);
    expect(next.found).not.toBe(kept.found);
    expect(next.last).toBe(kept.last);
  });

  it('looks at the project again where its files changed right before the last look', async () => {
    const made = await filed();
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    inProject(made, 'A', 'First', 'Third');
    const { kept } = await look(made.given);
    // As many bytes, in the same tick of the clock.
    inProject(made, 'A', 'Third', 'Other');
    vi.advanceTimersByTime(LATER);
    expect((await look(made.given, { kept })).files).toEqual([]);
  });

  it('compiles the last commit again once there is another, or the caller asks for another', async () => {
    const made = await filed();
    const { kept } = await look(made.given);
    const asked = { fileType: 'mmd' as const };
    expect((await look({ ...made.given, asked }, { kept })).kept.last).not.toBe(kept.last);
    await made.commit({ 'other.txt': 'x' });
    expect((await look(made.given, { kept })).kept.last).not.toBe(kept.last);
  });
});

/** A project whose compile goes by a format file outside it, and that file's path. */
async function sharing(rows: { replace: string; with: string }[], shared: string) {
  const made = await inMemory(ITEMS, {
    topLevel: TRASH,
    format: (format) => {
      bare(format);
      format.replacements = rows;
    },
  });
  const own = path.join(made.dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
  made.write(shared, made.text(own));
  const given = { ...made.given, asked: { format: shared } };
  return { made, given };
}

describe('a look by a format outside the project', () => {
  it('compiles the last commit again once a format that no commit holds changes', async () => {
    const shared = '/other/Shared.scrformat';
    const { made, given } = await sharing([{ replace: 'First', with: 'Third' }], shared);
    vi.advanceTimersByTime(LATER);
    const { files, kept } = await look(given);
    expect(files).toEqual([]);
    expect((await look(given, { kept })).kept.last).toBe(kept.last);
    made.write(shared, made.text(shared).replaceAll('Third', 'Fourth'));
    vi.advanceTimersByTime(LATER);
    expect((await look(given, { kept })).files).toEqual((await look(given)).files);
    expect((await look(given, { kept })).files).toEqual(['out.md']);
  });

  it('looks at the project again once a format that the commit holds changes', async () => {
    const shared = '/work/Shared.scrformat';
    const { made, given } = await sharing([], shared);
    await made.commit({ 'Shared.scrformat': made.text(shared) });
    made.edit('First', 'Other');
    vi.advanceTimersByTime(LATER);
    const { files, kept } = await look(given);
    expect(files).toEqual(['out.md']);
    made.write(shared, `${made.text(shared)}\n`);
    vi.advanceTimersByTime(LATER);
    const next = await look(given, { kept });
    expect(next.files).toEqual(['out.md']);
    expect(next.kept.last).toBe(kept.last);
    expect(next.kept.found).not.toBe(kept.found);
  });
});

describe('a stop of a look', () => {
  it('stops at the next read, with its reason', async () => {
    const made = await filed();
    const control = new AbortController();
    const reason = new Error('The view closed.');
    const { fileSystem } = made.given;
    vi.spyOn(fileSystem, 'stat').mockImplementation(async () => {
      control.abort(reason);
      return await fileSystem.lstat(made.output);
    });
    const read = vi.spyOn(fileSystem, 'readFile');
    await expect(folderDrift(made.given, { stop: control.signal })).rejects.toBe(reason);
    expect(read).not.toHaveBeenCalled();
  });

  it('stops no later look once it has ended, which goes by what it kept', async () => {
    const made = await filed();
    // A look reads the project's own formatting only once a file differs.
    const preferences = '<?xml version="1.0" encoding="UTF-8"?>\n<ProjectPreferences/>\n';
    await made.commit({ 'Notes.scriv/Settings/projectpreferences.xml': preferences });
    const control = new AbortController();
    const { kept } = await look(made.given, { stop: control.signal });
    control.abort('stopped');
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    expect((await look(made.given, { kept })).files).toEqual(['a.md']);
  });

  it('changes nothing where nobody stops it', async () => {
    const made = await filed();
    const { signal } = new AbortController();
    expect((await look(made.given, { stop: signal })).files).toEqual([]);
  });
});
