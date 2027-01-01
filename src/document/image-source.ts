/** Where a compile finds the image files that a project's text names by their paths. */
import * as path from 'pathe';
import type { FileReads } from '../project/file-reads.ts';
import type { Project } from '../project/project.ts';

/**
 * Where the image files are that text names by their paths, for a program whose project in memory
 * is not at its real place. The compile reads the images that the binder holds from the project's
 * own files.
 */
export interface ImageSource {
  /** The folder that a relative path starts from: the one that the project is in. */
  folder: string;
  /** The home folder, where a path that starts with `~` starts from. None leaves such a path out. */
  home?: string | undefined;
  /**
   * The look for an image file, and the read of one. The compile looks for each path that the text
   * names. It reads the images that it writes to files, and those whose size it needs.
   */
  reads: Pick<FileReads, 'stat' | 'readFile'>;
  /** Whether the compile runs only to list these files. It then reads the size of no image. */
  isList?: true;
  /** The files from outside the project that the compile took, as it finds each of them. */
  taken?: ReadonlySet<string>;
}

/** The project whose text names the images, and their source where a program gives one. */
export interface ImageNaming {
  /** The project. */
  project: Pick<Project, 'dir' | 'files'>;
  /** Where its image files are. The project's own files by default. */
  imageSource?: ImageSource | undefined;
}

/** The source of the images that a project's text names: the one given, or its own files. */
export const imageSourceOf = ({ project, imageSource }: ImageNaming): ImageSource =>
  imageSource ?? {
    folder: path.dirname(project.dir),
    home: project.files.home?.(),
    reads: project.files.promises,
  };

/** The home folder, at the start of a path. */
const HOME = '~';

/**
 * The file that a path in the project's text names: `~` is the home folder, and a relative path is
 * from the folder the project is in. It looks at no file.
 *
 * @param input - The project, and where its files are.
 * @param written - The path as written.
 * @returns The path, resolved. None for a path from a home folder that the source does not have.
 */
export function fileAt(input: ImageNaming, written: string): string | undefined {
  return fileFrom(imageSourceOf(input), written);
}

/**
 * The file that a path names, as {@link fileAt} gives it, from the folders themselves.
 *
 * @param from - The folder of a relative path and the home folder, each where there is one.
 * @param written - The path as written.
 * @returns The path, resolved. None for a path from a folder that is not given.
 */
export function fileFrom(
  { folder, home }: { folder?: string | undefined; home?: string | undefined },
  written: string,
): string | undefined {
  if (path.isAbsolute(written)) {
    return path.resolve(written);
  }
  const isHome = written === HOME || written.startsWith(`${HOME}/`);
  const from = isHome ? home : folder;
  return from === undefined
    ? undefined
    : path.resolve(from, isHome ? written.slice(HOME.length + 1) : written);
}
