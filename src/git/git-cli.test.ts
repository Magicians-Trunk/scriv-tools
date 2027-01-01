import { resolve } from 'node:path';
import { runProgram } from '@magicians/git-repository/program';
import type { ProgramRun } from '@magicians/git-repository/program';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  conflictedFiles,
  gitMerge,
  gitVersion,
  mergeStat,
  runDriver,
  stageFile,
} from './git-cli.ts';

vi.mock('@magicians/git-repository/program', () => ({
  runProgram: vi.fn<typeof runProgram>(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

/** What a program that ran gave back. */
const ran = (ok: boolean, out: string, err = ''): ProgramRun => ({ ok, out, err });

/** Answers the next run with `answer`, and gives the program, arguments and options it got. */
function nextRun(answer: ProgramRun) {
  vi.mocked(runProgram).mockResolvedValueOnce(answer);
  return () => vi.mocked(runProgram).mock.calls.at(-1)!;
}

describe('the git CLI', () => {
  it("merges a ref up to its commit, paths as they are, in English, without an outer git's repository", async () => {
    vi.stubEnv('GIT_DIR', '/elsewhere/.git');
    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -i key');
    const call = nextRun(ran(true, 'Merge made.'));
    expect(await gitMerge('/repo', 'main')).toEqual({ ok: true, out: 'Merge made.', err: '' });
    const [program, args, options] = call();
    expect([program, args]).toEqual([
      'git',
      ['-c', 'core.quotePath=false', 'merge', '--no-commit', 'main'],
    ]);
    expect(options).toMatchObject({ cwd: '/repo' });
    expect(options!.env).toMatchObject({ LC_ALL: 'C', GIT_SSH_COMMAND: 'ssh -i key' });
    expect(options!.env).not.toHaveProperty('GIT_DIR');
  });

  it('merges with the rules of the commit it names, and says what git said on a failure', async () => {
    const call = nextRun(ran(false, '', 'CONFLICT'));
    expect(await gitMerge('/repo', 'main', 'main')).toEqual({
      ok: false,
      out: '',
      err: 'CONFLICT',
    });
    expect(call()[1]).toEqual([
      '-c',
      'core.quotePath=false',
      '--attr-source=main',
      'merge',
      '--no-commit',
      'main',
    ]);
  });

  it('lists the conflicted files as they are, by NUL', async () => {
    const call = nextRun(ran(true, 'a.scriv/Prüfung ü.rtf\0code.ts\0'));
    expect(await conflictedFiles('/repo')).toEqual(['a.scriv/Prüfung ü.rtf', 'code.ts']);
    expect(call()[1]).toEqual([
      '-c',
      'core.quotePath=false',
      'diff',
      '--name-only',
      '-z',
      '--diff-filter=U',
    ]);
  });

  it('asks git for its version', async () => {
    const call = nextRun(ran(true, 'git version 2.54.0\n'));
    expect(await gitVersion('/repo')).toEqual(ran(true, 'git version 2.54.0\n'));
    expect(call().slice(0, 2)).toEqual(['git', ['-c', 'core.quotePath=false', '--version']]);
  });

  it('stages a file into the index that GIT_INDEX_FILE names, from the folder of the hook', async () => {
    vi.stubEnv('GIT_INDEX_FILE', '.git/index.lock');
    vi.stubEnv('GIT_DIR', '.git');
    const call = nextRun(ran(true, ''));
    expect(await stageFile('/repo', 'A.scriv/Files/styles.xml')).toEqual(ran(true, ''));
    const [program, args, options] = call();
    expect([program, args]).toEqual([
      'git',
      ['-c', 'core.quotePath=false', 'add', '--', 'A.scriv/Files/styles.xml'],
    ]);
    expect(options).toMatchObject({
      cwd: '/repo',
      env: { GIT_INDEX_FILE: resolve('.git/index.lock') },
    });
    expect(options?.env).not.toHaveProperty('GIT_DIR');
  });

  it("stages a file into the repository's own index where git names none", async () => {
    const call = nextRun(ran(true, ''));
    await stageFile('/repo', 'A.scriv/Files/styles.xml');
    expect(call()[2]?.env).not.toHaveProperty('GIT_INDEX_FILE');
  });

  it("gives a merge's stat since the commit before it", async () => {
    const call = nextRun(ran(true, ' 1 file changed, 1 insertion(+)'));
    expect(await mergeStat('/repo', 'abc')).toBe('1 file changed, 1 insertion(+)');
    expect(call()[1]).toEqual(['-c', 'core.quotePath=false', 'diff', '--shortstat', 'abc', 'HEAD']);
  });

  it("runs a driver's command line in the shell, as git does, with git's environment", async () => {
    vi.stubEnv('GIT_INDEX_FILE', '/elsewhere/index');
    const call = nextRun(ran(false, 'out', 'err'));
    expect(await runDriver('/repo', "scriv-tools version merge-scrivx 'a'")).toEqual({
      ok: false,
      out: 'out',
      err: 'err',
    });
    const [program, args, options] = call();
    expect([program, args]).toEqual(['/bin/sh', ['-c', "scriv-tools version merge-scrivx 'a'"]]);
    expect(options).toMatchObject({ cwd: '/repo', env: { LC_ALL: 'C' } });
    expect(options!.env).not.toHaveProperty('GIT_INDEX_FILE');
  });
});
