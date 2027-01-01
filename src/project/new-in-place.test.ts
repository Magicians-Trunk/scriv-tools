import { expect, it, vi } from 'vite-plus/test';
import { heldCalls } from '../../test/held-calls.ts';
import { AlreadyThereError } from './already-there.ts';
import { textBytes } from './files.ts';
import { writeInPlace } from './new-project.ts';

it('writes no new project over one that came meanwhile', async () => {
  const files = await heldCalls([['/a/New.scriv/New.scrivx', textBytes('theirs')]]);
  const write = vi.fn<() => Promise<void>>(async () => {});
  await expect(writeInPlace('/a/New.scriv', files, write)).rejects.toThrow(AlreadyThereError);
  expect(write).not.toHaveBeenCalled();
  await writeInPlace('/a/Other.scriv', files, write);
  expect(write).toHaveBeenCalledTimes(1);
});
