/**
 * No test reaches the computer it runs on: a run of the real `scutil --get` throws instead of
 * reading the Mac's own names. A test's own stand-in, made in a temporary folder, still runs.
 * The guard from `@magicians/config` stays on, so no test runs git in the repository it runs from.
 * A test can still say what the call gives, as the system's own call is a mock that runs through.
 */
import { tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import { vi } from 'vite-plus/test';
import type { Refusal } from '@magicians/config/vitest/repository-git';

/** The system's own calls that run a program, which wait for what it writes or not. */
type ExecFile = typeof import('node:child_process').execFile;
type ExecFileSync = typeof import('node:child_process').execFileSync;
type Spawn = typeof import('node:child_process').spawn;
type SpawnSync = typeof import('node:child_process').spawnSync;

/** Refuses a run of the real `scutil --get`, which reads this computer's own name. */
const readsNames: Refusal = (program, list) =>
  basename(program) === 'scutil' &&
  list.includes('--get') &&
  !resolve(program).startsWith(resolve(tmpdir()))
    ? `A test tried to read this computer's own name: ${program}`
    : undefined;

vi.mock('node:child_process', async (original) => {
  const { guardedChildProcess } = await import('@magicians/config/vitest/repository-git');
  const guarded = guardedChildProcess(await original<typeof import('node:child_process')>(), [
    readsNames,
  ]);
  return {
    ...guarded,
    execFile: vi.fn<(...args: Parameters<ExecFile>) => ReturnType<ExecFile>>(guarded.execFile),
    execFileSync: vi.fn<(...args: Parameters<ExecFileSync>) => ReturnType<ExecFileSync>>(
      guarded.execFileSync,
    ),
    spawn: vi.fn<(...args: Parameters<Spawn>) => ReturnType<Spawn>>(guarded.spawn),
    spawnSync: vi.fn<(...args: Parameters<SpawnSync>) => ReturnType<SpawnSync>>(guarded.spawnSync),
  };
});
