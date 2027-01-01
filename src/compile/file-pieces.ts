/** What a compile writes, cut into the pieces of each item, with each file whole beside them. */
import type { BoundText } from '../rtf/bound-text.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { CompileOptions } from './compile.ts';
import type { RepeatedCompile } from './compile-context.ts';
import { filesCompile } from './compile-files.ts';
import { sectionImages } from './image-names.ts';
import type { PieceImage } from './image-names.ts';
import { sectionLinks } from './section-links.ts';
import type { SectionLinks } from './section-links.ts';
import { sectionShapes } from './section-shapes.ts';
import type { SectionShapes } from './section-shapes.ts';

/** A file of a compile, whole, and where the text of each item starts in it. */
export interface PiecedFile {
  /** The file's path. None in a compile to one file. */
  name?: string;
  /** The file's text, as the compile writes it. */
  text: string;
  /** Where each piece starts, with the binder ID of its item, in the order of the text. */
  starts: {
    /** The binder ID of the item that the piece is of. */
    item: string;
    /** Where the piece starts in the text. */
    start: number;
  }[];
}

/** A written file, whole, with where each item's pieces start in it. */
export const piecedFile = (marked: BoundText, name?: string): PiecedFile => ({
  ...(name === undefined ? {} : { name }),
  text: marked.text,
  starts: marked.marks
    .filter(ofKind('section'))
    .map(({ item, start }) => ({ item, start }))
    .toSorted((one, other) => one.start - other.start),
});

/** Each item's pieces of a compile, by binder ID, and the items it takes that no file holds. */
export interface CompiledPieces {
  /** Each item's pieces of the file that holds it, by binder ID. */
  pieces: Map<string, string[]>;
  /** The files that hold the pieces, in the order that the compile writes them. */
  files: PiecedFile[];
  /** The images that each item's pieces name, by binder ID. An item with none is not there. */
  images: Map<string, PieceImage[]>;
  /** The address of each item that an item's pieces link to, by the binder IDs of both. */
  links: SectionLinks;
  /** The settings that shaped each item's pieces, in a compile with `keepsShapers`. */
  shapes?: SectionShapes;
  /** The binder IDs of the items the compile takes but writes in no file. */
  unfiled: Set<string>;
}

/**
 * Each item's pieces of a compile to many files, by binder ID: its pieces of the file that holds
 * it, as `BoundText.sections` cuts them. An item that no file holds has none, as the compile
 * writes it nowhere. Given `items`, it writes only the files that hold one of them. Every file is
 * still prepared, so links to the others and the list of pages stay as the whole compile writes
 * them.
 */
export async function filePieces(
  model: ScrivenerModel,
  field: string,
  options: CompileOptions & Pick<RepeatedCompile, 'keepsShapers'> = {},
  items?: ReadonlySet<string>,
): Promise<CompiledPieces> {
  const { named, write, unnamed } = await filesCompile(model, field, options);
  const written = named
    .filter(([, sections]) => !items || sections.some(({ item }) => items.has(item.id)))
    .map(([name, sections]) => ({ name, marked: write(name, sections).marked }));
  return {
    pieces: new Map(written.flatMap(({ marked }) => [...marked.sections()])),
    files: written.map(({ name, marked }) => piecedFile(marked, name)),
    images: new Map(written.flatMap(({ marked }) => [...sectionImages(marked)])),
    links: new Map(written.flatMap(({ marked }) => [...sectionLinks(marked)])),
    ...(options.keepsShapers
      ? { shapes: new Map(written.flatMap(({ marked }) => [...sectionShapes(marked)])) }
      : {}),
    unfiled: new Set(unnamed.map(({ item }) => item.id)),
  };
}
