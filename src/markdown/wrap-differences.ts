/** The files that differ from the compile of a project only in where their lines wrap. */
import { plainFile } from '../compile/plain-file.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { folderReading } from './classify-folder.ts';
import { writingOf } from './compile-writing.ts';
import { styleRoles } from './style-mapping.ts';
import { linesWrapped, wrapsTaken, wrapWords } from './taken-wraps.ts';

/** A file, with its text and the text that the project compiles to it. */
export interface ComparedText {
  /** The file's path, as the caller names it. */
  file: string;
  /** The text that the file holds. */
  text: string;
  /** The text that the project compiles to it. */
  compiled: string;
}

/** What to say of a file that has no wrap of its own, and that a tool after Write wraps. */
const TOOL_WRAPS = 'The lines of the compile wrap at other places.';

/**
 * What differs in each file that has the text of the compile, but for where its lines wrap. A soft
 * wrap means the same as the space in its place, so such a file is as the project compiles it.
 *
 * @param model - The project, which gives the compile format that reads the files.
 * @param texts - The files that differ from the compile.
 * @returns What to say of each such file, by its path, in the words of an ingest. A file that differs
 *   in more than its wraps is not there.
 * @example
 * ```ts
 * const wraps = await wrapDifferences(model, [{ file: 'a.md', text: 'One\ntwo.', compiled: 'One two.' }]);
 * ```
 */
export async function wrapDifferences(
  model: ScrivenerModel,
  texts: readonly ComparedText[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (texts.length === 0) {
    return found;
  }
  const { reading } = await folderReading(model, styleRoles(model.project));
  const held = { reading, writing: await writingOf(model) };
  for (const { file, text, compiled } of texts) {
    const [now, written] = [
      wrapsTaken(held, file, plainFile(text)),
      wrapsTaken(held, file, plainFile(compiled)),
    ];
    if (now.text === written.text) {
      found.set(file, wrapWords(linesWrapped(now, written))[0] ?? TOOL_WRAPS);
    }
  }
  return found;
}
