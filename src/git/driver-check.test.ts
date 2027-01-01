import { join } from 'node:path';
import { init, setConfig } from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fs, memory, memoryRepo, write } from '@magicians/test-utils/test-disk';
import { driverCommandLine } from '../../test/merge-drivers.ts';
import { checkDrivers, diffSample } from './driver-check.ts';
import type { DriverCheck } from './driver-check.ts';
import { runDriver } from './git-cli.ts';
import { driverKeys } from './setup-rules.ts';
import { openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);
vi.mock('./git-cli.ts', () => ({ runDriver: vi.fn<typeof import('./git-cli.ts').runDriver>() }));

/** The current test's repository, and its home folder, with no git config of its own. */
let repo: string;
let home: string;

beforeEach(async () => {
  repo = await memoryRepo({ 'code.ts': 'one\n', 'docs/a.md': 'a\n' });
  home = memory.folder();
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const opened = async (cwd: string): Promise<Repository> => (await openRepository(cwd))!;

const setKey = (cwd: string, key: string, value: string) =>
  setConfig({ fs, dir: cwd, path: key, value });

/**
 * Sets the four driver keys that run scriv-tools, as `git setup` sets them: all that
 * `checkDrivers` reads.
 */
async function setDrivers(cwd: string) {
  const runScrivTools = driverKeys().filter((key) => key.value.startsWith('scriv-tools version '));
  for (const { key, value } of runScrivTools) {
    await setKey(cwd, key, value);
  }
}

/** What each driver run was given: its command line, and the files it named, as they were. */
function driverRuns(answer: (command: string) => { ok: boolean; out: string; err: string }) {
  const runs: { cwd: string; command: string; files: string[] }[] = [];
  vi.mocked(runDriver).mockImplementation(async (cwd, command) => {
    const files = [...command.matchAll(/'(\/[^']+)'/g)].map(([, file]) => memory.text(file!));
    runs.push({ cwd, command, files });
    return answer(command);
  });
  return runs;
}

describe('checkDrivers', () => {
  it('is not set before setup', async () => {
    expect(await checkDrivers(await opened(repo), driverCommandLine)).toEqual([
      { key: 'merge.scrivx.driver', state: 'not set' },
      { key: 'merge.scriv-checksums.driver', state: 'not set' },
      { key: 'merge.scriv-page.driver', state: 'not set' },
      { key: 'merge.scriv-styles.driver', state: 'not set' },
    ]);
  });

  it('is ready when each driver runs, on three copies of its sample, as git runs it', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    await setDrivers(repo);
    expect(await checkDrivers(await opened(repo), driverCommandLine)).toEqual([
      {
        key: 'merge.scrivx.driver',
        state: 'ready',
        command: 'scriv-tools version merge-scrivx %O %A %B %P',
      },
      {
        key: 'merge.scriv-checksums.driver',
        state: 'ready',
        command: 'scriv-tools version merge-checksums %O %A %B %P',
      },
      {
        key: 'merge.scriv-page.driver',
        state: 'ready',
        command: 'scriv-tools version merge-page %O %A %B %P',
      },
      {
        key: 'merge.scriv-styles.driver',
        state: 'ready',
        command: 'scriv-tools version merge-styles %O %A %B %P',
      },
    ]);
    const folder = /'(\/[^']+)\/scrivx-base'/.exec(runs[0]!.command)![1]!;
    expect(folder.startsWith(join(repo, '.git', 'scriv-driver-check-'))).toBe(true);
    expect(runs.map(({ cwd, command }) => [cwd, command])).toEqual([
      [
        repo,
        `scriv-tools version merge-scrivx '${folder}/scrivx-base' '${folder}/scrivx-ours' '${folder}/scrivx-theirs' 'a.scriv/a.scrivx'`,
      ],
      [
        repo,
        `scriv-tools version merge-checksums '${folder}/scriv-checksums-base' '${folder}/scriv-checksums-ours' '${folder}/scriv-checksums-theirs' 'a.scriv/Files/Data/docs.checksum'`,
      ],
      [
        repo,
        `scriv-tools version merge-page '${folder}/scriv-page-base' '${folder}/scriv-page-ours' '${folder}/scriv-page-theirs' 'a.scriv/Files/Data/A/content.rtf'`,
      ],
      [
        repo,
        `scriv-tools version merge-styles '${folder}/scriv-styles-base' '${folder}/scriv-styles-ours' '${folder}/scriv-styles-theirs' 'a.scriv/Files/styles.xml'`,
      ],
    ]);
    const [scrivx, checksums, page, styles] = runs.map(({ files }) => files);
    expect(new Set(scrivx).size).toBe(1);
    expect(scrivx![0]).toContain('<ScrivenerProject Version="2.0">');
    expect(checksums).toEqual(Array(3).fill('a/content.rtf=1\n'));
    expect(page).toEqual(Array(3).fill('{\\rtf1\\ansi one}\n'));
    expect(new Set(styles).size).toBe(1);
    expect(styles![0]).toContain('<Styles/>');
  });

  it('fails, saying why, when the driver fails', async () => {
    driverRuns((command) => ({
      ok: false,
      out: '',
      err: `Unknown command ${command.split(' ')[1]}`,
    }));
    await setDrivers(repo);
    expect(await checkDrivers(await opened(repo), driverCommandLine)).toEqual([
      {
        key: 'merge.scrivx.driver',
        state: 'fails',
        command: 'scriv-tools version merge-scrivx %O %A %B %P',
        reason: 'Unknown command version',
      },
      {
        key: 'merge.scriv-checksums.driver',
        state: 'fails',
        command: 'scriv-tools version merge-checksums %O %A %B %P',
        reason: 'Unknown command version',
      },
      {
        key: 'merge.scriv-page.driver',
        state: 'fails',
        command: 'scriv-tools version merge-page %O %A %B %P',
        reason: 'Unknown command version',
      },
      {
        key: 'merge.scriv-styles.driver',
        state: 'fails',
        command: 'scriv-tools version merge-styles %O %A %B %P',
        reason: 'Unknown command version',
      },
    ]);
  });

  it('gives what the driver wrote to stdout as why it fails, when it wrote nothing to stderr', async () => {
    driverRuns((command) => ({
      ok: false,
      out: `no such command: ${command.split(' ')[1]}`,
      err: '',
    }));
    await setDrivers(repo);
    expect(await checkDrivers(await opened(repo), driverCommandLine)).toMatchObject([
      { state: 'fails', reason: 'no such command: version' },
      { state: 'fails', reason: 'no such command: version' },
      { state: 'fails', reason: 'no such command: version' },
      { state: 'fails', reason: 'no such command: version' },
    ]);
  });

  it('fails, and runs nothing, when a driver names a command this scriv-tools does not have', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    await setKey(repo, 'merge.scrivx.driver', 'scriv-tools merge-scrivx %O %A %B %P');
    await setKey(repo, 'merge.scriv-checksums.driver', 'scriv-tools version merges %O %A %B');
    await setKey(repo, 'merge.scriv-page.driver', 'scriv-tools version merge-pages %O %A %B %P');
    await setKey(repo, 'merge.scriv-styles.driver', 'scriv-tools version merge-style %O %A %B %P');
    expect(await checkDrivers(await opened(repo), driverCommandLine)).toEqual([
      {
        key: 'merge.scrivx.driver',
        state: 'unknown',
        command: 'scriv-tools merge-scrivx %O %A %B %P',
      },
      {
        key: 'merge.scriv-checksums.driver',
        state: 'unknown',
        command: 'scriv-tools version merges %O %A %B',
      },
      {
        key: 'merge.scriv-page.driver',
        state: 'unknown',
        command: 'scriv-tools version merge-pages %O %A %B %P',
      },
      {
        key: 'merge.scriv-styles.driver',
        state: 'unknown',
        command: 'scriv-tools version merge-style %O %A %B %P',
      },
    ]);
    expect(runs).toEqual([]);
  });

  it('runs no line but the one that git setup writes', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    const lines = [
      'merge-tool scrivx %O %A %B',
      '/tmp/evil/scriv-tools version merge-scrivx %O %A %B %P',
      './scriv-tools version merge-scrivx %O %A %B %P',
      'scriv-tools version merge-scrivx %O ../mine.scrivx %B %P',
      '"/opt/a \\"b\\" \\x"/scriv-tools version merge-scrivx %O %A %B %P',
      'scriv-tools version merge-scrivx "%O" "%A" "%B" "%P"',
      "scriv-tools version merge-scrivx '%O' '%A' '%B' '%P'",
    ];
    const found: DriverCheck[] = [];
    for (const line of lines) {
      await setKey(repo, 'merge.scrivx.driver', line);
      found.push((await checkDrivers(await opened(repo), driverCommandLine))[0]!);
    }
    expect(found).toEqual(
      lines.map((command) => ({ key: 'merge.scrivx.driver', state: 'other', command })),
    );
    expect(runs).toEqual([]);
  });

  it('reads the program of a driver as a shell does, with quotes and escapes, and checks its command', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    const lines = [
      "'scriv-tools' version merges %O %A %B %P",
      'scriv\\-tools version merges %O %A %B %P',
      '"scriv-tools" version merges %O %A %B %P',
      '\tscriv-tools  version merges %O %A %B %P\t',
    ];
    const found: string[] = [];
    for (const line of lines) {
      await setKey(repo, 'merge.scrivx.driver', line);
      found.push((await checkDrivers(await opened(repo), driverCommandLine))[0]!.state);
    }
    expect(found).toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
    expect(runs).toEqual([]);
  });

  it('refuses, and runs nothing, a driver line that is more than a command and its words', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    const lines = [
      'scriv-tools version merge-scrivx %O %A %B %P | tee merged.log',
      "'scriv-tools version merge-scrivx %O %A %B %P",
      '"scriv-tools version merge-scrivx %O %A %B %P',
      '$TOOL version merge-scrivx %O %A %B %P',
      '"$TOOL" version merge-scrivx %O %A %B %P',
      'scriv-tools version merge-scrivx %O %A %B %P \\',
      'scriv-* version merge-scrivx %O %A %B %P',
      'GIT_TRACE=1 scriv-tools version merges %O %A %B %P',
      '_trace=1 scriv-tools version merge-scrivx %O %A %B %P',
      'exec scriv-tools version merges %O %A %B %P',
      'command scriv-tools version merges %O %A %B %P',
      'env scriv-tools version merges %O %A %B %P',
      "'env' GIT_TRACE=1 scriv-tools version merges %O %A %B %P",
    ];
    const checks: DriverCheck[] = [];
    for (const line of lines) {
      await setKey(repo, 'merge.scrivx.driver', line);
      checks.push((await checkDrivers(await opened(repo), driverCommandLine))[0]!);
    }
    expect(checks).toEqual(
      lines.map((command) => ({ key: 'merge.scrivx.driver', state: 'unreadable', command })),
    );
    expect(runs).toEqual([]);
  });

  it('gives the shell each path as one word, in a folder whose name is a command or a placeholder', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    const folder = join(memory.folder(), '$(touch PWNED) %A');
    memory.mkdir(folder);
    await init({ fs, dir: folder });
    await setDrivers(folder);
    await checkDrivers(await opened(folder), driverCommandLine);
    expect(runs[0]!.command.split(`'${folder}/.git/scriv-driver-check-`)).toHaveLength(4);
    expect(runs[0]!.command.endsWith("' 'a.scriv/a.scrivx'")).toBe(true);
  });

  it('runs a driver set in the XDG config folder, as git does', async () => {
    driverRuns(() => ({ ok: true, out: '', err: '' }));
    const drivers = driverKeys().filter((key) => key.value.startsWith('scriv-tools version '));
    const lines = drivers.map(({ key, value }) => {
      const [, name] = key.split('.');
      return `[merge "${name}"]\n\tdriver = ${JSON.stringify(value)}\n`;
    });
    write(home, '.config/git/config', lines.join(''));
    expect(
      (await checkDrivers(await opened(repo), driverCommandLine)).map(({ state }) => state),
    ).toEqual(['ready', 'ready', 'ready', 'ready']);
  });

  it('runs the diff driver on one file, which git adds to the end of its line', async () => {
    const runs = driverRuns(() => ({ ok: true, out: '', err: '' }));
    const command = 'scriv-tools version textconv --';
    await setKey(repo, 'diff.scriv.textconv', command);
    const checks = await checkDrivers(await opened(repo), driverCommandLine, [diffSample]);
    expect(checks).toEqual([{ key: 'diff.scriv.textconv', state: 'ready', command }]);
    expect(runs).toEqual([
      {
        cwd: repo,
        command: expect.stringMatching(/^scriv-tools version textconv -- '\/.*\/content\.rtf'$/),
        files: ['{\\rtf1\\ansi one}\n'],
      },
    ]);
  });

  it('leaves nothing behind in the git directory', async () => {
    driverRuns(() => ({ ok: true, out: '', err: '' }));
    await setDrivers(repo);
    await checkDrivers(await opened(repo), driverCommandLine);
    const left = memory.names(join(repo, '.git')).filter((name) => name.startsWith('scriv-driver'));
    expect(left).toEqual([]);
  });
});
