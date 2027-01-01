/** The files a compile writes at a path, and how what git has staged for them differs. */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { firstDifference } from '../compare/text-compare.ts';
import { compileWithImages } from './compile.ts';
import type { CompiledWithImages, CompileOptions } from './compile.ts';
import { caseClashes, caseClashReason } from './case-clashes.ts';
import { compileFiles } from './compile-files.ts';
import { refuseOutsideFiles, refuseOutsideImages } from './outside-output.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** A file a compile writes: its text, or an image's bytes. */
export interface CompileOutput {
  /** The file's path. */
  file: string;
  /** What the file holds: text for a compiled file, bytes for an image. */
  content: string | Uint8Array;
}

/** The files that a compile writes at a path. */
export interface CompileOutputs {
  /** Every file the compile writes, images included. */
  files: CompileOutput[];
  /** With a custom field, the items it gives no value, which no file holds. */
  unnamed: BinderItem[];
}

/** A compiled text's file, and its images beside it. */
function outputs(file: string, { text, images }: CompiledWithImages) {
  const beside = images.map((image) => ({
    file: path.join(path.dirname(file), image.file),
    content: image.bytes,
  }));
  return [{ file, content: text }, ...beside];
}

/**
 * The files a compile writes to `output`, its images beside it. With a custom field, `output` is
 * a folder, and each value of the field is the path of a file under it. The items with no value
 * are in no file. It refuses names that a disk can take for one file, such as two that differ only by
 * letter case, and a file or an image outside the folder, such as `../notes.md`.
 *
 * @throws Error Which names clash, or which files or images are outside the folder.
 */
export async function compileOutputs(
  model: ScrivenerModel,
  output: string,
  options: CompileOptions & { field?: string | undefined } = {},
): Promise<CompileOutputs> {
  const { field } = options;
  if (field === undefined) {
    const compiled = await compileWithImages(model, options);
    refuseOutsideImages(path.basename(output), compiled);
    return { files: outputs(output, compiled), unnamed: [] };
  }
  const { files, unnamed } = await compileFiles(model, field, options);
  await refuseOutsideFiles(files, model.documents.promises);
  files.forEach((file) => refuseOutsideImages(file.name, file));
  const clashes = caseClashes(files);
  if (clashes.length > 0) {
    throw new Error(await caseClashReason(clashes, model.documents.promises));
  }
  return {
    files: files.flatMap((file) => outputs(path.join(output, file.name), file)),
    unnamed,
  };
}

/** A line as a difference shows it, with its spaces plain to see. */
const shownLine = (line: string | undefined) =>
  line === undefined ? 'no such line' : JSON.stringify(line);

/** How the bytes git has staged for a file differ from what a compile would write to it. */
export function outputDifference(
  { file, content }: CompileOutput,
  held: Uint8Array,
): string | undefined {
  if (typeof content !== 'string') {
    const same = held.length === content.length && held.every((byte, at) => byte === content[at]);
    return same ? undefined : `${file} is not the compile's image.`;
  }
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(held);
  const difference = firstDifference(text, content);
  if (!difference) {
    return undefined;
  }
  const { line, was, now } = difference;
  return (
    `${file} differs from the compile at line ${line}:\n` +
    `  staged:  ${shownLine(was)}\n  compile: ${shownLine(now)}`
  );
}
