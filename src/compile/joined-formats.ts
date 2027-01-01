/** The compile formats that more than one read of a project's files gave styles to. */
import type { FoundFormat } from './compile-format.ts';

/**
 * Adds to a format the styles that another read of it took from a later file, each in its place: each
 * file's ingest reads the format as the project's files hold it, with no style of the files before.
 */
function addStyles({ model: held }: FoundFormat, { model: later }: FoundFormat): void {
  const styles = held.styles!;
  const names = new Set(styles.map(({ name }) => name));
  for (const [at, style] of later.styles!.entries()) {
    if (!names.has(style.name)) {
      styles.splice(at, 0, style);
    }
  }
}

/**
 * The formats that two or more reads of the project's files gave styles to, each format once, with
 * the styles of each read.
 */
export function joinedFormats(formats: readonly FoundFormat[]): FoundFormat[] {
  const joined = new Map<string, FoundFormat>();
  for (const format of formats) {
    const held = joined.get(format.file);
    if (held) {
      addStyles(held, format);
    } else {
      joined.set(format.file, format);
    }
  }
  return [...joined.values()];
}
