/** The look for linked images in a process of its own, over a process that the test plays. */
import { ChildProcess } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { LOOKS_LIMIT } from '../project/linked-image-there.ts';
import { asksInChild, looksInChild } from './looks-in-child.ts';
import type { RunFile } from './looks-in-child.ts';

/** Starts a process that the test plays: what it was given, and how it ends. */
function played() {
  const child = new ChildProcess();
  const stdin = new PassThrough();
  child.stdin = stdin;
  const stdout = new PassThrough();
  child.stdout = stdout;
  const unref = vi.spyOn(child, 'unref').mockReturnValue();
  const { promise: started, resolve } = Promise.withResolvers<{
    file: string;
    args: string[];
    options: Parameters<RunFile>[2];
    end: Parameters<RunFile>[3];
  }>();
  const run = vi.fn<RunFile>((file, args, options, end) => {
    resolve({ file, args, options, end });
    return child;
  });
  return { run, stdin, stdout, unref, started };
}

/** The ID of the process whose script a test runs here. */
const PID = 4321;

const kill = vi.fn<(pid: number, signal: string) => void>();

/** Runs the process's own script here, over files of which each call answers as `stat` does. */
async function scriptRan(files: readonly string[], stat: (file: string, seen: Seen) => void) {
  const { run, stdin, started } = played();
  const answers = looksInChild(run)(files, signal);
  const { args, end } = await started;
  let written = '';
  const ran: unknown = runInNewContext(args[2]!, {
    require: (name: string) => (name === 'node:fs' ? { stat } : { text }),
    process: { stdin, stdout: { write: (line: string) => (written += line) }, pid: PID, kill },
    setTimeout,
  });
  await ran;
  end(null, written);
  return await answers;
}

/** What a file call tells of its end. */
type Seen = (failed: { code: string } | null) => void;

const { signal } = new AbortController();

describe('looksInChild', () => {
  it('gives the paths to one process of Node.js, which names each file that is not there', async () => {
    const { run, stdin, unref, started } = played();
    const answers = looksInChild(run)(['/a "1".png', '/b.png', '/c.png'], signal);
    const { file, args, options, end } = await started;
    // The process goes on a little longer than the save waits for it.
    expect(JSON.parse(await text(stdin))).toEqual({
      files: ['/a "1".png', '/b.png', '/c.png'],
      time: LOOKS_LIMIT + 1000,
    });
    end(null, '2\n0\n');
    expect(await answers).toEqual([false, true, false]);
    expect(file).toBe(process.execPath);
    expect(args.slice(0, 2)).toEqual(['--input-type=commonjs', '--eval']);
    expect(options.signal).toBe(signal);
    expect(run).toHaveBeenCalledOnce();
    // The command ends though the process does not.
    expect(unref).toHaveBeenCalledOnce();
  });

  it.each([
    ['could not start', '', [true, true]],
    ['stopped after some answers', '1\n', [true, false]],
    ['stopped inside an answer', '1\n0', [true, false]],
  ])('counts each file with no answer as there, where the process %s', async (_, output, there) => {
    const { run, stdin, started } = played();
    const answers = looksInChild(run)(['/a.png', '/b.png'], signal);
    const { end } = await started;
    stdin.emit('error', new Error('write EPIPE'));
    end(new Error('stopped'), output);
    expect(await answers).toEqual(there);
    expect(stdin.destroyed).toBe(true);
  });

  it('names each file that is not there, and no file that it cannot look at', async () => {
    const codes: Record<string, string | undefined> = {
      '/gone.png': 'ENOENT',
      '/file/gone.png': 'ENOTDIR',
      '/locked.png': 'EACCES',
    };
    const files = ['/here.png', '/gone.png', '/file/gone.png', '/locked.png'];
    const answers = await scriptRan(files, (file, seen) => {
      const code = codes[file];
      seen(code === undefined ? null : { code });
    });
    expect(answers).toEqual([true, false, false, true]);
  });

  it('looks at the other files, where Node.js takes no path like one of them', async () => {
    const answers = await scriptRan(['/a\0.png', '/gone.png'], (file, seen) => {
      if (file.includes('\0')) {
        throw new TypeError('The path has a null byte.');
      }
      seen({ code: 'ENOENT' });
    });
    expect(answers).toEqual([true, false]);
  });

  it('gives no answer for a file whose look never ends', async () => {
    const answers = await scriptRan(['/held.png', '/gone.png'], (file, seen) => {
      if (file === '/gone.png') {
        seen({ code: 'ENOENT' });
      }
    });
    expect(answers).toEqual([true, false]);
  });

  it('counts each file as there, where the system has no handle left for a process', async () => {
    const child = new ChildProcess();
    child.stdin = null;
    vi.spyOn(child, 'unref').mockReturnValue();
    const run = vi.fn<RunFile>((_file, _args, _options, end) => {
      process.nextTick(end, new Error('spawn EMFILE'), '');
      return child;
    });
    expect(await looksInChild(run)(['/a.png'], signal)).toEqual([true]);
  });

  it('counts each file as there, where the start throws', async () => {
    const run = vi.fn<RunFile>(() => {
      throw new Error('spawn E2BIG');
    });
    expect(await looksInChild(run)(['/a.png', '/b.png'], signal)).toEqual([true, true]);
  });
});

/** The time that each disk has to answer, in milliseconds. */
const LIMIT = 1000;

/** Asks the disks of three files, and stops the process as the system does. */
async function asking() {
  const { run, stdin, stdout, unref, started } = played();
  const silent = asksInChild(run)(['/a.png', '/b.png', '/c.png'], LIMIT);
  const { options, end } = await started;
  let output = '';
  options.signal.addEventListener('abort', () => end(new Error('stopped'), output));
  /** Prints the answer of one more disk, after some time. */
  async function answer(after: number) {
    await vi.advanceTimersByTimeAsync(after);
    output += '\n';
    stdout.write('\n');
    await vi.advanceTimersByTimeAsync(0);
  }
  return { silent, answer, stdin, unref, end: () => end(null, output) };
}

/** Runs the process's own script here, over files of which each open answers as `open` does. */
async function scriptAsks(files: string[], open: (file: string) => Promise<object>) {
  const { run, stdin, started } = played();
  void asksInChild(run)(files, LIMIT);
  const { args } = await started;
  const printed: string[] = [];
  runInNewContext(args[2]!, {
    require: (name: string) => (name === 'node:fs/promises' ? { open } : { text }),
    process: { stdin, stdout: { write: (line: string) => printed.push(line) }, pid: PID, kill },
    Buffer,
    setTimeout,
  });
  return printed;
}

describe('asksInChild', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives the paths to one process, and names no file where each disk answers in its time', async () => {
    const { silent, answer, stdin, unref, end } = await asking();
    expect(JSON.parse(await text(stdin))).toEqual({
      files: ['/a.png', '/b.png', '/c.png'],
      time: LIMIT + 1000,
    });
    await answer(LIMIT - 1);
    await answer(LIMIT - 1);
    await answer(LIMIT - 1);
    end();
    expect(await silent).toBeUndefined();
    // The command ends though the process does not.
    expect(unref).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('names the first file whose disk gives no answer, and stops the process', async () => {
    const { silent, answer } = await asking();
    await answer(LIMIT - 1);
    await vi.advanceTimersByTimeAsync(LIMIT);
    expect(await silent).toBe('/b.png');
  });

  it('names no file where the system has no handle left for a process', async () => {
    const child = new ChildProcess();
    child.stdin = null;
    child.stdout = null;
    vi.spyOn(child, 'unref').mockReturnValue();
    const run = vi.fn<RunFile>((_file, _args, _options, end) => {
      process.nextTick(end, new Error('spawn EMFILE'), '');
      return child;
    });
    expect(await asksInChild(run)(['/a.png'], LIMIT)).toBeUndefined();
  });

  it('names no file where the process can not start', async () => {
    const run = vi.fn<RunFile>(() => {
      throw new Error('spawn EMFILE');
    });
    expect(await asksInChild(run)(['/a.png'], LIMIT)).toBeUndefined();
  });

  it('reads the first byte of one file after another, and takes a failure as an answer', async () => {
    const opened: string[] = [];
    const read = vi.fn<(...given: unknown[]) => Promise<void>>(async () => {});
    const close = vi.fn<() => Promise<void>>(async () => {});
    const isHeld = Promise.withResolvers<void>();
    const printed = await scriptAsks(
      ['/a.png', '/gone.png', '/held.png', '/never.png'],
      async (file) => {
        opened.push(file);
        if (file === '/gone.png') {
          throw new Error('ENOENT');
        }
        if (file === '/held.png') {
          isHeld.resolve();
          await new Promise(() => {});
        }
        return { read, close };
      },
    );
    await isHeld.promise;
    expect(opened).toEqual(['/a.png', '/gone.png', '/held.png']);
    expect(printed).toEqual(['\n', '\n']);
    expect(read).toHaveBeenCalledExactlyOnceWith(Buffer.alloc(1), 0, 1, 0);
    expect(close).toHaveBeenCalledOnce();
  });

  it('ends its process by itself, once a disk gave no answer in its time and no command stopped it', async () => {
    kill.mockClear();
    const first = Promise.withResolvers<object>();
    const isHeld = Promise.withResolvers<void>();
    const slow = { read: async () => {}, close: async () => {} };
    const printed = await scriptAsks(['/slow.png', '/held.png'], async (file) => {
      if (file === '/slow.png') {
        return await first.promise;
      }
      isHeld.resolve();
      return await new Promise(() => {});
    });
    await vi.advanceTimersByTimeAsync(LIMIT);
    first.resolve(slow);
    await isHeld.promise;
    expect(printed).toEqual(['\n']);
    // Each file has the whole time, and a second more than the command waits.
    await vi.advanceTimersByTimeAsync(LIMIT + 999);
    expect(kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(kill).toHaveBeenCalledExactlyOnceWith(PID, 'SIGKILL');
  });
});
