/** A value as JSON text that reads the same for equal values, whatever the order of their keys. */

/** Whether keys are in `canonical`'s order, by code unit, already. Such an object needs no copy. */
const inOrder = (keys: string[]) => keys.every((key, at) => at === 0 || keys[at - 1]! < key);
const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : 1);

/** A value as JSON with its objects' keys in order, so equal values read the same. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner) && !inOrder(Object.keys(inner))
      ? Object.fromEntries(Object.entries(inner).toSorted(byKey))
      : inner,
  );
}
