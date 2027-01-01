/**
 * Runs a CLI command in a test and keeps what it writes, so nothing it says reaches the test
 * output.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { PassThrough } from 'node:stream';
import { runCommand } from 'citty';
import type { CommandDef } from 'citty';
import { expect, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { runOf } from '@magicians/command-line/commands';
import type { ToolCommand } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { runCommandLine } from '@magicians/command-line/run';
import type { Tool } from '@magicians/command-line/tool';

/** What a command wrote to stdout and to stderr. */
interface Streams {
  stdout: string;
  stderr: string;
}

/** What a run of a command wrote, and the exit code that it gave back. */
export interface Ran extends Streams {
  exit: ExitCode;
}

/** The output of the run of `streams` that each write is made in. */
const ownRun = new AsyncLocalStorage<Streams>();

/** The runs of `streams` that have not ended, one of them left running by a test that timed out. */
const runsOpen = new Set<Streams>();

/** A chunk a stream's `write` takes. */
type Chunk = string | Uint8Array;

/** The streams' own `write`, as they were before any stand-in. */
const ownWrite: Record<keyof Streams, (chunk: Chunk) => boolean> = {
  stdout: process.stdout.write.bind(process.stdout),
  stderr: process.stderr.write.bind(process.stderr),
};

/** The stand-in on each stream's `write`, while a run is open. */
const held: Partial<Record<keyof Streams, MockInstance>> = {};

/** Where a write goes: the output of the run it is made in, or, outside every run, the stream. */
function keep(stream: keyof Streams, chunk: Chunk): boolean {
  const run = ownRun.getStore();
  if (run === undefined) {
    return ownWrite[stream](chunk);
  }
  run[stream] += String(chunk);
  return true;
}

/**
 * Puts the stand-in on each stream's `write` that lacks it: a first run, or a restore of every
 * mock, took it off. Each keeps a write in the output of the run it is made in, so a command that
 * outlives its test, such as one a timeout left running, never writes into the next test's output.
 */
function holdWrites(): void {
  for (const name of ['stdout', 'stderr'] as const) {
    if ((process[name].write as unknown) !== held[name]) {
      held[name] = vi
        .spyOn(process[name], 'write')
        .mockImplementation((chunk: Chunk) => keep(name, chunk));
    }
  }
}

/** Takes the stand-ins off the streams' `write` once no run is open. */
function releaseWrites(): void {
  if (runsOpen.size > 0) {
    return;
  }
  for (const name of ['stdout', 'stderr'] as const) {
    held[name]?.mockRestore();
    delete held[name];
  }
}

/**
 * Runs `command`, which has no subcommands, with `rawArgs` as citty runs it, and gives back the exit
 * code that its `run` gave back. An error goes on to the test.
 */
async function exitOfCommand(command: ToolCommand, rawArgs: string[]): Promise<ExitCode> {
  let exit: ExitCode = EXIT.done;
  const run = runOf(command);
  const keeping: CommandDef = {
    ...command,
    ...(run && {
      run: async (context) => {
        exit = (await run(context)) ?? EXIT.done;
      },
    }),
  };
  await runCommand(keeping, { rawArgs });
  return exit;
}

/**
 * Runs `command`, or a tool's command line, with `rawArgs`. It gives back what the run wrote to
 * stdout and to stderr, and the exit code that the run gave back: only this run's, even while
 * another runs.
 */
export async function streams(command: ToolCommand | Tool, rawArgs: string[]): Promise<Ran> {
  const run: Streams = { stdout: '', stderr: '' };
  holdWrites();
  runsOpen.add(run);
  try {
    const exit = await ownRun.run(run, () =>
      'groups' in command ? runCommandLine(command, rawArgs) : exitOfCommand(command, rawArgs),
    );
    return { ...run, exit };
  } finally {
    runsOpen.delete(run);
    releaseWrites();
  }
}

/**
 * Runs `command` with `rawArgs` given wrong, and gives back what it told on stderr: it wrote
 * nothing to stdout, and its exit code is `exit`, a usage error unless a test says.
 */
export async function told(
  command: ToolCommand | Tool,
  rawArgs: string[],
  exit: ExitCode = EXIT.usage,
): Promise<string> {
  const { stdout, stderr, exit: ended } = await streams(command, rawArgs);
  expect(stdout).toBe('');
  expect(ended).toBe(exit);
  return stderr;
}

/**
 * What a command that could not do as asked told on stderr, when a test runs it its own way
 * through `streams`, as `running`: its exit code is `exit`, a failure unless a test says.
 */
export async function refused(
  running: Promise<Ran>,
  exit: ExitCode = EXIT.failed,
): Promise<string> {
  const { stderr, exit: ended } = await running;
  expect(ended).toBe(exit);
  return stderr;
}

/**
 * Puts a terminal on stdin, for the rest of the test, where the person types `answer` when asked;
 * with no answer, stdin is no terminal, as when a script or an agent runs the command.
 */
export function terminal(answer?: string): void {
  const input = Object.assign(new PassThrough(), { isTTY: answer !== undefined });
  if (answer !== undefined) {
    input.write(`${answer}\n`);
  }
  const withStdin: { readonly stdin: NodeJS.ReadableStream } = process;
  vi.spyOn(withStdin, 'stdin', 'get').mockReturnValue(input);
}
