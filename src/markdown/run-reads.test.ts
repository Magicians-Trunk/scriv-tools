import { describe, expect, it } from 'vite-plus/test';
import { inRun, inShortRun, newRound, RunReads } from './run-reads.ts';

/** Reads that keep each text they were asked to read. */
function recorded() {
  const reads = new RunReads<number>();
  const read: string[] = [];
  const lengthOf = (text: string) =>
    reads.of(text, () => {
      read.push(text);
      return text.length;
    });
  return { read, lengthOf };
}

describe('RunReads', () => {
  it('reads a text once in a run, and at each call where none goes on', async () => {
    const { read, lengthOf } = recorded();
    expect([lengthOf('one'), lengthOf('one')]).toEqual([3, 3]);
    expect(read).toEqual(['one', 'one']);
    await inRun(async () => [lengthOf('two'), lengthOf('two')]);
    expect(read.slice(2)).toEqual(['two']);
    lengthOf('two');
    expect(read.slice(2)).toEqual(['two', 'two']);
  });

  it('holds a text for as long as each round asks for it', () => {
    const { read, lengthOf } = recorded();
    inShortRun(() => {
      for (let round = 0; round < 4; round += 1) {
        lengthOf('always');
        if (round === 0) {
          lengthOf('once');
        }
        newRound();
      }
      lengthOf('once');
    });
    expect(read).toEqual(['always', 'once', 'once']);
  });

  it('holds what it read until the last of the runs that go on ends', async () => {
    const { read, lengthOf } = recorded();
    const gate = Promise.withResolvers<void>();
    const long = inRun(async () => {
      lengthOf('one');
      await gate.promise;
      return lengthOf('one');
    });
    await inRun(async () => lengthOf('one'));
    gate.resolve();
    await long;
    expect(read).toEqual(['one']);
    inShortRun(() => lengthOf('one'));
    expect(read).toEqual(['one', 'one']);
  });

  it('lets go of what a run held that failed', async () => {
    const { read, lengthOf } = recorded();
    const failed = inRun(async () => {
      lengthOf('one');
      throw new Error('stopped');
    });
    await expect(failed).rejects.toThrow('stopped');
    inShortRun(() => lengthOf('one'));
    expect(read).toEqual(['one', 'one']);
  });
});
