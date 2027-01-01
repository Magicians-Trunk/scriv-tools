import { describe, expect, it } from 'vite-plus/test';
import { heldCalls } from '../../test/held-calls.ts';
import { ChangedSinceReadError } from './changed-since-read.ts';
import { textBytes } from './files.ts';
import type { FileStep } from './file-step.ts';
import { memoryFiles } from './memory-files.ts';
import { refuseChangedFiles } from './saved-over.ts';

const DIR = '/P.scriv';
const at = (file: string) => `${DIR}/${file}`;
const write = (file: string): FileStep => ({
  kind: 'write',
  file: at(file),
  bytes: textBytes('new'),
});
const remove = (file: string): FileStep => ({ kind: 'remove', file: at(file) });

/** Runs the look of a save whose project read `read`, on a disk that holds `now`. */
async function look(
  read: Record<string, string>,
  now: Record<string, string>,
  steps: FileStep[],
  edited: FileStep[] = [],
  unread: string[] = [],
) {
  const pairs = (files: Record<string, string>) =>
    Object.entries(files).map(([file, text]) => [at(file), textBytes(text)] as const);
  const files = memoryFiles(pairs(read), unread.map(at));
  await refuseChangedFiles(DIR, await heldCalls(pairs(now)), files, steps, edited);
}

describe('the last look of a save at the files that it changes', () => {
  it('passes where each is as the project has it', async () => {
    const steps: FileStep[] = [
      write('a'),
      remove('b'),
      write('new'),
      { kind: 'removeFolder', folder: at('c') },
    ];
    await expect(
      look({ a: '1', b: '2' }, { a: '1', b: '2', other: '3' }, steps),
    ).resolves.toBeUndefined();
  });

  it('names each that changed, went or came', async () => {
    const steps = [write('a'), remove('b'), write('new')];
    const stopped = look({ a: '1', b: '2' }, { a: 'theirs', new: 'theirs' }, steps);
    await expect(stopped).rejects.toThrow(ChangedSinceReadError);
    await expect(stopped).rejects.toThrow('nothing was written: a, b and new.');
  });

  it('has nothing to compare for a file that the project never read, or that a call changed', async () => {
    await expect(
      look({ a: 'edited' }, { a: '1', b: 'x' }, [write('a'), write('b')], [write('a')], ['b']),
    ).resolves.toBeUndefined();
  });

  it('takes the old file for the new one, where only the case of the name changes', async () => {
    await expect(
      look({ 'A.xml': '1' }, { 'A.xml': '1', 'a.xml': '1' }, [remove('A.xml'), write('a.xml')]),
    ).resolves.toBeUndefined();
  });
});
