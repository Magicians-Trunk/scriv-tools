/**
 * The look of a save for the linked images outside the project, and the ask of a compile whether
 * their disks answer, each in one short process of its own. Node.js ends no process while a file
 * call of it waits, such as one to a share that stopped answering. The command's own process makes
 * no call to such a disk, so the command ends once its work ended. Each process also ends itself once
 * its own time is over, as a command that the system stops can't stop it.
 */
import { execFile } from 'node:child_process';
import { NO_FILE } from '../document/compiled-images.ts';
import type { AsksDisks } from '../compile/disk-answers.ts';
import { LOOKS_LIMIT } from '../project/linked-image-there.ts';
import type { LooksOutside } from '../project/linked-image-there.ts';

/**
 * How much longer than the command waits a process goes on before it ends itself, in milliseconds. So
 * the command, while it runs, is the one that stops it.
 */
const AFTER_COMMAND = 1000;

/**
 * The end of a process by its own timer. No timer keeps the process alive. `process.exit` waits for a
 * file call that never ends, and a kill does not.
 */
const ENDS_ITSELF = `
const endsAfter = (time) => setTimeout(() => process.kill(process.pid, 'SIGKILL'), time).unref();
`;

/**
 * What the process runs. It reads the paths from its input, as JSON, and prints the place in them of
 * each file that is not there, on a line of its own. A file that it can't look at counts as there.
 */
const SCRIPT = `${ENDS_ITSELF}
const { stat } = require('node:fs');
const { text } = require('node:stream/consumers');
const none = new Set(${JSON.stringify([...NO_FILE])});
text(process.stdin).then((given) => {
  const { files, time } = JSON.parse(given);
  endsAfter(time);
  for (const [at, file] of files.entries()) {
    try {
      stat(file, (failed) => {
        if (failed && none.has(failed.code)) {
          process.stdout.write(at + '\\n');
        }
      });
    } catch {
      // Node.js takes no path like this one, such as one with a NUL. The others still get a look.
    }
  }
});
`;

/**
 * What the process of a compile runs. It reads the paths from its input, as JSON, and the first byte
 * of one file after another. It prints an empty line for each answer of a disk, also for a failure.
 * Each file has the whole time.
 */
const ASK_SCRIPT = `${ENDS_ITSELF}
const { open } = require('node:fs/promises');
const { text } = require('node:stream/consumers');
async function ask(file) {
  const held = await open(file, 'r');
  await held.read(Buffer.alloc(1), 0, 1, 0).finally(() => held.close());
}
text(process.stdin).then(async (given) => {
  const { files, time } = JSON.parse(given);
  const end = endsAfter(time);
  for (const file of files) {
    await ask(file).catch(() => {});
    end.refresh();
    process.stdout.write('\\n');
  }
});
`;

/** What the command uses of a process that it started, as Node.js's `ChildProcess` has it. */
interface StartedProcess {
  /** The input, or null where the process has none. */
  stdin: {
    on(event: 'error', heard: () => void): unknown;
    end(text: string): unknown;
    destroy(): unknown;
  } | null;
  /** The output, or null where the process has none. */
  stdout: { on(event: 'data', heard: () => void): unknown } | null;
  /** Lets the command end before the process does. */
  unref(): void;
}

/** Starts a process and tells how it ended, as Node.js's `execFile` does. */
export type RunFile = (
  file: string,
  args: string[],
  options: { encoding: 'utf8'; signal: AbortSignal; windowsHide: boolean },
  ended: (failed: Error | null, output: string) => void,
) => StartedProcess;

/** Each whole line of an output. The process can stop inside the last one. */
const linesOf = (output: string) => output.split('\n').slice(0, -1);

/**
 * Runs a script in a process of its own, and gives it paths and its time as its input.
 *
 * @param run - Starts the process.
 * @param script - What it runs.
 * @param files - The paths.
 * @param limit - How long the command waits for an answer, in milliseconds.
 * @param signal - Stops the process.
 * @param heard - Hears of each part of the output as it comes, if given.
 * @returns The output, once the process ended, failed or was stopped. None where it did not start.
 */
const outputOf = (
  run: RunFile,
  script: string,
  files: readonly string[],
  limit: number,
  signal: AbortSignal,
  heard?: () => void,
): Promise<string> =>
  new Promise<string>((resolve) => {
    const child = run(
      process.execPath,
      ['--input-type=commonjs', '--eval', script],
      { encoding: 'utf8', signal, windowsHide: true },
      (_, output) => {
        child.stdin?.destroy();
        resolve(output);
      },
    );
    // A process that a file call holds does not end when it is told to, so the command leaves it.
    child.unref();
    if (heard) {
      child.stdout?.on('data', heard);
    }
    // The callback hears of a process that did not start, or that ended before it read the paths.
    // With no handle left for its input, the process has none.
    child.stdin?.on('error', () => {});
    child.stdin?.end(JSON.stringify({ files, time: limit + AFTER_COMMAND }));
  }).catch(() => '');

/**
 * A look for files in a process of its own. Where the process can't start, fails or is stopped, each
 * file that it did not name counts as there.
 *
 * @param run - Starts the process.
 * @returns The look, which starts one process for each call.
 */
export const looksInChild =
  (run: RunFile = execFile): LooksOutside =>
  async (files, stop) => {
    const gone = new Set(
      linesOf(await outputOf(run, SCRIPT, files, LOOKS_LIMIT, stop)).map(Number),
    );
    return files.map((_file, at) => !gone.has(at));
  };

/**
 * Asks disks for an answer in a process of its own, which reads the first byte of each file. Where
 * the process can't start or fails, each disk counts as one that answers.
 *
 * @param run - Starts the process.
 * @returns The ask, which starts one process for each call.
 */
export const asksInChild =
  (run: RunFile = execFile): AsksDisks =>
  async (files, limit) => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), limit);
    const heard = () => timer.refresh();
    const output = await outputOf(run, ASK_SCRIPT, files, limit, stop.signal, heard);
    clearTimeout(timer);
    return stop.signal.aborted ? files[linesOf(output).length] : undefined;
  };
