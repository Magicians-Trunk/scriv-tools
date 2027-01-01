/** The soft wraps of the compiled files, which an uncompile joins on each side of what it compares. */
import { plainFile } from '../compile/plain-file.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { folderReading } from '../markdown/classify-folder.ts';
import { writingOf } from '../markdown/compile-writing.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { wrapsTaken } from '../markdown/taken-wraps.ts';
import type { TakenWraps } from '../markdown/taken-wraps.ts';
import type { BothModels } from './uncompile-models.ts';

/** The project at the last commit, with what its compile wrote. */
export type Compiled = Pick<BothModels, 'committed' | 'written'>;

/** Joins the soft wraps of the compiled files. */
export interface FileWraps {
  /** A text of a file with its wraps joined, but for the line ends that Write wrote. None for none. */
  joined: (file: string, text: string | undefined) => string | undefined;
  /** A text of a file with every soft wrap joined, and the lines, from 1, that join. */
  whole: (file: string, text: string) => TakenWraps;
  /** The same, but for the line ends that Write wrote. */
  own: (file: string, text: string) => TakenWraps;
  /** A file as it is, or none where it is not there. */
  read: (file: string) => Promise<string | undefined>;
  /** The same for another compile of the last commit. */
  by: (compiled: Compiled) => Promise<FileWraps>;
}

/**
 * Joins the wraps of the files by the format of the last commit. It reads each text once, since the
 * uncompile runs again after each pick.
 *
 * @param compiled - The project at the last commit, with what its compile wrote.
 * @param moved - The files that git shows as moved.
 * @param read - Gives a file as it is, or none where it is not there.
 */
export async function fileWraps(
  { committed, written }: Compiled,
  moved: readonly FileMove[],
  read: (file: string) => Promise<string | undefined>,
): Promise<FileWraps> {
  const { reading } = await folderReading(committed, styleRoles(committed.project));
  const held = { reading, writing: await writingOf(committed) };
  const wasAt = new Map(moved.map(({ from, to }) => [to, from]));
  const seen = new Map<string, TakenWraps>();
  const taken = (file: string, text: string, wrote?: string) => {
    const key = JSON.stringify([file, text, wrote]);
    const found = seen.get(key) ?? wrapsTaken(held, file, plainFile(text), wrote);
    seen.set(key, found);
    return found;
  };
  const own = (file: string, text: string) => {
    const wrote = written.get(wasAt.get(file) ?? file);
    return taken(file, text, wrote && plainFile(wrote));
  };
  return {
    joined: (file, text) => {
      const found = text === undefined ? undefined : own(file, text);
      return found?.lines.length ? found.text : text;
    },
    whole: (file, text) => taken(file, text),
    own,
    read,
    by: (compiled) => fileWraps(compiled, moved, read),
  };
}
