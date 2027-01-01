import { defineCommand } from '@magicians/command-line/commands';
import { describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from './cli-streams.ts';

/** A promise, and the call that settles it. */
function held(): { promise: Promise<void>; settle: () => void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, settle: () => resolve() };
}

describe('streams', () => {
  it("keeps what a command writes while another runs out of the other's output", async () => {
    const goOn = held();
    const leftWrote = held();
    // A command that a timed-out test left running: it writes once the next test's command runs.
    const left = defineCommand({
      run: async () => {
        process.stdout.write('left out\n');
        await goOn.promise;
        process.stdout.write('left on\n');
        process.stderr.write('left warns\n');
        leftWrote.settle();
      },
    });
    const next = defineCommand({
      run: async () => {
        process.stdout.write('next out\n');
        goOn.settle();
        await leftWrote.promise;
        process.stderr.write('next warns\n');
      },
    });
    const leftRun = streams(left, []);
    expect(await streams(next, [])).toEqual({
      stdout: 'next out\n',
      stderr: 'next warns\n',
      exit: EXIT.done,
    });
    expect(await leftRun).toEqual({
      stdout: 'left out\nleft on\n',
      stderr: 'left warns\n',
      exit: EXIT.done,
    });
  });

  it('puts its stand-ins back when a restore of every mock took them off while a run was open', async () => {
    const goOn = held();
    const left = defineCommand({ run: () => goOn.promise });
    const leftRun = streams(left, []);
    // As a test file's afterEach does, after the test that left the command running.
    vi.restoreAllMocks();
    const next = defineCommand({ run: () => void process.stdout.write('next out\n') });
    expect(await streams(next, [])).toEqual({ stdout: 'next out\n', stderr: '', exit: EXIT.done });
    goOn.settle();
    expect(await leftRun).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it('puts back only the stand-in that a restore took off, while a run was open', async () => {
    const goOn = held();
    const leftRun = streams(defineCommand({ run: () => goOn.promise }), []);
    vi.mocked(process.stderr).write.mockRestore();
    const next = defineCommand({
      run: () => {
        process.stdout.write('next out\n');
        process.stderr.write('next warns\n');
      },
    });
    expect(await streams(next, [])).toEqual({
      stdout: 'next out\n',
      stderr: 'next warns\n',
      exit: EXIT.done,
    });
    goOn.settle();
    expect(await leftRun).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it("keeps each run's exit code its own, when a command left running fails after another run", async () => {
    const goOn = Promise.withResolvers<ExitCode>();
    const leftRun = streams(defineCommand({ run: () => goOn.promise }), []);
    const next = defineCommand({ run: () => EXIT.difference });
    expect((await streams(next, [])).exit).toBe(EXIT.difference);
    goOn.resolve(EXIT.failed);
    expect((await leftRun).exit).toBe(EXIT.failed);
    expect(process.exitCode).toBeUndefined();
  });

  it('gives back the exit code that the command line of a tool gives back', async () => {
    const tool: Tool = {
      name: 'checks',
      description: 'Checks.',
      groups: [
        { title: 'Checks', commands: { check: defineCommand({ run: () => EXIT.conflict }) } },
      ],
      examples: {},
      errors: [],
    };
    expect(await streams(tool, ['check'])).toEqual({ stdout: '', stderr: '', exit: EXIT.conflict });
  });
});
