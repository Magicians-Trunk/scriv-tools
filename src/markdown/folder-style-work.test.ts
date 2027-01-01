import { expect, it, vi } from 'vite-plus/test';
import { dashCell } from '../document/markdown-style.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { textBytes } from '../project/files.ts';
import { folderStyle } from './folder-style.ts';

vi.mock(import('../document/markdown-style.ts'), { spy: true });

/** How many cells of dash rows the read of a file with this many tables writes. */
async function cellsFor(tables: number): Promise<number> {
  vi.mocked(dashCell).mockClear();
  // Each table has a count of dashes of its own.
  const text = Array.from(
    { length: tables },
    (_, at) => `| A |\n| ${'-'.repeat(at + 3)} |\n| b |\n`,
  ).join('\n');
  await folderStyle(memoryFiles([['/docs/a.md', textBytes(text)]]).promises, '/docs');
  return vi.mocked(dashCell).mock.calls.length;
}

it('reads twice the tables with twice the work', async () => {
  const [few, many] = [await cellsFor(20), await cellsFor(40)];
  expect(many).toBeLessThanOrEqual(2 * few);
});
