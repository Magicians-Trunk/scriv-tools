/** A call of files in memory that waits until a test lets it go on. */
import type { MemoryFiles } from '../src/project/memory-files.ts';

/** The calls of a save that a test can hold: a read of a file, and a look at whether one is there. */
type Held = 'readFile' | 'stat';

/**
 * Holds each call about a path, or about a path inside it, until `letGo`. `reached` settles as the
 * first one waits. The held call has its answer already, as a slow read gives what it found before
 * a later change.
 */
export function heldCall({ promises }: MemoryFiles, name: Held, at: string) {
  const gate = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  const call: (file: string) => Promise<unknown> = promises[name].bind(promises);
  const waits = async (file: string) => {
    const answer = call(file);
    if (file.startsWith(at)) {
      await Promise.allSettled([answer]);
      reached.resolve();
      await gate.promise;
    }
    return await answer;
  };
  Object.assign(promises, { [name]: waits });
  return { reached: reached.promise, letGo: () => gate.resolve() };
}
