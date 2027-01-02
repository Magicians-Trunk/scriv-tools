/**
 * Each item's text as the compile writes it, cut from the real compile's output, for a form to
 * show beside the item's own words. It is reference only: a seal says whether it is still as
 * the compile wrote it. So the code that reads a form back can refuse an item whose compiled text
 * changed.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { prepareCompile, writeMarked } from './compile.ts';
import type { CompileOptions } from './compile.ts';
import type { FormatRequest } from './format-request.ts';
import { filePieces, piecedFile } from './file-pieces.ts';
import { targetFileField } from './target-file.ts';
import type { CompiledPieces } from './file-pieces.ts';
import { sectionImages } from './image-names.ts';
import { sectionLinks } from './section-links.ts';
import { sectionShapes } from './section-shapes.ts';
import type { RepeatedCompile } from './compile-context.ts';
import { isFailedRead } from '../project/held-files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Project } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';

/**
 * What the compile writes for an item: its pieces of the output in order (its section, then any
 * suffix after its subdocuments and its footnotes), with their seal. Or that it writes none.
 */
export type CompiledText =
  | {
      /** The compile writes text for the item. */
      kind: 'text';
      /** Its pieces of the output, in order. */
      pieces: string[];
      /** The seal of the pieces, from `sealOf`. */
      seal: string;
    }
  | {
      /** The compile leaves the item out. */
      kind: 'left out';
    }
  | {
      /** The compile could not run, so its text is not known. */
      kind: 'stopped';
    };

/** The compile's text of every item it writes, by binder ID, or what stopped it. */
export type ItemCompiles =
  | {
      /** Each item's pieces of the output, by binder ID. */
      pieces: Map<string, string[]>;
    }
  | {
      /** Why the compile could not run. */
      stopped: string;
    };

/** The seal of typed data, such as an item's compiled pieces, which changes with any change to it. */
export const sealOf = (data: unknown): string =>
  bytesToHex(sha256(utf8ToBytes(JSON.stringify(data))));

/** The spaces and tabs at the end of each line, which an editor can trim as it saves a file. */
const LINE_END_SPACES = /[ \t]+$/gm;

/** The seal of an item's compiled pieces. It stays where an editor trims the ends of their lines. */
const compiledSeal = (pieces: readonly string[]): string =>
  sealOf(pieces.map((piece) => piece.replace(LINE_END_SPACES, '')));

/** Gives a model the order that its compile runs in. */
export type OrderedModel = (model: ScrivenerModel) => Promise<ScrivenerModel>;

/**
 * Compiles a project once, as `compile` does, with the format and file type named or the one last used, and
 * cuts its output into each item's text. A project with a TargetFile custom field compiles to
 * the files it names, and each item's text comes from the file that holds it. It is
 * reference only, so a format that the CLI cannot read stops only this. Given `items`, it
 * writes only the files that hold them, as `compiledPieces` does.
 *
 * @throws Error When the read of a file in memory fails, as the files give it.
 */
export async function itemCompiles(
  project: Project,
  format?: string | FormatRequest,
  options: CompileOptions = {},
  items?: ReadonlySet<string>,
  ordered?: OrderedModel,
): Promise<ItemCompiles> {
  const compiled = await piecesOrStop(project, format, options, items, ordered);
  return 'stopped' in compiled ? compiled : { pieces: compiled.pieces };
}

/**
 * The pieces and the files of a project's compile, as `itemCompiles` runs it, or what stopped it.
 *
 * @throws Error When the read of a file in memory fails, as the files give it.
 */
export async function piecesOrStop(
  project: Project,
  format?: string | FormatRequest,
  options: CompileOptions = {},
  items?: ReadonlySet<string>,
  ordered?: OrderedModel,
): Promise<CompiledPieces | { stopped: string }> {
  let model: ScrivenerModel;
  try {
    model = await readModel(project, format, options.onWarning);
  } catch (error) {
    if (isFailedRead(error)) {
      throw error;
    }
    return { stopped: error instanceof Error ? error.message : String(error) };
  }
  try {
    return await compiledPieces((await ordered?.(model)) ?? model, options, items);
  } catch (error) {
    if (!(error instanceof UnsupportedError)) {
      throw error;
    }
    return { stopped: error.message };
  }
}

/**
 * Each item's pieces of the project's real compile, by binder ID. A project with a TargetFile
 * custom field compiles to the files it names, unless `options` gives another field, or none, and each item's pieces come from the file that
 * holds it. Given `items`, it writes only the files that hold them, so it can leave out the
 * pieces of other items. Any other project compiles to one file, which holds every item. With
 * `keepsShapers`, it also gives the settings that shaped each piece, as the compile marked them.
 */
export async function compiledPieces(
  model: ScrivenerModel,
  options: CompileOptions & Pick<RepeatedCompile, 'field' | 'keepsShapers'> = {},
  items?: ReadonlySet<string>,
): Promise<CompiledPieces> {
  const field = 'field' in options ? options.field : targetFileField(model.project);
  if (field !== undefined) {
    return await filePieces(model, field, options, items);
  }
  const prepared = await prepareCompile(model, options);
  const written = writeMarked(prepared);
  return {
    pieces: written.sections(),
    files: [piecedFile(written)],
    images: sectionImages(written),
    links: sectionLinks(written),
    ...(options.keepsShapers ? { shapes: sectionShapes(written) } : {}),
    unfiled: new Set(),
  };
}

/** What the compile writes for one item. */
export function compiledText(compiles: ItemCompiles, item: string): CompiledText {
  if ('stopped' in compiles) {
    return { kind: 'stopped' };
  }
  const pieces = compiles.pieces.get(item);
  return pieces ? { kind: 'text', pieces, seal: compiledSeal(pieces) } : { kind: 'left out' };
}

/**
 * Why a form's compiled text for an item stops its read back: it has none, or it is not as the
 * compile wrote it. Nothing when it is as written.
 */
export function compiledChange(compiled: CompiledText | undefined): string | undefined {
  if (!compiled) {
    return 'It has no compiled text: export writes it for every item, and import needs it as written.';
  }
  if (compiled.kind !== 'text' || compiledSeal(compiled.pieces) === compiled.seal) {
    return undefined;
  }
  return "Its compiled text is not as export wrote it. The compiled text is reference only: change the item's own words instead.";
}
