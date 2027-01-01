/**
 * Scrivener's placeholders by name, as the register has them. Scrivener leaves any other `<$name>` as
 * written.
 */
import { isLeftOut, SETTINGS } from './register/register.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { SettingEntry } from './register/setting-entry.ts';

/** A placeholder of the register, by one of its names. */
interface NamedSetting {
  /** Its ID in the register. */
  id: string;
  /** What the register says of it. */
  entry: SettingEntry;
  /** Whether a name, in small letters, is this one. */
  is: (name: string) => boolean;
}

/** The test of a name in the register, where `#` stands for a number and `*` for any text. */
function nameTest(written: string): NamedSetting['is'] {
  if (!/[#*]/.test(written)) {
    return (name) => name === written;
  }
  const pattern = written.replaceAll('#', String.raw`\d+`).replaceAll('*', '.*');
  const whole = new RegExp(`^${pattern}$`);
  return (name) => whole.test(name);
}

/** Each name of a placeholder in the register. */
const NAMED: NamedSetting[] = [...SETTINGS].flatMap(([id, entry]) =>
  (entry.placeholders ?? []).map((written) => ({ id, entry, is: nameTest(written) })),
);

/** The placeholders that the compile leaves as written, and warns of. */
const LEFT_AS_WRITTEN: ReadonlySet<string> = new Set<LeftOutId>([
  'footnotes-comments/endnotes-marker',
]);

/** The placeholder of a name, in any case, as the register has it. */
const namedSetting = (name: string): NamedSetting | undefined =>
  NAMED.find(({ is }) => is(name.toLowerCase()));

/**
 * Whether a placeholder is one Scrivener documents that means something in MultiMarkdown, so one
 * the library should evaluate. Scrivener leaves anything else as written.
 */
export function isDocumented(name: string): boolean {
  const found = namedSetting(name);
  return (
    found !== undefined && found.entry.state.is !== 'no effect' && !LEFT_AS_WRITTEN.has(found.id)
  );
}

/**
 * The setting that the compile goes on without where it leaves a placeholder as written.
 *
 * @param name - The placeholder's name.
 * @returns The setting, or nothing for a name that has no effect in MultiMarkdown.
 */
export const leftAsWrittenSetting = (name: string): LeftOutId | undefined =>
  [namedSetting(name)?.id ?? ''].filter(isLeftOut).find((id) => LEFT_AS_WRITTEN.has(id));
