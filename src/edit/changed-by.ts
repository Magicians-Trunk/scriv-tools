/** A record with what a change gives of it in place of its own: a field left out stays. */
export function changedBy<Held extends object>(
  held: Held,
  given: { [Key in keyof Held]?: Held[Key] | undefined },
): Held {
  const changed = { ...held };
  for (const key in given) {
    const value = given[key];
    if (value !== undefined) {
      changed[key] = value;
    }
  }
  return changed;
}
