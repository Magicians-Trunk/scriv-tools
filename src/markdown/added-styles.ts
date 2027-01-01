/** The styles that an ingest adds to the compile format for raw markup and for HTML tags. */
import { CHARACTER } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ClassifiedFile, FolderClassification } from './classify-folder.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { Ingested } from './ingested.ts';
import type { IngestedByRules } from './ingest-by-rules.ts';
import type { TagModel } from './inline-tags.ts';
import { formatsWith, holdsNewCode, needsRawStyle } from './raw-style.ts';
import type { AddedRawStyle } from './raw-style.ts';

/**
 * The files that need a raw markup style that the format lacks. Only the code of an MDX file comes in as
 * new raw markup to a file that an item holds.
 */
export async function needingStyle(
  { files, rawStyle }: FolderClassification,
  held: ReadonlySet<string>,
  writing: CompileWriting,
  { reads, root }: { reads: FileReads; root: string },
): Promise<ClassifiedFile[]> {
  const needing: ClassifiedFile[] = [];
  for (const each of files) {
    if (
      needsRawStyle(each, rawStyle, writing) &&
      (!held.has(each.file) || (await holdsNewCode(reads, root, each)))
    ) {
      needing.push(each);
    }
  }
  return needing;
}

/** The styles that the format gets for raw markup and for tags, and the formats to save with them. */
export function addedStyles(
  { formats = [] }: Pick<Ingested, 'formats'>,
  { rawStyle, format }: { rawStyle: AddedRawStyle | undefined; format: FoundFormat | undefined },
  tags: TagModel,
): Pick<IngestedByRules, 'formats' | 'rawStyle' | 'tagStyle'> {
  const withRaw = rawStyle && format ? formatsWith(formats, format, rawStyle.style) : formats;
  const all =
    tags.added && tags.format
      ? formatsWith(withRaw, tags.format, tags.added.style, CHARACTER)
      : withRaw;
  return {
    ...(rawStyle ? { rawStyle } : {}),
    ...(tags.added ? { tagStyle: tags.added } : {}),
    ...(all.length > 0 ? { formats: all } : {}),
  };
}
