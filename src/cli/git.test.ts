import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import {
  branch,
  checkout,
  commit,
  currentBranch,
  getConfig,
  init,
  merge,
  resolveRef,
  setConfig,
  statusMatrix,
} from 'isomorphic-git';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { streams, terminal } from '../../test/cli-streams.ts';
import { TEST_AUTHOR } from '@magicians/test-utils/memory-repos';
import {
  commitFiles,
  fs,
  memory,
  memoryRepo,
  outsideRepo,
  write,
} from '@magicians/test-utils/test-disk';
import { setUpConfig } from '../../test/merge-drivers.ts';
import {
  ASIDE,
  LIST,
  list,
  names,
  PLAIN_PAGE,
  present,
  sides,
  TERM,
  WITH_ASIDE,
} from '../../test/styles-repo.ts';
import { takeMachineLock } from '../project/machine-lock.ts';
import { conflictedFiles, gitMerge, gitVersion, mergeStat, runDriver } from '../git/git-cli.ts';
import { scrivIgnoreRules } from '../git/ignore-rules.ts';
import { driverProgram } from '../git/driver-program.ts';
import { diffKeys, DRIVER_STOP, scrivMergeRules, scrivRules } from '../git/setup-rules.ts';
import { quoted } from '../git/shell-quote.ts';
import { CONFIG_HOOKS_SINCE, hookKeys } from '../git/styles-hook.ts';
import { openRepository } from '@magicians/git-repository';
import { commitOf } from '@magicians/git-repository/revision';
import { resolve as resolveCommand } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import { commandLine } from '@magicians/command-line/run';
import type { Tool } from '@magicians/command-line/tool';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);
vi.mock('../git/git-cli.ts', async () => ({
  gitMerge: vi.fn<typeof import('../git/git-cli.ts').gitMerge>(),
  conflictedFiles: vi.fn<typeof import('../git/git-cli.ts').conflictedFiles>(),
  mergeStat: vi.fn<typeof import('../git/git-cli.ts').mergeStat>(),
  runDriver: vi.fn<typeof import('../git/git-cli.ts').runDriver>(),
  gitVersion: vi.fn<typeof import('../git/git-cli.ts').gitVersion>(),
  stageFile: vi.fn<typeof import('../git/git-cli.ts').stageFile>(
    (await import('../../test/styles-repo.ts')).stagedInMemory,
  ),
}));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

/**
 * The folder each command runs in, held by the command's own run: a read of `process.cwd()` in a
 * command, even one that outlives its test and the test's mocks, gives the folder its test gave
 * it, and never the folder the tests run from.
 */
const commandFolder = new AsyncLocalStorage<string>();
const ownCwd = process.cwd.bind(process);

const sums = 'Docs.scriv/Files/Data/docs.checksum';

beforeAll(async () => {
  process.cwd = () => commandFolder.getStore() ?? ownCwd();
  run.command = (await import('./main.ts')).tool;
  // scriv-tools loads the git commands, and the version commands the driver check looks up, when
  // a command first needs them. They load here, once, so that no test waits for that load.
  const commands = await resolveCommand(commandLine(run.command).subCommands!);
  await Promise.all([resolveCommand(commands.git!), resolveCommand(commands.version!)]);
});

afterAll(() => {
  process.cwd = ownCwd;
});

/** What a git that runs hooks from its config says of its version. */
const GIT_THAT_RUNS_HOOKS = `git version ${CONFIG_HOOKS_SINCE.join('.')}.0\n`;

/** The version of git that runs hooks from its config, as the help names it. */
const HOOKS_SINCE = CONFIG_HOOKS_SINCE.join('.');

/** A git from just before the one that runs hooks from its config. */
const GIT_BEFORE_HOOKS = `git version ${CONFIG_HOOKS_SINCE[0]}.${CONFIG_HOOKS_SINCE[1] - 1}.1`;

/** Each driver runs, as the drivers of a `scriv-tools` that has the merge commands do. */
const driversRun = () => vi.mocked(runDriver).mockResolvedValue({ ok: true, out: '', err: '' });

beforeEach(() => {
  driversRun();
  // The merge in git: isomorphic-git's merge in memory, which moves the branch as git's does.
  vi.mocked(gitMerge).mockImplementation(async (cwd, ref) => {
    const repository = (await openRepository(cwd))!;
    const ours = (await currentBranch({ fs, dir: cwd }))!;
    const theirs = await commitOf(repository, ref);
    await merge({ fs, dir: cwd, ours, theirs, author: TEST_AUTHOR });
    // git's merge leaves the index and the working tree at the merge, as a checkout does.
    await checkout({ fs, dir: cwd, ref: ours, force: true });
    return { ok: true, out: '', err: '' };
  });
  vi.mocked(mergeStat).mockResolvedValue('1 file changed, 1 insertion(+)');
  vi.mocked(gitVersion).mockResolvedValue({ ok: true, out: GIT_THAT_RUNS_HOOKS, err: '' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The drivers' run fails, with what a `scriv-tools` that lacks a merge command says. */
const driversFail = () =>
  vi.mocked(runDriver).mockImplementation(async (_cwd, command) => ({
    ok: false,
    out: '',
    err: `Unknown command ${command.split(' ')[1]}`,
  }));

/** Runs `scriv-tools git <args>` in `cwd`, with what it wrote and its exit code. */
const gitCommand = (cwd: string, ...args: string[]) =>
  commandFolder.run(cwd, () => streams(run.command!, ['git', ...args]));

/** A repository on main, with a way to commit on the branch checked out. */
async function repoWithTools() {
  const repo = await memoryRepo();
  return { repo, commit: (file: string, text: string) => commitFiles(repo, { [file]: text }) };
}

/** Checks out `ref` in `repo`, its files too. */
const switchTo = (repo: string, ref: string) => checkout({ fs, dir: repo, ref, force: true });

/** A repository on branch `work` that is set up, with main's rules and a docs.checksum committed. */
async function setUpRepo() {
  const repo = await memoryRepo(
    {
      'code.ts': 'one\n',
      [sums]: 'a/c=1\n',
      '.gitattributes': `${scrivMergeRules.map(({ line }) => line).join('\n')}\n`,
    },
    setUpConfig,
  );
  await branch({ fs, dir: repo, ref: 'work', checkout: true });
  return { repo, commit: (file: string, text: string) => commitFiles(repo, { [file]: text }) };
}

const attributes = (repo: string) => memory.text(join(repo, '.gitattributes'));
const config = (repo: string, key: string) => getConfig({ fs, dir: repo, path: key });
const setKey = (repo: string, key: string, value: string | undefined) =>
  setConfig({ fs, dir: repo, path: key, value });

/** The files that differ from HEAD, or that git does not track, as `git status` lists them. */
async function changed(repo: string): Promise<string[]> {
  const rows = await statusMatrix({ fs, dir: repo });
  return rows.flatMap(([path, head, workdir, stage]) =>
    head === 1 && workdir === 1 && stage === 1 ? [] : [path],
  );
}

/** Whether `repo` is as it was made: no rule written to its files and no driver key set. */
async function untouched(repo: string) {
  expect(await changed(repo)).toEqual([]);
  expect(await config(repo, 'merge.scrivx.driver')).toBeUndefined();
}

describe('the folder a command runs in', () => {
  it('is the one its test gave it, while another command runs in another folder', async () => {
    const one = (await repoWithTools()).repo;
    const other = (await repoWithTools()).repo;
    await Promise.all([gitCommand(one, 'setup', '--yes'), gitCommand(other, 'setup', '--yes')]);
    for (const repo of [one, other]) {
      expect(attributes(repo)).toContain('*.scrivx merge=scrivx');
      expect(await config(repo, 'merge.scrivx.driver')).toBe(
        `scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}`,
      );
    }
  });

  it('is never the repository the tests run from, which is in no repository on the disk in memory', async () => {
    const told = await streams(run.command!, ['git', 'setup', '--yes']);
    expect(told).toEqual({
      stdout: '',
      stderr: `${process.cwd()} is in no git repository. Run the command in the repository that you want to set up.\n\nRun scriv-tools git setup --help to see its arguments and options.\n`,
      exit: EXIT.failed,
    });
  });
});

const SETUP_KEYS = [
  'merge.scrivx.name',
  'merge.scrivx.driver',
  'merge.scriv-checksums.name',
  'merge.scriv-checksums.driver',
  'merge.scriv-page.name',
  'merge.scriv-page.driver',
  'merge.scriv-styles.name',
  'merge.scriv-styles.driver',
  'hook.scriv-styles.event',
  'hook.scriv-styles.command',
  'hook.scriv-styles-commit.event',
  'hook.scriv-styles-commit.command',
  'merge.scriv-search-index.name',
  'merge.scriv-search-index.driver',
  'diff.scriv.textconv',
  'diff.scriv.xfuncname',
];

describe('the input of the git commands', () => {
  it('refuses a word after setup or status, which take no argument, and exits 2', async () => {
    const { repo } = await repoWithTools();
    for (const command of ['setup', 'status']) {
      expect(await gitCommand(repo, command, 'extra')).toEqual({
        stdout: '',
        stderr:
          `scriv-tools git ${command} takes no argument, so it does not take extra. Leave out that word.\n\n` +
          `Run scriv-tools git ${command} --help to see its arguments and options.\n`,
        exit: EXIT.usage,
      });
    }
    await untouched(repo);
  });

  it('refuses a word after the ref of merge before it merges, and exits 2', async () => {
    const { repo, commit: commitOn } = await setUpRepo();
    await commitOn('work.ts', 'work\n');
    await switchTo(repo, 'main');
    await commitFiles(repo, { 'code.ts': 'main\n' });
    await switchTo(repo, 'work');
    const head = await resolveRef({ fs, dir: repo, ref: 'HEAD' });
    expect(await gitCommand(repo, 'merge', 'main', 'extra')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools git merge takes only REF, so it does not take extra. Leave out that word.\n\n' +
        '  REF  The branch or commit to merge in, such as origin/main.\n\n' +
        'Run scriv-tools git merge --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
    expect(await resolveRef({ fs, dir: repo, ref: 'HEAD' })).toBe(head);
  });

  it('needs the ref of merge, as its schema says, and exits 2', async () => {
    const { repo } = await repoWithTools();
    expect(await gitCommand(repo, 'merge')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools git merge needs REF.\n\n' +
        '  REF  The branch or commit to merge in, such as origin/main.\n\n' +
        'Run scriv-tools git merge --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });
});

describe('scriv-tools git setup', () => {
  it('shows each line and key it writes, with what it does, before writing', async () => {
    const { repo } = await repoWithTools();
    const { stdout, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.done);
    expect(stdout.split('\n')).toEqual([
      `Adds to ${repo}/.gitattributes, which you commit after:`,
      '  # Scrivener projects merge and diff with scriv-tools: see scriv-tools git status.',
      ...scrivRules.flatMap(({ line, what }) => [`  ${line}`, `      ${what}`]),
      `Adds to ${repo}/.gitignore, which you commit after:`,
      '  # What tools leave beside Scrivener projects that no commit needs: see scriv-tools git status.',
      ...scrivIgnoreRules.flatMap(({ line, what }) => [`  ${line}`, `      ${what}`]),
      'Sets in the git config of this clone, which its worktrees share and git does not commit:',
      "  git config --local merge.scrivx.name 'scriv-tools .scrivx merge'",
      '      The name git gives the scrivx driver.',
      `  git config --local merge.scrivx.driver ${quoted(`scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}`)}`,
      '      Has git run scriv-tools version merge-scrivx, found on PATH, for each .scrivx both sides changed. %P names the file in what it says.',
      "  git config --local merge.scriv-checksums.name 'scriv-tools docs.checksum merge'",
      '      The name git gives the scriv-checksums driver.',
      `  git config --local merge.scriv-checksums.driver ${quoted(`scriv-tools version merge-checksums %O %A %B %P${DRIVER_STOP}`)}`,
      '      Has git run scriv-tools version merge-checksums, found on PATH, for each docs.checksum both sides changed. %P names the file in what it says.',
      "  git config --local merge.scriv-page.name 'scriv-tools page merge'",
      '      The name git gives the scriv-page driver.',
      `  git config --local merge.scriv-page.driver ${quoted(`scriv-tools version merge-page %O %A %B %P${DRIVER_STOP}`)}`,
      "      Has git run scriv-tools version merge-page, found on PATH, for each page's RTF, styles or comments both sides changed. %P names the file. The command reads the rest of the page from the commits that git merge joins.",
      "  git config --local merge.scriv-styles.name 'scriv-tools styles merge'",
      '      The name git gives the scriv-styles driver.',
      `  git config --local merge.scriv-styles.driver ${quoted(`scriv-tools version merge-styles %O %A %B %P${DRIVER_STOP}`)}`,
      '      Has git run scriv-tools version merge-styles, found on PATH, for each Files/styles.xml both sides changed. %P names the file. Where a side removed a style, the command reads the pages that name it from the commits that git merge joins.',
      ...hookKeys(driverProgram).flatMap(({ key, value, what }) => [
        `  git config --local ${key} ${quoted(value)}`,
        `      ${what}`,
      ]),
      "  git config --local merge.scriv-search-index.name 'scriv-tools search index: keeps ours'",
      '      The name git gives the scriv-search-index driver.',
      "  git config --local merge.scriv-search-index.driver 'true'",
      '      Has git run true, which leaves the file as this branch has it, for each Files/search.indexes both sides changed. Scrivener rebuilds the index: File > Save and Rebuild Search Indexes.',
      ...diffKeys().flatMap(({ key, value, what }) => [
        `  git config --local ${key} ${quoted(value)}`,
        `      ${what}`,
      ]),
      `Wrote ${repo}/.gitattributes. Commit it.`,
      `Wrote ${repo}/.gitignore. Commit it.`,
      'Set merge.scrivx.name, merge.scrivx.driver, merge.scriv-checksums.name, merge.scriv-checksums.driver, merge.scriv-page.name, merge.scriv-page.driver, merge.scriv-styles.name, merge.scriv-styles.driver, hook.scriv-styles.event, hook.scriv-styles.command, hook.scriv-styles-commit.event, hook.scriv-styles-commit.command, merge.scriv-search-index.name, merge.scriv-search-index.driver, diff.scriv.textconv, diff.scriv.xfuncname.',
      '',
    ]);
  });

  it('with --dry-run, shows what it would write, lists the files, and writes nothing', async () => {
    const { repo } = await repoWithTools();
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--dry-run');
    expect(exit).toBe(EXIT.done);
    const lines = stdout.split('\n');
    expect(lines[0]).toBe(`Adds to ${repo}/.gitattributes, which you commit after:`);
    expect(lines.slice(-3)).toEqual([`${repo}/.gitattributes`, `${repo}/.gitignore`, '']);
    expect(stderr).toBe('The command wrote nothing, because --dry-run was given.\n');
    await untouched(repo);
  });

  it('with --dry-run --json, prints only the JSON on stdout, asks nothing and writes nothing', async () => {
    const { repo } = await repoWithTools();
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--dry-run', '--json');
    expect(exit).toBe(EXIT.done);
    expect(JSON.parse(stdout)).toEqual({
      keys: SETUP_KEYS,
      failed: [],
      dryRun: true,
      written: [`${repo}/.gitattributes`, `${repo}/.gitignore`],
      removed: [],
      warnings: [],
    });
    expect(stderr).toContain(`Adds to ${repo}/.gitattributes, which you commit after:`);
    await untouched(repo);
  });

  it('with --dry-run --replace, lists the key it would replace', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    await setKey(repo, 'merge.scrivx.driver', 'other-tool %O %A %B');
    const { stdout, stderr, exit } = await gitCommand(
      repo,
      'setup',
      '--dry-run',
      '--replace',
      '--json',
    );
    expect(JSON.parse(stdout)).toMatchObject({ keys: ['merge.scrivx.driver'], written: [] });
    expect(exit).toBe(EXIT.done);
    expect(stderr).not.toContain('The command did not change them');
    expect(await config(repo, 'merge.scrivx.driver')).toBe('other-tool %O %A %B');
  });

  it('with --dry-run, still fails on a key set differently that it would not replace', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    await setKey(repo, 'merge.scrivx.driver', 'other-tool %O %A %B');
    const { stderr, exit } = await gitCommand(repo, 'setup', '--dry-run');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      'Some rules or keys have a different value. The command did not change them:',
    );
  });

  it('with --yes --json, writes and prints what it wrote as JSON', async () => {
    const { repo } = await repoWithTools();
    const { stdout, exit } = await gitCommand(repo, 'setup', '--yes', '--json');
    expect(exit).toBe(EXIT.done);
    expect(JSON.parse(stdout)).toEqual({
      keys: SETUP_KEYS,
      failed: [],
      dryRun: false,
      written: [`${repo}/.gitattributes`, `${repo}/.gitignore`],
      removed: [],
      warnings: [],
    });
    expect(attributes(repo)).toContain('*.scrivx merge=scrivx');
  });

  it('with --json and nothing to write, prints an empty result, and says why on stderr', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    const { stdout, stderr } = await gitCommand(repo, 'setup', '--json');
    expect(JSON.parse(stdout)).toEqual({
      keys: [],
      failed: [],
      dryRun: false,
      written: [],
      removed: [],
      warnings: [],
    });
    expect(stderr).toBe(
      'Nothing to write: all rules and keys that scriv-tools needs are already set.\n',
    );
  });

  it('writes nothing without --yes when there is no terminal to ask', async () => {
    const { repo } = await repoWithTools();
    const { stderr, exit } = await gitCommand(repo, 'setup');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toBe(
      'Nothing was written, because there is no terminal for the question. Run the command again with --yes to write these changes.\n\nRun scriv-tools git setup --help to see its arguments and options.\n',
    );
    await untouched(repo);
  });

  it('with --json, tells as one line of JSON that it needs a yes, or a repository', async () => {
    const { repo } = await repoWithTools();
    const line = ['--json', '--no-input'];
    for (const asked of [
      ['setup', '--json'],
      ['setup', ...line],
    ]) {
      const { stdout, stderr, exit } = await gitCommand(repo, ...asked);
      expect({ stdout, exit }).toEqual({ stdout: '', exit: EXIT.failed });
      expect(stderr.split('\n')).toHaveLength(2);
      expect(JSON.stringify(JSON.parse(stderr))).toContain('Run the command again with --yes');
    }
    await untouched(repo);
    for (const command of ['setup', 'status']) {
      const { stderr, exit } = await gitCommand(outsideRepo(repo), command, '--json');
      expect(exit).toBe(EXIT.failed);
      expect(JSON.stringify(JSON.parse(stderr))).toContain('is in no git repository');
    }
  });

  it('writes nothing without --yes when --no-input turns off the question', async () => {
    const { repo } = await repoWithTools();
    const { stderr, exit } = await gitCommand(repo, 'setup', '--no-input');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toBe(
      'Nothing was written, because --no-input turns off the question. Run the command again with --yes to write these changes.\n\nRun scriv-tools git setup --help to see its arguments and options.\n',
    );
    await untouched(repo);
  });

  it("with --replace, shows and changes the merge of an older scriv-tools' .rtf rule, and the drivers", async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    for (const key of ['merge.scriv-page.name', 'merge.scriv-page.driver']) {
      await setConfig({ fs, dir: repo, path: key, value: undefined });
    }
    write(repo, '.gitattributes', attributes(repo).replace('merge=scriv-page', 'merge=binary'));
    const { stdout, exit } = await gitCommand(repo, 'setup', '--replace', '--yes');
    expect(exit).toBe(EXIT.done);
    expect(stdout.split('\n').slice(0, 3)).toEqual([
      `Changes ${repo}/.gitattributes, which you commit after:`,
      '  line 4  was  **/*.scriv/**/*.rtf merge=binary',
      '           now  **/*.scriv/**/*.rtf merge=scriv-page',
    ]);
    expect(stdout).toContain(`Wrote ${repo}/.gitattributes. Commit it.\nSet merge.scriv-page.name`);
    expect(stdout.match(/Wrote .*\.gitattributes/g)).toHaveLength(1);
    expect(attributes(repo)).toContain('\n**/*.scriv/**/*.rtf merge=scriv-page\n');
    expect((await gitCommand(repo, 'status')).exit).toBe(EXIT.done);
  });

  it('with --replace and --dry-run, shows the rule it adds after a line with another pattern, and writes nothing', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    const before = `*.rtf merge=binary\n${attributes(repo).replace('**/*.scriv/**/*.rtf merge=scriv-page\n', '')}`;
    write(repo, '.gitattributes', before);
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--replace', '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(stderr).not.toContain('different value');
    expect(stdout.split('\n').slice(0, 3)).toEqual([
      `Changes ${repo}/.gitattributes, which you commit after:`,
      '  after line 1, *.rtf merge=binary, adds a line that wins over it for .scriv files:',
      '  **/*.scriv/**/*.rtf merge=scriv-page',
    ]);
    expect(attributes(repo)).toBe(before);
  });

  it('is idempotent: run again, it has nothing to write', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    const before = attributes(repo);
    expect(await gitCommand(repo, 'setup', '--yes')).toEqual({
      stdout: 'Nothing to write: all rules and keys that scriv-tools needs are already set.\n',
      stderr: '',
      exit: EXIT.done,
    });
    expect(attributes(repo)).toBe(before);
  });

  it('leaves what is set differently, saying how to resolve it, and fails', async () => {
    const { repo } = await repoWithTools();
    write(repo, '.gitattributes', '*.scrivx merge=union\n');
    write(repo, '.gitignore', '!*.scriv-tools-writing\n');
    write(repo, '.git/info/attributes', '*.comments -merge\n');
    await setKey(repo, 'merge.scrivx.driver', 'my-own %O %A %B');
    const { stderr, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      'To fix it, change line 1 of .git/info/attributes to **/*.scriv/Files/Data/*/*.comments merge=scriv-page. Or keep it if you want it.',
    );
    expect(stderr).toContain(
      '  differs  *.scrivx merge=scrivx: for a.scriv/a.scrivx, git gives merge=union, from line 1 of .gitattributes: *.scrivx merge=union. The command does not change it.\n' +
        '           To fix it, run scriv-tools git setup --replace, which changes line 1 of .gitattributes. Or keep it if you want it.',
    );
    expect(stderr).toContain(
      `To fix it, run scriv-tools git setup --replace, which sets it to scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}. Or keep it if you want it.`,
    );
    expect(stderr).toContain(
      '  differs  **/*.scriv.*.scriv-tools-writing: git keeps a.scriv.0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b.scriv-tools-writing because of .gitignore:1:!*.scriv-tools-writing. The command does not change it.\n           To fix it, remove that line, or keep it if you want it. git check-ignore -v --no-index -- a.scriv.0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b.scriv-tools-writing shows the line that decides.',
    );
    expect(attributes(repo).startsWith('*.scrivx merge=union\n')).toBe(true);
    expect(await config(repo, 'merge.scrivx.driver')).toBe('my-own %O %A %B');
  });

  it('with --replace, shows each driver key it replaces, old and new, then sets it', async () => {
    const { repo } = await repoWithTools();
    const old = 'node packages/scriv-tools/dist/cli.js merge-checksums %O %A %B';
    await setKey(repo, 'merge.scriv-checksums.driver', old);
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--replace', '--yes');
    expect(stderr).toBe('');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain(
      [
        'Replaces in the git config of this clone, which its worktrees share:',
        '  merge.scriv-checksums.driver',
        `      was  ${old}`,
        '      now  scriv-tools version merge-checksums %O %A %B %P',
      ].join('\n'),
    );
    expect(await config(repo, 'merge.scriv-checksums.driver')).toBe(
      `scriv-tools version merge-checksums %O %A %B %P${DRIVER_STOP}`,
    );
  });

  it('warns when the scriv-tools on PATH cannot run the merge commands', async () => {
    const { repo } = await repoWithTools();
    driversFail();
    const { stderr, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      'Driver: scriv-tools version merge-scrivx %O %A %B %P fails: Unknown command version',
    );
    expect(stderr).toContain(
      'Driver: scriv-tools version merge-checksums %O %A %B %P fails: Unknown command version',
    );
    expect(stderr).toContain(
      '  To fix it, run npm install scriv-tools, then npx scriv-tools link. Then a shell finds scriv-tools on PATH.',
    );
    expect(stderr).not.toContain('release');
  });

  it('warns when the git of the clone runs no hook from the git config, and sets it up', async () => {
    const { repo } = await repoWithTools();
    vi.mocked(gitVersion).mockResolvedValue({ ok: true, out: `${GIT_BEFORE_HOOKS}\n`, err: '' });
    const warning = `Hooks: ${GIT_BEFORE_HOOKS} runs no hook from the git config, so a plain git merge can leave a list of styles that lacks a style that a merged page uses. Git ${HOOKS_SINCE} and newer run them. With this git, merge with scriv-tools git merge.\n`;
    const set = await gitCommand(repo, 'setup', '--yes');
    expect([set.exit, set.stderr]).toEqual([EXIT.done, warning]);
    const status = await gitCommand(repo, 'status');
    expect([status.exit, status.stderr]).toEqual([EXIT.done, warning]);
    expect(status.stdout).not.toContain('runs no hook');
    const again = await gitCommand(repo, 'setup', '--yes', '--json');
    expect([again.exit, JSON.parse(again.stdout).warnings]).toEqual([
      EXIT.done,
      [warning.trimEnd()],
    ]);
  });

  it('with --json, puts what fails after the write in its warnings, and fails', async () => {
    const { repo } = await repoWithTools();
    driversFail();
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--yes', '--json');
    expect(exit).toBe(EXIT.failed);
    const { warnings } = JSON.parse(stdout);
    expect(warnings).toContain(
      'Driver: scriv-tools version merge-scrivx %O %A %B %P fails: Unknown command version',
    );
    expect(stderr).not.toContain('Driver:');
  });

  it('sets only the keys in a clone whose .gitattributes already has the rules', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    for (const key of ['merge.scrivx.name', 'merge.scrivx.driver']) {
      await setKey(repo, key, undefined);
    }
    const { stdout, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.done);
    expect(stdout).not.toContain('.gitattributes');
    expect(stdout.endsWith('Set merge.scrivx.name, merge.scrivx.driver.\n')).toBe(true);
  });

  it('asks on the terminal, and writes on a yes', async () => {
    const { repo } = await repoWithTools();
    terminal('y');
    const { stderr, exit } = await gitCommand(repo, 'setup');
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain('Write these? [y/N] ');
    expect(await config(repo, 'merge.scrivx.driver')).toBe(
      `scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}`,
    );
  });

  it('writes nothing on a no at the terminal', async () => {
    const { repo } = await repoWithTools();
    terminal('n');
    const { stderr, exit } = await gitCommand(repo, 'setup');
    expect(exit).toBe(EXIT.failed);
    expect(
      stderr.endsWith(
        'Nothing was written.\n\nRun scriv-tools git setup --help to see its arguments and options.\n',
      ),
    ).toBe(true);
    await untouched(repo);
  });

  it('says --replace sets a key set differently, when nothing is missing', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    await setKey(repo, 'merge.scrivx.name', 'my own name');
    const { stdout, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(stdout).toBe(
      'Nothing to write: no rule or key is absent. --replace changes a rule or driver key that has a different value.\n',
    );
    expect(await config(repo, 'merge.scrivx.name')).toBe('my own name');
  });

  it('says which keys it could not set, and why, and fails', async () => {
    const { repo } = await repoWithTools();
    // A folder where the config file should be, which no write can replace.
    const file = join(repo, '.git', 'config');
    await memory.calls.unlink(file);
    memory.mkdir(file);
    const { stdout, stderr, exit } = await gitCommand(repo, 'setup', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(stdout).toContain(`Wrote ${repo}/.gitattributes. Commit it.\n`);
    expect(stdout).not.toContain('\nSet ');
    expect(stderr).toContain(
      `Could not set merge.scrivx.name: EISDIR: illegal operation on a directory, open '${file}'`,
    );
    expect(stderr).toContain(
      `Could not set merge.scriv-checksums.driver: EISDIR: illegal operation on a directory, open '${file}'`,
    );
  });

  it('with --json, lists the keys it could not set, and why, and fails', async () => {
    const { repo } = await repoWithTools();
    // A folder where the config file should be, which no write can replace.
    const file = join(repo, '.git', 'config');
    await memory.calls.unlink(file);
    memory.mkdir(file);
    const { stdout, exit } = await gitCommand(repo, 'setup', '--yes', '--json');
    expect(exit).toBe(EXIT.failed);
    const { keys, failed, warnings } = JSON.parse(stdout);
    expect(keys).toEqual([]);
    expect(failed).toEqual(
      SETUP_KEYS.map((key) => ({
        key,
        reason: expect.stringContaining(`EISDIR: illegal operation on a directory, open '${file}'`),
      })),
    );
    expect(warnings).toContain(`Could not set merge.scrivx.name: ${failed[0].reason}`);
  });

  it('says so outside a git repository, and writes nothing to the one around it', async () => {
    const { repo } = await repoWithTools();
    const folder = outsideRepo(repo);
    const { stderr, exit } = await gitCommand(folder, 'setup', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toBe(
      `${folder} is in no git repository. Run the command in the repository that you want to set up.\n\nRun scriv-tools git setup --help to see its arguments and options.\n`,
    );
    expect(await config(repo, 'merge.scrivx.driver')).toBeUndefined();
    expect(memory.has(join(repo, '.gitattributes'))).toBe(false);
  });
});

describe('scriv-tools git status', () => {
  it('prints what it found as JSON with --json, failing with nothing on stderr until set up', async () => {
    const { repo } = await repoWithTools();
    const before = await gitCommand(repo, 'status', '--json');
    expect(before.exit).toBe(EXIT.difference);
    expect(before.stderr).toBe('');
    expect(JSON.parse(before.stdout)).toMatchObject({ top: repo, ready: false });
    await gitCommand(repo, 'setup', '--yes');
    const after = await gitCommand(repo, 'status', '--json');
    expect(after.exit).toBe(EXIT.done);
    const found: { ready: boolean; rules: unknown[]; drivers: unknown[] } = JSON.parse(
      after.stdout,
    );
    expect(found.ready).toBe(true);
    expect(found.rules.length).toBeGreaterThan(0);
    expect(found.drivers.length).toBeGreaterThan(0);
  });

  it('fails where the hooks cannot run scriv-tools git complete-styles, and says how to fix it', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    vi.mocked(runDriver).mockImplementation(async (_cwd, command) =>
      command.includes('complete-styles')
        ? { ok: false, out: '', err: 'scriv-tools git has no command complete-styles.\n' }
        : { ok: true, out: '', err: '' },
    );
    vi.mocked(gitVersion).mockResolvedValue({ ok: false, out: '', err: 'git: not found' });
    const { stdout, stderr, exit } = await gitCommand(repo, 'status');
    expect(exit).toBe(EXIT.difference);
    expect(stdout).toContain(
      'Hooks: scriv-tools git complete-styles does not run: scriv-tools git has no command complete-styles.\n' +
        '  So a plain git merge goes on with no check of its lists of styles. To fix it, run npm install scriv-tools, then npx scriv-tools link.\n',
    );
    expect(stderr).toBe(
      `Hooks: scriv-tools could not read the version of git, so it cannot tell whether git runs a hook from the git config. Git ${HOOKS_SINCE} and newer run them.\n` +
        'Each rule and key is set, but a driver or the hooks do not run. The lines above say how to fix them.\n',
    );
    const { hooks } = JSON.parse((await gitCommand(repo, 'status', '--json')).stdout);
    expect(hooks).toEqual({
      state: 'fails',
      git: '',
      runsHooks: false,
      reason: 'scriv-tools git has no command complete-styles.',
    });
  });

  it('lists what is missing and fails, then all ok once set up', async () => {
    const { repo } = await repoWithTools();
    const before = await gitCommand(repo, 'status');
    expect(before.exit).toBe(EXIT.difference);
    expect(before.stdout).toContain('  absent   *.scrivx merge=scrivx\n');
    expect(before.stdout).toContain(
      `.gitignore rules, for ${repo}:\n  absent   **/*.scriv.*.scriv-tools-writing\n`,
    );
    expect(before.stdout).toContain('Driver: merge.scrivx.driver is not set.\n');
    expect(before.stdout).toContain('Driver: merge.scriv-checksums.driver is not set.\n');
    expect(before.stderr).toBe(
      'The repository is not set up. Run scriv-tools git setup to write what is absent.\n',
    );
    await gitCommand(repo, 'setup', '--yes');
    const after = await gitCommand(repo, 'status');
    expect(after.exit).toBe(EXIT.done);
    expect(after.stdout).not.toContain('absent');
    expect(after.stdout).toContain('  ok       **/*.scriv.*.scriv-tools-writing\n');
    expect(after.stdout).not.toContain('layout.json');
    expect(after.stdout).toContain('Driver: scriv-tools version merge-scrivx %O %A %B %P runs.\n');
    expect(after.stdout).toContain(
      'Driver: scriv-tools version merge-checksums %O %A %B %P runs.\n',
    );
    expect(after.stdout).toContain('Hooks: scriv-tools git complete-styles runs.\n');
    expect(after.stdout).not.toContain('runs no hook');
  });
  it('fails a driver that names a command this scriv-tools does not have, and names --replace', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    const stale = 'scriv-tools merge-scrivx %O %A %B %P';
    await setConfig({ fs, dir: repo, path: 'merge.scrivx.driver', value: stale });
    const { stdout, stderr, exit } = await gitCommand(repo, 'status');
    expect(exit).toBe(EXIT.difference);
    expect(stdout).toContain(
      `Driver: ${stale} names a command that this scriv-tools does not have.\n` +
        '  To fix it, run scriv-tools git setup --replace, which sets the driver to a command that this scriv-tools has.\n',
    );
    expect(stdout).not.toContain(`Driver: ${stale} runs.`);
    expect(stderr).toBe(
      'The repository is not set up. Run scriv-tools git setup --replace to write what is absent and replace what differs.\n',
    );
  });

  it('fails a driver line it cannot read as a command and its arguments, and runs nothing', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    const piped = 'scriv-tools version merge-scrivx %O %A %B %P | tee merged.log';
    await setConfig({ fs, dir: repo, path: 'merge.scrivx.driver', value: piped });
    vi.mocked(runDriver).mockClear();
    const { stdout, exit } = await gitCommand(repo, 'status');
    expect(exit).toBe(EXIT.difference);
    expect(stdout).toContain(
      `Driver: ${piped} is a line that scriv-tools cannot read as a command and its arguments, so the check did not run it.\n` +
        '  To fix it, run scriv-tools git setup --replace, which sets the driver to a command that this scriv-tools has.\n',
    );
    expect(vi.mocked(runDriver).mock.calls.map(([, command]) => command)).toEqual([
      expect.stringMatching(/^scriv-tools version merge-checksums /),
      expect.stringMatching(/^scriv-tools version merge-page /),
      expect.stringMatching(/^scriv-tools version merge-styles /),
      expect.stringMatching(/^scriv-tools version textconv /),
      'scriv-tools git complete-styles --help',
    ]);
  });

  it('tells a clone set up before the page driver to run setup, and how to fix its .rtf rule', async () => {
    const { repo } = await repoWithTools();
    await gitCommand(repo, 'setup', '--yes');
    for (const key of ['merge.scriv-page.name', 'merge.scriv-page.driver']) {
      await setConfig({ fs, dir: repo, path: key, value: undefined });
    }
    write(repo, '.gitattributes', attributes(repo).replace('merge=scriv-page', 'merge=binary'));
    const { stdout, stderr, exit } = await gitCommand(repo, 'status');
    expect(exit).toBe(EXIT.difference);
    expect(stdout).toContain(
      '  differs  **/*.scriv/**/*.rtf merge=scriv-page: for a.scriv/Files/Data/a/content.rtf, git gives merge=binary, from line 4 of .gitattributes: **/*.scriv/**/*.rtf merge=binary. The command does not change it.\n',
    );
    expect(stdout).toContain(
      `  absent   merge.scriv-page.driver = scriv-tools version merge-page %O %A %B %P${DRIVER_STOP}\n`,
    );
    expect(stdout).toContain('Driver: merge.scriv-page.driver is not set.\n');
    expect(stderr).toBe(
      'The repository is not set up. Run scriv-tools git setup --replace to write what is absent and replace what differs.\n',
    );
  });

  it('says so outside a git repository', async () => {
    const folder = outsideRepo((await repoWithTools()).repo);
    expect(await gitCommand(folder, 'status')).toEqual({
      stdout: '',
      stderr: `${folder} is in no git repository. Run the command in the repository that you want to set up.\n\nRun scriv-tools git status --help to see its arguments and options.\n`,
      exit: EXIT.failed,
    });
  });
});

describe('scriv-tools git merge', () => {
  it('says so outside a git repository', async () => {
    const folder = outsideRepo((await repoWithTools()).repo);
    expect(await gitCommand(folder, 'merge', 'main')).toEqual({
      stdout: '',
      stderr: 'Not merged: The current folder is not in a git repository.\n',
      exit: EXIT.failed,
    });
  });

  it('merges nothing with --dry-run, and says which commits would come in', async () => {
    const { repo, commit: commitOn } = await setUpRepo();
    await switchTo(repo, 'main');
    await commitOn('main.ts', 'main\n');
    await switchTo(repo, 'work');
    const { stdout, exit } = await gitCommand(repo, 'merge', 'main', '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toMatch(
      /^The merge of main can start\. These commits would come in:\n {2}[0-9a-f]+ .+\nThe command merged nothing, because --dry-run was given\.\n$/,
    );
    const json = await gitCommand(repo, 'merge', 'main', '--dry-run', '--json');
    expect(JSON.parse(json.stdout)).toMatchObject({ outcome: 'would merge', ref: 'main' });
    expect(await gitCommand(repo, 'merge', 'main', '--dry-run', '--quiet')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(gitMerge).not.toHaveBeenCalled();
    await switchTo(repo, 'main');
    expect((await gitCommand(repo, 'merge', 'work', '--dry-run')).stdout).toBe(
      'Already up to date with work.\n',
    );
  });

  it('says when it is already up to date', async () => {
    const { repo } = await setUpRepo();
    expect(await gitCommand(repo, 'merge', 'main')).toEqual({
      stdout: 'Already up to date with main.\n',
      stderr: '',
      exit: EXIT.done,
    });
  });

  it("says when it used the ref's rules, and gives no file count for a merge that changed none", async () => {
    const { repo, commit: commitOn } = await repoWithTools();
    await branch({ fs, dir: repo, ref: 'work', checkout: true });
    await commitOn('other.ts', 'other\n');
    await switchTo(repo, 'main');
    await gitCommand(repo, 'setup', '--yes');
    await commitFiles(repo, { '.gitattributes': attributes(repo) }, 'rules');
    await commit({ fs, dir: repo, message: 'nothing', author: TEST_AUTHOR });
    await switchTo(repo, 'work');
    const { stdout, exit } = await gitCommand(repo, 'merge', 'main~1');
    expect(exit).toBe(EXIT.done);
    const lines = stdout.split('\n');
    expect(lines[0]).toBe(
      'Merged main~1 into this branch with no conflicts. The command did not push. These commits came in:',
    );
    expect(lines.at(-2)).toBe(
      'The .gitattributes of this branch does not have the .scriv merge rules, so this merge used the rules of main~1.',
    );
    // An empty commit changes no file, and git's stat says nothing.
    vi.mocked(mergeStat).mockResolvedValue('');
    const empty = await gitCommand(repo, 'merge', 'main');
    expect(empty.exit).toBe(EXIT.done);
    expect(empty.stdout).toMatch(
      /^Merged main into this branch with no conflicts\. The command did not push\. These commits came in:\n {2}[0-9a-f]+ nothing\n$/,
    );
  });

  it('says what git said when the merge fails without a conflict', async () => {
    const { repo } = await setUpRepo();
    const said = 'error: The following untracked working tree files would be overwritten by merge:';
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: said });
    vi.mocked(conflictedFiles).mockResolvedValue([]);
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/^git merge main failed:\n/);
    expect(stderr).toContain('untracked working tree files would be overwritten by merge');
  });

  it('says how to finish or abort a merge whose commit fails', async () => {
    const { repo, commit: commitOn } = await setUpRepo();
    await commitOn('work.ts', 'work\n');
    await switchTo(repo, 'main');
    const tip = await commitFiles(repo, { 'code.ts': 'main\n' });
    await switchTo(repo, 'work');
    // git stops before the commit, and nobody is set to commit it.
    vi.mocked(gitMerge).mockImplementation(async (cwd) => {
      memory.write(join(cwd, '.git', 'MERGE_HEAD'), `${tip}\n`);
      memory.write(join(cwd, '.git', 'MERGE_MSG'), "Merge branch 'main' into work\n");
      return { ok: true, out: '', err: '' };
    });
    for (const variable of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME', 'EMAIL']) {
      vi.stubEnv(variable, undefined);
    }
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toBe(
      "main merged with no conflicts, but the merge commit failed: git has no name and email to commit with. Set git's user.name and user.email, then try again.\n" +
        'The merge stays in progress. Fix what failed, then run git commit to finish the merge. Or run git merge --abort to take the merge back.\n',
    );
  });

  it('lists the conflicts the drivers left without a word, saying nothing there means one did not run', async () => {
    // A driver that failed without a word, so git said nothing.
    const { repo } = await setUpRepo();
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: '' });
    vi.mocked(conflictedFiles).mockResolvedValue([sums]);
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.conflict);
    expect(stderr).toContain(
      `The .scriv merge drivers merged these files. Where both sides changed the same thing, the drivers kept the value of this branch. What they said is below. To take the value of the other branch, make that change in the project with scriv-tools. An import of a page writes its docs.checksum line again. If nothing is below, a driver did not run. scriv-tools git status checks the drivers.\n  ${sums}\nAfter you fix all files`,
    );
  });

  it('says how to set the drivers up when they are not', async () => {
    const { repo } = await repoWithTools();
    await branch({ fs, dir: repo, ref: 'work', checkout: true });
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('Run scriv-tools git setup');
  });

  it('refuses, with what the driver said, when a driver is set but does not run', async () => {
    const { repo } = await setUpRepo();
    await setKey(
      repo,
      'merge.scriv-checksums.driver',
      'node no/such/cli.js merge-checksums %O %A %B',
    );
    vi.mocked(runDriver).mockImplementation(async (_cwd, command) =>
      command.startsWith('node no/such/cli.js')
        ? { ok: false, out: '', err: "Error: Cannot find module '/repo/no/such/cli.js'" }
        : { ok: true, out: '', err: '' },
    );
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/^Not merged: A \.scriv merge driver does not run/);
    expect(stderr).toContain(
      'To fix it, run npm install scriv-tools, then npx scriv-tools link. If a driver runs a different program, run scriv-tools git setup --replace. scriv-tools git status checks the drivers.',
    );
    expect(stderr).not.toContain('release');
    expect(stderr).toContain('  node no/such/cli.js merge-checksums %O %A %B: ');
    expect(stderr).toContain('no/such/cli.js');
  });

  it('refuses when a driver names a command that this scriv-tools does not have', async () => {
    const { repo } = await setUpRepo();
    await setKey(repo, 'merge.scrivx.driver', 'scriv-tools merge-scrivx %O %A %B %P');
    vi.mocked(runDriver).mockResolvedValue({ ok: true, out: '', err: '' });
    vi.mocked(gitMerge).mockClear();
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/^Not merged: A \.scriv merge driver does not run/);
    expect(stderr).toContain(
      '  scriv-tools merge-scrivx %O %A %B %P: this scriv-tools does not have that command.',
    );
    expect(vi.mocked(gitMerge)).not.toHaveBeenCalled();
  });

  it('refuses when it cannot read a driver line as a command and its arguments', async () => {
    const { repo } = await setUpRepo();
    const quoteOpen = "'scriv-tools version merge-scrivx %O %A %B %P";
    await setKey(repo, 'merge.scrivx.driver', quoteOpen);
    vi.mocked(runDriver).mockResolvedValue({ ok: true, out: '', err: '' });
    vi.mocked(gitMerge).mockClear();
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/^Not merged: A \.scriv merge driver does not run/);
    expect(stderr).toContain(
      `  ${quoteOpen}: scriv-tools cannot read this line as a command and its arguments.`,
    );
    expect(vi.mocked(gitMerge)).not.toHaveBeenCalled();
  });

  it('lists the conflicts the drivers left, with what they said', async () => {
    const { repo } = await setUpRepo();
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: `Conflict in ${sums}` });
    vi.mocked(conflictedFiles).mockResolvedValue([sums]);
    const { stderr, exit } = await gitCommand(repo, 'merge', 'main');
    expect(exit).toBe(EXIT.conflict);
    expect(stderr).toMatch(/^The merge stopped with 1 conflicted file\./);
    expect(stderr).not.toContain('Conflicts in .scriv pages');
    expect(stderr).toContain(
      `The .scriv merge drivers merged these files. Where both sides changed the same thing, the drivers kept the value of this branch. What they said is below. To take the value of the other branch, make that change in the project with scriv-tools. An import of a page writes its docs.checksum line again. If nothing is below, a driver did not run. scriv-tools git status checks the drivers.\n  ${sums}\nWhat the merge wrote to stderr:\n  Conflict in ${sums}\n`,
    );
  });

  it('reports a clean merge, and the .scriv page conflicts apart, with how to resolve them', async () => {
    const { repo, commit: commitOn } = await setUpRepo();
    const page = 'Docs.scriv/Files/Data/A/content.rtf';
    await commitOn('other.ts', 'other\n');
    await switchTo(repo, 'main');
    await commitFiles(repo, { [page]: 'main\n', 'code.ts': 'main\n' }, 'changes both');
    await switchTo(repo, 'work');
    const clean = await gitCommand(repo, 'merge', 'main');
    expect(clean.exit).toBe(EXIT.done);
    expect(clean.stdout).toMatch(/^Merged main into this branch with no conflicts\./);
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: '' });
    vi.mocked(conflictedFiles).mockResolvedValue([page, 'code.ts']);
    const conflicted = await gitCommand(repo, 'merge', 'main');
    expect(conflicted.exit).toBe(EXIT.conflict);
    expect(conflicted.stderr.split('\n')).toEqual([
      'The merge stopped with 2 conflicted files. The merge stays in progress for you to finish.',
      'Conflicts in .scriv pages, in Docs.scriv. To fix them, export the pages with scriv-tools, edit the export, and import it. Do not edit them by hand. Do not restore, check out or abort over .scriv content:',
      `  ${page}`,
      'Other conflicts:',
      '  code.ts',
      'After you fix all files, run git add on each file. Then run git commit.',
      '',
    ]);
  });
});

/** A merge in progress on main, which removed a style that page A of theirs uses. */
async function merging() {
  const base = { ...(await list(ASIDE)), ...PLAIN_PAGE };
  const ours = { ...(await list(TERM)), ...PLAIN_PAGE };
  const { repo, commits } = await sides(base, ours, { ...base, ...WITH_ASIDE });
  for (const [file, text] of Object.entries(present(WITH_ASIDE))) {
    write(repo, file, text);
  }
  write(repo, '.git/MERGE_HEAD', `${commits.theirs}\n`);
  vi.mocked(conflictedFiles).mockResolvedValue([]);
  return { repo, ours: ours[LIST]!, theirs: commits.theirs };
}

describe('scriv-tools git complete-styles', () => {
  it('puts the style back and stages the list, which the commit of a merge takes in', async () => {
    const { repo } = await merging();
    expect(await gitCommand(repo, 'complete-styles')).toEqual({
      stdout: '',
      stderr:
        'One side of the merge removed styles that a merged page uses. The command put them back in these lists, and staged the lists:\n' +
        `  ${LIST}\n`,
      exit: EXIT.done,
    });
    expect(names(memory.text(join(repo, LIST)))).toEqual(['Aside', 'Term']);
    // The list has the style now, so the commit that finishes the merge goes on.
    expect(await gitCommand(repo, 'complete-styles')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('fails while two styles share a name, also once the list lacks no style', async () => {
    const { repo, ours } = await merging();
    write(repo, LIST, ours.replace('Name="Term"', 'Name="Aside"'));
    const clash = `${LIST}: Styles: 2 styles have the name "Aside": S-ASIDE and S-TERM. Give each one a name of its own.\n`;
    const rename =
      'The merge is not committed. Give each of those styles a name of its own first, then run git commit.\n';
    const first = await gitCommand(repo, 'complete-styles');
    expect(first.stderr).toContain(clash + rename);
    expect(first.exit).toBe(EXIT.difference);
    // The commit that the stop asks for runs the command again, on the list that it wrote.
    expect(await gitCommand(repo, 'complete-styles')).toEqual({
      stdout: '',
      stderr: clash + rename,
      exit: EXIT.difference,
    });
    write(
      repo,
      LIST,
      memory.text(join(repo, LIST)).replace('Name="Aside" ID="S-TERM"', 'Name="Term" ID="S-TERM"'),
    );
    expect((await gitCommand(repo, 'complete-styles')).exit).toBe(EXIT.done);
  });

  it('has the hook stop the merge where another program writes the project, and lets it finish after', async () => {
    const { repo } = await merging();
    vi.mocked(takeMachineLock).mockResolvedValueOnce({ busy: { pid: 9 } });
    const stopped = await gitCommand(repo, 'complete-styles');
    expect(stopped.exit).toBe(EXIT.difference);
    expect(stopped.stderr).toMatch(
      /^Another program, process 9, writes \S+ now, so nothing was written\. Wait until it is done, then try again\.\nThe merge is not committed\. To finish it after that, run git commit\.\n$/,
    );
    expect(names(memory.text(join(repo, LIST)))).toEqual(['Term']);
    expect((await gitCommand(repo, 'complete-styles')).exit).toBe(EXIT.done);
    expect(names(memory.text(join(repo, LIST)))).toEqual(['Aside', 'Term']);
  });

  it('fails as any command does where something else stops the lock, so the hook lets the merge go on', async () => {
    const { repo } = await merging();
    vi.mocked(takeMachineLock).mockRejectedValueOnce(new Error('no socket'));
    const { exit, stderr } = await gitCommand(repo, 'complete-styles');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('no socket');
  });

  it('fails before git writes the record of the merge, which takes in nothing that it stages', async () => {
    const { repo, theirs } = await merging();
    await fs.promises.unlink(join(repo, '.git/MERGE_HEAD'));
    vi.stubEnv(`GITHEAD_${theirs}`, 'theirs');
    expect(await gitCommand(repo, 'complete-styles')).toEqual({
      stdout: '',
      stderr:
        'One side of the merge removed styles that a merged page uses. The command put them back in these lists, and staged the lists:\n' +
        `  ${LIST}\n` +
        'The merge is not committed. To finish it, run git commit.\n',
      exit: EXIT.difference,
    });
    expect(names(memory.text(join(repo, LIST)))).toEqual(['Aside', 'Term']);
  });

  it('does nothing where no merge is in progress, and fails outside a repository', async () => {
    const { repo } = await repoWithTools();
    expect(await gitCommand(repo, 'complete-styles')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(await gitCommand(outsideRepo(repo), 'complete-styles')).toEqual({
      stdout: '',
      stderr: 'The current folder is not in a git repository.\n',
      exit: EXIT.failed,
    });
  });
});

describe('a repository that git setup can not give the rules', () => {
  it('is refused where its top is a .scriv, by setup and status', async () => {
    const top = join(memory.folder(), 'Notes.scriv');
    memory.mkdir(top);
    await init({ fs, dir: top, defaultBranch: 'main' });
    for (const asked of [['setup', '--yes'], ['status']]) {
      const { stderr, exit } = await gitCommand(top, ...asked);
      expect(exit).toBe(EXIT.failed);
      expect(stderr).toContain('Make the repository in the folder that holds the .scriv.');
    }
  });

  it('keeps a line inside the .scriv, and says to take the attribute out', async () => {
    const repo = await memoryRepo({
      'Notes.scriv/Notes.scrivx': '',
      'Notes.scriv/.gitattributes': '*.rtf merge=union\n',
    });
    const { stdout } = await gitCommand(repo, 'status');
    expect(stdout).toContain(
      'To fix it, take the merge out of line 1 of Notes.scriv/.gitattributes, then run scriv-tools git setup again.',
    );
  });
});
