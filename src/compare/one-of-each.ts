/**
 * The things a project has one of each of, matched by kind for a merge: the binder's own folders
 * and Scrivener's own collections. The Draft folder of one side is the Draft folder of the other,
 * whatever ID each side gave it.
 */

/**
 * A list with each thing of the given kinds under the ID that ours gives that kind. Each other thing
 * stays as it is.
 *
 * @param side - The list of base or theirs.
 * @param ours - Our list, whose things keep their IDs.
 * @param kinds - The kinds that a project has one of each of.
 * @returns The list, each thing of those kinds under ours' ID.
 */
export function withOurIds<T extends { id: string; type: string }>(
  side: readonly T[],
  ours: readonly T[],
  kinds: ReadonlySet<string>,
): T[] {
  const ids = new Map(ours.filter(({ type }) => kinds.has(type)).map(({ type, id }) => [type, id]));
  return side.map((each) => ({ ...each, id: ids.get(each.type) ?? each.id }));
}
