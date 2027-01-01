import * as fs from 'node:fs';
import { expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import {
  committed,
  compiledNow,
  edit,
  ITEMS,
  parsed,
  scrivTools,
} from '../../test/committed-files.ts';
import { bare } from '../../test/round-trip.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const WORDS = 'Turn off replacement 1 of the Replacements tab.';

/** A project whose replacement keeps a change of its file out, and the ID of the fix that a run names. */
async function withFix() {
  const { dir, output } = await committed(ITEMS, {
    fixture: {
      format: bare,
      compile: ({ projectSettings }) =>
        void (projectSettings.replacements = [{ replace: 'cat', with: 'dog' }]),
    },
  });
  edit(output, 'First words', 'First cat');
  const run = (...options: string[]) =>
    scrivTools('project', 'uncompile', dir, '-o', output, ...options);
  const named = await run('--dry-run');
  expect(named.exit).toBe(EXIT.difference);
  const id = new RegExp(`--fix (?<id>[0-9a-f]+): ${WORDS}`, 'u').exec(named.stdout)!.groups!.id!;
  return { dir, output, run, id };
}

it('names the fix of a setting with its ID, and what it changes', async () => {
  const { dir, run, id } = await withFix();
  const report = await parsed(run('--dry-run', '--json', '--fix', id));
  expect(report).toMatchObject({ report: { settings: [WORDS] } });
  const before = await run('--fix', id, '--dry-run');
  expect(before.stdout).toContain(`A picked fix changes a setting of the compile: ${WORDS}`);
  expect(await compiledNow(dir)).toContain('First words');
});

it('takes the fix of a setting with --fix', async () => {
  const { dir, output, run, id } = await withFix();
  expect((await run('--fix', id)).exit).toBe(EXIT.done);
  expect(await compiledNow(dir)).toBe(fs.readFileSync(output, 'utf8'));
  // The project holds the change now, so a second run before a commit has nothing to do.
  expect(await run()).toEqual({ exit: EXIT.done, stdout: '', stderr: '' });
});
