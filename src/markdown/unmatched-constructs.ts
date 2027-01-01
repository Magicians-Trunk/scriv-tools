/** The Markdown of a classified folder that no rule matches and the project has no place for. */
import * as path from 'pathe';
import type { FileReads } from '../project/file-reads.ts';
import type { FolderClassification } from './classify-folder.ts';
import { readMarkdown } from './markdown-files.ts';
import { RAW_REASONS } from './raw-reasons.ts';
import type { RawReason } from './raw-reasons.ts';

/** A construct that no rule matches and the project has no place for. */
export interface UnmatchedConstruct {
  /** The file it is in, by its path from the folder. */
  file: string;
  /** Its kind of Markdown, such as `html`. */
  kind: string;
  /** Its text, as the file holds it. */
  text: string;
  /** Why a project has no place for it. */
  why: RawReason;
  /** The same in words. */
  says: string;
}

/**
 * Each construct of a classification that no rule matches and the project has no place for, with
 * its text and the reason, in file order. It reads only the files that hold one.
 *
 * @param reads - The files that `classifyFolder` read.
 * @param root - The folder that the paths of the classification's files start from.
 * @param classification - The classification.
 * @throws Error When the read of a file fails, as the files give it.
 */
export async function unmatchedConstructs(
  reads: FileReads,
  root: string,
  { files }: FolderClassification,
): Promise<UnmatchedConstruct[]> {
  const unmatched: UnmatchedConstruct[] = [];
  for (const { file, constructs } of files) {
    const raw = constructs.filter(({ style }) => style.by === 'raw');
    if (raw.length > 0) {
      const text = await readMarkdown(reads, path.join(root, file));
      unmatched.push(
        ...raw.map(({ kind, place, why }) => ({
          file,
          kind,
          text: text.slice(place.start, place.end),
          why: why!,
          says: RAW_REASONS[why!],
        })),
      );
    }
  }
  return unmatched;
}
