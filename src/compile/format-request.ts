/** The compile format and the file type that a caller asks for, and those that a project last used. */
import { FILE_TYPES, MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import type { Project } from '../project/project.ts';

/** What a caller asks a compile for. */
export interface FormatRequest {
  /** The format's name, file name or path. None is the format of the last compile. */
  format?: string | undefined;
  /** The file type. By default, the one that `usualFileType` gives. */
  fileType?: FileType | undefined;
  /**
   * Whether to read a format that has a setting on which stops the compile, for what it holds and
   * not to compile with it. By default, the read stops too.
   */
  isStopRead?: boolean;
}

/** A request for a compile format: its name, file name or path alone, or with the file type. */
export const formatRequest = (asked: string | FormatRequest | undefined): FormatRequest =>
  typeof asked === 'string' ? { format: asked } : (asked ?? {});

/**
 * The format that a project last compiled with: to MultiMarkdown, or where it never did, to the current
 * file type of the project.
 *
 * @param project - The project.
 * @param asked - The file type whose last format to give, in place of those.
 * @returns The ID of the format, and the type that it was used for, or none.
 */
export function lastUsedFormat(
  { compileSettings }: Pick<Project, 'compileSettings'>,
  asked?: FileType,
):
  | {
      /** The ID of the format. */
      id: string;
      /** The file type that the format was last used for. */
      type: FileType;
    }
  | undefined {
  if (compileSettings === undefined) {
    return undefined;
  }
  const { lastUsedFormats, currentFileType } = compileSettings;
  const current = FILE_TYPES.filter((type) => type === currentFileType);
  const types: readonly FileType[] = asked === undefined ? [MULTIMARKDOWN, ...current] : [asked];
  for (const type of types) {
    const id = lastUsedFormats[type];
    if (id !== undefined) {
      return { id, type };
    }
  }
  return undefined;
}
