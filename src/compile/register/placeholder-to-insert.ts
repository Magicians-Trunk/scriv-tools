/** The text that puts a placeholder in a document or a setting, read from its name in the register. */
import type { SettingEntry } from './setting-entry.ts';

/** A placeholder to put in a text. */
export interface PlaceholderToInsert {
  /** The placeholder, with nothing where its arguments go. */
  text: string;
  /** Where the cursor goes in it: at its first argument, or after it where it takes none. */
  cursor: number;
}

/** The first placeholder in a name, which can hold another as its argument. */
const PLACEHOLDER = /<\$(?:[^<>]|<\$[^<>]*>)*>/;

/** The words that stand for an argument in the names. */
const ARGUMENT = /NAME|KEYWORD|FIELD|FORMAT|PATH|\.\.\.|(?<=[lL]evel)N|(?<=rst_)X|(?<==)[NWH]/g;

/**
 * The text that puts a placeholder in, by its entry in the register.
 *
 * @param entry - The entry of a placeholder.
 * @returns The text, or none where the entry is about how placeholders work and names none.
 */
export function placeholderToInsert({
  name,
}: Pick<SettingEntry, 'name'>): PlaceholderToInsert | undefined {
  const written = PLACEHOLDER.exec(name)?.[0];
  if (written === undefined) {
    return undefined;
  }
  const at = written.search(ARGUMENT);
  const text = written.replaceAll(ARGUMENT, '');
  return { text, cursor: at === -1 ? text.length : at };
}
