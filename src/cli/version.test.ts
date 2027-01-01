import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

const runCommand = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => {}));

vi.mock('citty', async (original) => ({
  ...(await original<typeof import('citty')>()),
  runCommand,
}));

const packageFile = path.join(import.meta.dirname, '..', '..', 'package.json');
const { version }: { version: string } = JSON.parse(fs.readFileSync(packageFile, 'utf8'));

/** What `scriv-tools` with these arguments wrote, run as its file runs it. */
async function ran(...rawArgs: string[]) {
  const argv = vi
    .spyOn(process, 'argv', 'get')
    .mockReturnValue(['node', 'scriv-tools', ...rawArgs]);
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    vi.resetModules();
    await import('../cli.ts');
    return out.mock.calls.map(([chunk]) => String(chunk)).join('');
  } finally {
    argv.mockRestore();
    out.mockRestore();
  }
}

afterEach(() => {
  runCommand.mockClear();
  process.exitCode = 0;
});

describe('--version', () => {
  it("prints the package's version, and runs no command", async () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+/u);
    expect(await ran('--version')).toBe(`${version}\n`);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('is an option of scriv-tools alone: a command refuses it', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      expect(await ran('binder', 'show', 'Notes.scriv', '--version')).toBe('');
      expect(String(err.mock.calls[0]?.[0])).toMatch(
        /^scriv-tools binder show has no option --version\./u,
      );
      expect(process.exitCode).toBe(2);
      expect(runCommand).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
    }
  });

  it('is not given by scriv-tools alone, which needs a command: a usage error', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      expect(await ran()).toBe('');
      expect(String(err.mock.calls[0]?.[0])).toMatch(/^scriv-tools needs a command\.\n\n/u);
      expect(process.exitCode).toBe(2);
      expect(runCommand).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
    }
  });
});
