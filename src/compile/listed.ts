/**
 * A list of names as a sentence holds them, such as `"A", "B" and 2 more`.
 *
 * @param names - The names, or the first of them.
 * @param named - The most that it names, before it counts the rest.
 * @param total - How many there are.
 * @returns The list. Empty when there are no names.
 */
export function listed(names: readonly string[], named: number, total = names.length): string {
  const shown = names.slice(0, named);
  const rest = total - shown.length;
  const parts = rest > 0 ? [...shown, `${rest} more`] : shown;
  const last = parts.at(-1) ?? '';
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${last}` : last;
}
