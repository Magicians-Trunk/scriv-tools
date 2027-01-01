/** The IDs of what a test's builder makes, which are the same each time that it builds. */
import { derivedIds } from '../src/project/project-ids.ts';
import type { IdSource } from '../src/project/project-ids.ts';

/**
 * IDs derived from a seed, which differ for two things of one kind and name: each takes the count of
 * those before it.
 *
 * @param seed - The project's name.
 */
export function countedIds(seed: string): IdSource {
  const idOf = derivedIds(seed);
  const counts = new Map<string, number>();
  return (of) => {
    const count = (counts.get(of) ?? 0) + 1;
    counts.set(of, count);
    return idOf(`${of} ${count}`);
  };
}
