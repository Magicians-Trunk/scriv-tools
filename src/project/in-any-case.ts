/**
 * Whether two names are one name in any case. On a disk that keeps no case apart, such as a Mac's
 * own disk, two such paths lead to one file. Scrivener takes two such custom field titles as one
 * field.
 *
 * @param one - A name or a path.
 * @param other - Another name or path.
 * @returns True when the two differ in case alone, or not at all.
 */
export const inAnyCase = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
