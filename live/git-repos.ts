/**
 * Throwaway git repositories for the live checks, with the real git: an origin, and a clone of it
 * on a branch, in a temporary folder, with a `scriv-tools` on PATH that runs this package's own
 * CLI. No test reads them (see `vitest.live.config.ts`).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { checkFolder, ENDS_IN_TIME } from '@magicians/config/vitest/live-check';
import { vi } from 'vite-plus/test';

/** The mode of a script that anyone may run, and only its owner may change. */
const EXECUTABLE = 0o755;

/**
 * Runs git in `cwd`, as a test sets things up, with a test identity. Gives what git wrote to
 * stdout, and throws `Command failed` when git fails.
 */
export function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { ...ENDS_IN_TIME, cwd, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } },
  );
  if (ran.status !== 0) {
    throw new Error(`Command failed: git ${args.join(' ')}\n${ran.stderr}`);
  }
  return ran.stdout.trim();
}

/** Writes `text` to `file` under `where`, and makes its folders. */
function write(where: string, file: string, text: string): void {
  mkdirSync(dirname(join(where, file)), { recursive: true });
  writeFileSync(join(where, file), text);
}

/**
 * The arguments Node runs this package's CLI with, waiting for the disk no more than a test does
 * (see `cli-no-disk-waits.ts`).
 */
const thisCliArguments: readonly string[] = [
  '--import',
  resolve(import.meta.dirname, '..', 'test', 'cli-no-disk-waits.ts'),
  resolve(import.meta.dirname, '..', 'src', 'cli.ts'),
];

/** The script of a `scriv-tools` that runs this package's CLI. */
const thisCli = `exec ${[process.execPath, ...thisCliArguments].map((part) => `"${part}"`).join(' ')} "$@"`;

/**
 * The script of a `scriv-tools` that runs this package's CLI, except that its merge commands
 * merge three of the same file at once, leaving it as it is, as the CLI's do. Checking a driver
 * runs it on three of the same file, and the CLI takes a fifth of a second to start on a quiet
 * machine, and over half a second on a busy one.
 */
export const thisCliOnChanges = `cmp -s "$3" "$4" && cmp -s "$4" "$5" && exit 0; ${thisCli}`;

/**
 * Puts a folder first on PATH, for the rest of the test, holding a `scriv-tools` that runs
 * `script`: this package's CLI if none is given. Gives back the folder.
 */
export function scrivToolsOnPath(scratch: string, script = thisCli): string {
  const bin = join(scratch, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'scriv-tools'), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, 'scriv-tools'), EXECUTABLE);
  vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`);
  return bin;
}

/** A throwaway clone, in `scratch`, with a way to commit on it. */
export interface Cloned {
  scratch: string;
  repo: string;
  /** Commits `text` to `file` on the branch checked out. */
  commit: (file: string, text: string) => void;
}

/** The clone in `scratch`, with a way to commit on it. */
function cloned(scratch: string): Cloned {
  const repo = join(scratch, 'repo');
  const commit = (file: string, text: string) => {
    write(repo, file, text);
    git(repo, 'add', file);
    git(repo, 'commit', '-m', `changes ${file}`);
  };
  return { scratch, repo, commit };
}

/**
 * The local git config of each test clone: a test identity, and no wait for the disk or for git's
 * upkeep, as no test waits for the disk (see `no-disk-waits.ts`). A commit takes a third less.
 */
const TEST_GIT_CONFIG: Readonly<Record<string, string>> = {
  'user.name': 'Test',
  'user.email': 'test@example.com',
  'core.fsync': 'none',
  'gc.auto': '0',
  'maintenance.auto': 'false',
};

/**
 * A clone of a throwaway origin whose main has `files`, on main, with its identity and `config`
 * set in its local git config as it is cloned. Neither takes git's template, whose sample hooks
 * no check needs.
 */
export function cloneRepo(
  files: Record<string, string> = { 'code.ts': 'one\n' },
  config: Readonly<Record<string, string>> = {},
): Cloned {
  const made = cloned(checkFolder('scriv-git-'));
  const origin = join(made.scratch, 'origin.git');
  const settings = { ...TEST_GIT_CONFIG, ...config };
  git(made.scratch, 'init', '--bare', '--template=', '-b', 'main', origin);
  git(
    made.scratch,
    'clone',
    '--template=',
    ...Object.entries(settings).map(([key, value]) => `--config=${key}=${value}`),
    origin,
    made.repo,
  );
  for (const [file, text] of Object.entries(files)) {
    write(made.repo, file, text);
  }
  git(made.repo, 'add', '.');
  git(made.repo, 'commit', '-m', 'one');
  git(made.repo, 'push', 'origin', 'main');
  return made;
}
