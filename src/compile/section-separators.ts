/** The separator between two sections. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { CompileFormat } from './compile-format.ts';
import type { PreparedSection } from './section.ts';
import type { FilledSeparator } from './separator-images.ts';
import { NO_FILE } from './file-paths.ts';

/** What the choice of a separator goes by of a section: the kind of its item, and its layout. */
export interface SeparatedSection {
  /** The item. */
  item: Pick<PreparedSection['item'], 'type'>;
  /** Its layout, if it has one. */
  layout?: PreparedSection['layout'];
}

/** Whether a section is a folder's. */
const isFolder = (entry: SeparatedSection) => entry.item.type === 'Folder';

/** The separators of a section: its layout's own, or the format's for its kind. */
const separatorsOf = (entry: SeparatedSection, format: CompileFormat) =>
  entry.layout?.separators ?? (isFolder(entry) ? format.folderSeparators : format.textSeparators);

/** Whether a section writes something. The place of a table of contents writes its list. */
export const writes = ({ text, lateSuffix }: PreparedSection) =>
  text.text !== '' || lateSuffix !== undefined || text.marks.some(ofKind('contents'));

/** Which separator goes between two sections: the one after the first, or one before the second. */
function separatorPlace(
  previous: SeparatedSection,
  entry: SeparatedSection,
  format: CompileFormat,
) {
  if (separatorsOf(previous, format).after !== undefined) {
    return { of: previous, which: 'after' } as const;
  }
  // A layout's own separators go by layout. The format's go by folders and texts.
  const same = entry.layout?.separators
    ? previous.layout?.id === entry.layout.id
    : isFolder(previous) === isFolder(entry);
  return { of: entry, which: same ? 'between' : 'before' } as const;
}

/** The separator between two sections, as the layouts and the format choose it. */
export function chosenSeparator(
  previous: SeparatedSection,
  entry: SeparatedSection,
  format: CompileFormat,
): string {
  const { of, which } = separatorPlace(previous, entry, format);
  const separators = separatorsOf(of, format);
  return which === 'after' ? separators.after! : separators[which];
}

/**
 * A separator with its placeholders filled in: for the section after it, or with its image tags alone.
 *
 * @param typed - The separator, as the format has it.
 * @param next - The section after it.
 * @param format - The format.
 */
export const filledFor = (
  typed: string,
  { separator }: Pick<PreparedSection, 'separator'>,
  format: CompileFormat,
): FilledSeparator | undefined =>
  separator?.typed === typed ? separator.filled : format.filledSeparators?.get(typed);

/**
 * The section that a section's separator goes after: the last one before it in its file that writes
 * something. None for the first of a file, and for one that writes nothing or goes in no file.
 */
export const separatedFrom = (
  before: readonly PreparedSection[],
  entry: PreparedSection,
): PreparedSection | undefined =>
  writes(entry) && entry.file !== NO_FILE
    ? before.findLast((each) => each.file === entry.file && writes(each))
    : undefined;

/** The separator between each two sections of a file that write something, and the section after it. */
export function chosenSeparators(
  entries: readonly PreparedSection[],
  format: CompileFormat,
): { text: string; next: PreparedSection }[] {
  const last = new Map<string | undefined, PreparedSection>();
  return entries.filter(writes).flatMap((next) => {
    const previous = next.file === NO_FILE ? undefined : last.get(next.file);
    last.set(next.file, next);
    return previous ? [{ text: chosenSeparator(previous, next, format), next }] : [];
  });
}
