import { join } from 'node:path';
import type { runProgram } from '@magicians/git-repository/program';
import { openRepository } from '@magicians/git-repository';
import { fs, memory, memoryRepo, write } from '@magicians/test-utils/test-disk';
import { getConfig, setConfig } from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { SCRIV_TOOLS } from './ignore-rules.ts';
import { setUpGit } from './merge-rules.ts';
import { driverMissing, gitSetupNeeds } from './setup-needs.ts';
import { diffKeys, driverKeys } from './setup-rules.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);
const program = vi.hoisted(() => ({ run: vi.fn<typeof runProgram>() }));
vi.mock('@magicians/git-repository/program', () => ({ runProgram: program.run }));

let repo: string;

beforeEach(async () => {
  repo = await memoryRepo({ 'code.ts': 'one\n' });
  const home = memory.folder();
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const needs = async () => gitSetupNeeds((await openRepository(repo))!, SCRIV_TOOLS);

describe('gitSetupNeeds', () => {
  it('names each file and key that setup would write, and then none', async () => {
    write(repo, '.gitignore', 'dist\n');
    expect(await needs()).toEqual({
      files: [
        { path: '.gitattributes', isThere: false },
        { path: '.gitignore', isThere: true },
      ],
      keys: [...driverKeys(), ...diffKeys()].map(({ key }) => key),
      differs: [],
      replaces: [],
      links: [],
      isSetUp: false,
    });
    await setUpGit(repo);
    expect(await needs()).toEqual({
      files: [],
      keys: [],
      differs: [],
      replaces: [],
      links: [],
      isSetUp: true,
    });
  });

  it('gives what differs, as replace writes it', async () => {
    const key = 'merge.scriv-page.driver';
    const ours = '**/*.scriv/**/*.rtf merge=scriv-page diff=scriv';
    await setUpGit(repo);
    const wanted = await getConfig({ fs, dir: repo, path: key });
    await setConfig({ fs, dir: repo, path: key, value: 'other %O %A %B' });
    const own = '**/*.scriv/**/*.rtf merge=binary diff=scriv';
    write(repo, '.gitattributes', `${memory.text(join(repo, '.gitattributes'))}${own}\n`);
    const found = await needs();
    expect(found).toMatchObject({
      files: [],
      keys: [],
      differs: [
        { where: expect.stringMatching(/^\.gitattributes:\d+$/), was: own },
        { where: key, was: 'other %O %A %B', now: wanted },
      ],
      replaces: ['.gitattributes'],
      isSetUp: false,
    });
    expect(found.differs[0]!.now!.split(' ').toSorted()).toEqual(ours.split(' ').toSorted());
    await setUpGit(repo, { replace: true });
    expect(await needs()).toMatchObject({ differs: [], isSetUp: true });
  });
});

describe('a line that only the person can change', () => {
  it('has no new value, and stays with replace', async () => {
    write(repo, '.git/info/attributes', '*.scrivx merge=union diff=xml\n');
    write(repo, '.gitignore', '!**/*.scriv.*.scriv-tools-writing\n');
    const kept = [
      { where: '.git/info/attributes:1', was: '*.scrivx merge=union diff=xml' },
      { where: '.gitignore:1', was: '!**/*.scriv.*.scriv-tools-writing' },
    ];
    expect((await needs()).differs).toEqual(kept);
    await setUpGit(repo, { replace: true });
    expect(await needs()).toMatchObject({ files: [], keys: [], differs: kept, isSetUp: false });
  });
});

describe('a file of the rules that is a link', () => {
  it('is named', async () => {
    memory.write(join(repo, 'theirs'), '');
    await memory.calls.symlink(join(repo, 'theirs'), join(repo, '.gitignore'));
    expect((await needs()).links).toEqual(['.gitignore']);
  });
});

describe('driverMissing', () => {
  const env = { PATH: '/tools' };
  const FAILS = { ok: false, out: '', err: 'sh: scriv-tools: not found' };
  const RUNS = { ok: true, out: '', err: '' };

  it('is nothing where scriv-tools runs, and runs no git', async () => {
    program.run.mockResolvedValue(RUNS);
    expect(await driverMissing(repo, env)).toBeUndefined();
    expect(program.run.mock.calls).toEqual([
      ['/bin/sh', ['-c', 'scriv-tools git complete-styles --help'], { cwd: repo, env }],
    ]);
  });

  it('says why it does not run', async () => {
    program.run.mockResolvedValue(FAILS);
    expect(await driverMissing(repo, env)).toEqual({ kind: 'fails', reason: FAILS.err });
    program.run.mockResolvedValue({ ok: false, out: 'too old', err: '' });
    expect(await driverMissing(repo, {})).toEqual({ kind: 'fails', reason: 'too old' });
  });

  it('names the folder of scriv-tools link where that alone has it', async () => {
    program.run.mockImplementation(async (_program, _args, options) =>
      options?.env?.PATH === '/tools' ? FAILS : RUNS,
    );
    const problem = await driverMissing(repo, env);
    expect(problem).toEqual({
      kind: 'onlyLinked',
      folder: expect.stringMatching(/\/\.local\/bin$/),
    });
  });
});
