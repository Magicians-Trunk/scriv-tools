import { describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { runCli } from './main.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** A project with one item. */
const project = () => fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });

/** What scriv-tools told when writing its output threw `thrown`, as a bug in it would. */
async function bugTold(thrown: unknown) {
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => {
    throw thrown;
  });
  try {
    const exit = await runCli(['item', 'find', project(), 'path:Draft']);
    return {
      stderr: err.mock.calls.map(([chunk]) => String(chunk)).join(''),
      exit,
    };
  } finally {
    err.mockRestore();
    out.mockRestore();
  }
}

/** What follows a bug's stack trace: where to report it. */
const report =
  '\n\nThis is a bug in scriv-tools. Report it at https://github.com/Magicians-Trunk/scriv-tools/issues. Give the command line and the text above in the report.\n';

describe('a bug', () => {
  it('is told with its stack trace and where to report it, and exits 1', async () => {
    const bug = new TypeError('x is not a function');
    const { stderr, exit } = await bugTold(bug);
    expect(stderr).toBe(`${bug.stack}${report}`);
    expect(exit).toBe(EXIT.failed);
  });

  it('is told by its message when it has no stack trace', async () => {
    const bug = new TypeError('x is not a function');
    delete bug.stack;
    expect(await bugTold(bug)).toEqual({
      stderr: `x is not a function${report}`,
      exit: EXIT.failed,
    });
  });

  it('is told as it was thrown when it is no error', async () => {
    expect(await bugTold('thrown as text')).toEqual({
      stderr: `thrown as text${report}`,
      exit: EXIT.failed,
    });
  });
});
