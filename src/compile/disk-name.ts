/**
 * A file's name as a disk can compare it, for a check that no two files of a compile land in one place.
 * macOS takes two names for one where they differ only by letter case, such as `Straße` and `STRASSE`,
 * or by the form of an accented letter: one character, or a letter with the accent after it.
 *
 * @param name - The name, or the path.
 * @returns What each name that a disk can take for the same file gives.
 */
export const diskName = (name: string): string =>
  name.normalize('NFC').toLowerCase().toUpperCase().toLowerCase().normalize('NFC');
