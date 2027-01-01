import { z } from 'zod';
import type { AsksDisks } from './disk-answers.ts';
import { foundAt } from '../document/compiled-images.ts';
import type { CompiledImage } from '../document/compiled-images.ts';
import { imageSourceOf } from '../document/image-source.ts';
import type { FileReads } from '../project/file-reads.ts';
import { isOutside } from '../project/files.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { compileGroupSchema } from './compile-group.ts';
import { noteDefinitions } from './note-definitions.ts';
import type { PreparedNote } from './note-definitions.ts';
import {
  imageBytes,
  imagesIn,
  oneImageEach,
  pictureNames,
  withImageLabels,
} from './image-names.ts';
import { joinedNotes } from './referenced-notes.ts';
import { writeParts } from './write-parts.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileInput } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { markdownStyleSchema } from '../document/markdown-style.ts';
import { inMarkdownStyle } from '../document/styled-marks.ts';
import { Placeholders } from './placeholders.ts';
import { itemText } from './section.ts';
import type { PreparedSection } from './section.ts';
import { inItem, inItemAsync } from './section-entry.ts';
import type { TableOfContents } from './table-of-contents.ts';
import {
  asksForPages,
  contentsChoicesSchema,
  contentsOf,
  headingContents,
  writeContents,
} from './table-of-contents.ts';
import { missingIn, plannedModel, unlistedIn } from './compile-render.ts';
import type { LeftAsWritten } from './compile-render.ts';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import { preparedOf, projectNames } from './compile-evaluate.ts';
import { report, warnOfLeftOutIn, warnOfMissing, warnOfUnlisted } from './compile-warnings.ts';
import { warnOfOutside } from './outside-files.ts';
import { runSteps } from './compile-steps.ts';
import { isLanguage } from '../xml/dates.ts';
import { finishText } from './text-steps.ts';
import type { RepeatedCompile } from './compile-context.ts';

/** Which files of a compile to many files end with the format's Document suffix. */
const suffixFiles = z.enum({
  /** Every file ends with the Document suffix. */
  every: 'every',
  /** Only the last file, in compile order, ends with the Document suffix. */
  last: 'last',
});

/**
 * Which files of a compile to many files end with the format's Document suffix: `every` file, or
 * only the `last` one, in compile order.
 */
export const SUFFIX_FILES = [suffixFiles.enum.every, suffixFiles.enum.last] as const;

/** Which files of a compile to many files end with the Document suffix. See `SUFFIX_FILES`. */
export type SuffixFiles = (typeof SUFFIX_FILES)[number];

/** The schema of a language and region, such as `fr-FR`. */
const languageSchema = z.string().refine(isLanguage, {
  error: 'it takes a language, or a language and a region, such as fr or fr-FR',
});

/**
 * The schema of what a compile takes besides its model. The command line gives the values it can
 * write. The library's callers also give the hooks and the clock.
 */
export const compileOptionsSchema = z.object({
  /**
   * Your name, as Scrivener's Author Information gives it: `<$author>` takes it where the compile
   * metadata names no author.
   */
  author: z.string().optional(),
  /** Your first name, from Author Information: `<$forename>` takes it where the metadata has none. */
  forename: z.string().optional(),
  /** Your last name, from Author Information: `<$surname>` takes it where the metadata has none. */
  surname: z.string().optional(),
  /** When the compile runs, for today's-date placeholders. Defaults to now. */
  now: z.date().optional(),
  /**
   * The language and region of the dates, the times and the number words, such as `fr-FR`. Defaults
   * to the model's, or else to the one that this program runs in, which Node takes from `LANG`. Give one, and every machine writes
   * the same text.
   */
  language: languageSchema.optional(),
  /**
   * Hears that the compile read the clock: a today's-date placeholder, such as `<$longdate>` or
   * `<$date:HH:mm>`, took its value from `now`. A compile that never hears it writes the same
   * text at any time.
   */
  onClockRead: z.custom<() => void>().optional(),
  /**
   * The compile group: the part of the project to compile, as the Compile menu of the Contents tab
   * picks it. Defaults to the Draft folder.
   */
  group: compileGroupSchema.optional(),
  /**
   * The current selection, by the binder IDs of its items, which a contents filter on Documents in
   * Current Selection takes. With none given, such a filter stops the compile. The project's own
   * file holds no selection.
   */
  selection: z.array(z.string()).optional(),
  /**
   * Hears of each `<$…>` the compile leaves as written, as Scrivener does: a placeholder Scrivener
   * does not evaluate, or the end of a style with no style open. An `<$img:…>` that names an image
   * which is not there goes to `onWarning` instead. It also gets the title of the
   * item that the placeholder is in, if any.
   */
  onLeftAsWritten: z.custom<(placeholder: string, title?: string) => void>().optional(),
  /**
   * Hears of each warning the compile gives:
   *
   * - a front or back matter folder inside the Draft folder, whose items compile only as matter;
   * - a compile group with no item, or a contents filter that matches no document of the group;
   * - a line of backticks in a fenced code style, as long as its fence or longer, which ends the
   *   fence early;
   * - an image that the text links to or names, and the compile did not find;
   * - the files from outside the project that the compile took;
   * - a setting or placeholder of Scrivener's that the compile goes on without.
   */
  onWarning: z.custom<(warning: CompileWarning) => void>().optional(),
  /**
   * What `<$toc>` lists, how a list of pages nests, and whether each entry links. The project
   * keeps none of them, so each one left out takes its default: a list of headings, nested by
   * the binder, whose entries link.
   */
  contents: contentsChoicesSchema.partial().optional(),
  /**
   * In a compile to many files, which files end with the format's Document suffix: `every` file,
   * the default, or only the `last` one. A compile to one file ends with it.
   */
  suffixFiles: suffixFiles.optional(),
  /**
   * How the compile writes the marks of lists and the dash row of tables, such as `- ` for each bullet.
   * Defaults to the style of the model's format, or else to Scrivener's own output.
   */
  markdownStyle: markdownStyleSchema.optional(),
  /**
   * Asks the disks of the files outside the project whether they answer, before `takeInImages` reads
   * those files. By default, the file system that the project came from looks at each one.
   */
  asksDisks: z.custom<AsksDisks>().optional(),
  /**
   * Stops the compile on an image or a text file outside the project that its text names, there or
   * not. By default, the compile takes the file, and `onWarning` hears of it.
   */
  refusesOutsideFiles: z.boolean().optional(),
});

/** What a compile takes besides its model. See `compileOptionsSchema`. */
export type CompileOptions = z.infer<typeof compileOptionsSchema>;

/**
 * A compile evaluated but not yet written: the metadata block, each section with its text and
 * suffix, and the footnote definitions, all as text that keeps its marks. `writeCompile` writes
 * it. The caller can change it, but the compile matches Scrivener only as `prepareCompile`
 * gives it.
 */
export interface PreparedCompile {
  /** The compile format that the compile writes in. */
  format: CompileFormat;
  /** The MultiMarkdown metadata block at the top. */
  metadata: BoundText;
  /** Each section, in compile order. */
  sections: PreparedSection[];
  /** The footnote definitions, in the order they number. */
  footnotes: PreparedNote[];
  /** The format's Document suffix, through the replacements and placeholders. */
  suffix: BoundText;
  /** The reference label of each heading that repeats an earlier one, for links to tell apart. */
  labels: Map<string, string>;
  /** The table of contents that `<$toc>` writes. */
  contents: TableOfContents;
  /** Hears of each link that the write finds to lead to no heading of its own, once each. */
  warn: (warning: CompileWarning) => void;
}

/** An image file a compile refers to, with its name and bytes. */
export interface CompiledFileImage {
  /** The image's file name, as the text refers to it. */
  file: string;
  /** The image file's bytes. */
  bytes: Uint8Array;
}

/** Compiles a model to MultiMarkdown, as Scrivener compiles the project it describes. */
export async function compileModel(
  model: ScrivenerModel,
  options: CompileOptions = {},
): Promise<string> {
  return writeCompile(await prepareCompile(model, options));
}

/** A compile's text, and the image files it refers to. */
export interface CompiledWithImages {
  /** The compiled MultiMarkdown. */
  text: string;
  /** The image files it refers to. */
  images: CompiledFileImage[];
}

/** A compile's text and the image files it refers to, each with its name and bytes. */
export async function compileWithImages(
  model: ScrivenerModel,
  options: CompileOptions = {},
): Promise<CompiledWithImages> {
  const prepared = await prepareCompile(model, options);
  const written = writeMarked(prepared);
  return { text: written.text, images: await imageFiles(model, imagesIn(written)) };
}

/**
 * The path of each file outside the project's folder that a compile of `model` reads: each path that
 * a `<$img:…>`, an `<$include:…>` or a linked image names, there or not. A program
 * whose project lives in memory takes these files in first, so the compile finds each one there.
 *
 * @param model - The model to compile.
 * @param options - As the compile takes them.
 * @returns Each path, once, in the order the compile meets it. An included file can name more, which
 *   are here only once the program has taken that file in.
 * @throws Error As `prepareCompile` throws.
 */
export async function imagesRead(
  model: ScrivenerModel,
  options: CompileOptions = {},
): Promise<string[]> {
  const source = imageSourceOf(model);
  const folder = model.project.dir;
  const read = new Set<string>();
  // Each image outside the folder seems there, so the compile names every one that it would read.
  const stat: FileReads['stat'] = async (file) => {
    if (!isOutside(folder, file)) {
      return await source.reads.stat(file);
    }
    read.add(file);
    return { isDirectory: () => false };
  };
  // The list reads no image, only the text of the files that the compile includes. One outside the
  // folder seems empty until the program takes it in.
  const readFile: FileReads['readFile'] = async (file) =>
    (await foundAt(source.reads, file)) ? await source.reads.readFile(file) : new Uint8Array();
  const quiet = {
    ...options,
    onWarning: undefined,
    onLeftAsWritten: undefined,
    onClockRead: undefined,
  };
  await prepareCompile(
    { ...model, imageSource: { ...source, reads: { stat, readFile }, isList: true } },
    quiet,
  );
  return [...read];
}

/** The file of each image once, with its bytes, in order. It reads one file after another. */
export async function imageFiles(
  model: ScrivenerModel,
  images: Iterable<CompiledImage>,
): Promise<CompiledFileImage[]> {
  const read = new Map<string, CompiledFileImage>();
  for (const image of images) {
    const { file } = image;
    if (!read.has(file)) {
      read.set(file, { file, bytes: await imageBytes(model, image) });
    }
  }
  return [...read.values()];
}

/**
 * Evaluates a model's compile, ready to write. It runs the compile's steps in the order that the
 * model is given, or in Scrivener's order, and skips each step that is off. It applies every
 * placeholder, replacement and layout that runs, and writes nothing.
 *
 * @throws Error As `runSteps` throws.
 */
export async function prepareCompile(
  model: ScrivenerModel,
  options: CompileOptions & Pick<RepeatedCompile, 'keepsShapers'> = {},
): Promise<PreparedCompile> {
  const runs = await runSteps(model, options);
  return await preparedOf(runs.at(-1)!.state);
}

/**
 * Writes a prepared compile, once and at the end. It joins the sections with their separators and
 * suffixes, then writes the links, whose headings are final only now, and then trims the text.
 */
export function writeCompile(prepared: PreparedCompile): string {
  return writeMarked(prepared).text;
}

/**
 * A prepared compile, written with the marks that say where its text came from. The format's
 * Document suffix follows its last character, and no item gives it.
 */
export function writeMarked(prepared: PreparedCompile): BoundText {
  const { metadata, sections, footnotes, labels } = prepared;
  const { contents, warn } = prepared;
  return writeParts(prepared.format, [metadata], sections, footnotes, {
    contents,
    labels,
    warn,
    last: BoundText.marked(prepared.suffix, { kind: 'format', from: 'document-suffix' }),
  });
}

/**
 * One document's text, as a compile of it alone writes it, without its section layout. The steps
 * that change the text run in the order of the model. Its
 * links to other documents are plain text, as links to documents that a compile leaves out are.
 * A `<$toc>` lists the document's own headings, or the list of pages that `pages` gives. Only a
 * document with a `<$toc>` that lists pages asks for that list.
 */
export async function readText(
  model: ScrivenerModel,
  item: BinderItem,
  options: CompileOptions = {},
  pages?: () => Promise<string>,
): Promise<string> {
  const { state } = (await runSteps(model, options)).at(-1)!;
  const input = compileInput(plannedModel(state.plan, state.model), state.options.language);
  const unlistedStyles: UnlistedStyle[] = [];
  const rendered = await inItemAsync(input, item, () =>
    itemText({ ...inItem(input, item), unlistedStyles }, item),
  );
  const placeholders = new Placeholders(
    input,
    projectNames(input.project, state.metadata ? input.settings : undefined, options),
  );
  const strays = rendered.leftAsWritten.map((placeholder): LeftAsWritten => ({
    placeholder,
    item,
  }));
  const missing = missingIn(input, rendered.missingImages, item);
  const finish = async (text: BoundText, inside: BinderItem) => {
    const done = await inItemAsync(input, inside, () =>
      finishText(text, inside, state.textSteps, placeholders, input),
    );
    strays.push(...done.leftAsWritten.map((placeholder) => ({ placeholder, item: inside })));
    missing.push(...missingIn(input, done.missingImages, inside));
    return done.text;
  };
  const content = rendered.text ?? BoundText.of('');
  const { notes, marked } = joinedNotes(
    rendered.notes.map((note) => ({ note, item })),
    [content],
  );
  const definitions = (state.footnotes ? await noteDefinitions(notes, finish) : []).map(
    ({ definition }) => definition,
  );
  const finished = BoundText.join([await finish(marked(content), item), ...definitions]);
  await inItemAsync(input, item, () => oneImageEach(input)(finished));
  const text = withImageLabels([pictureNames([finished])(finished)]).texts[0]!;
  await report(strays, input.documents.promises, options);
  await warnOfMissing(missing, input.documents.promises, options);
  warnOfOutside(state.model, options);
  await warnOfUnlisted(unlistedIn(input, unlistedStyles, item), input.documents.promises, options);
  await warnOfLeftOutIn(input, new Set(), options);
  // The item alone is no section of a compile, so each of its links is plain text.
  const linked = text.writeLinks(() => undefined);
  const contents = contentsOf(input.settings.contents, options.contents);
  const headings = () => headingContents(linked, contents, input.format);
  const listed = await inItemAsync(input, item, async () => {
    const given = pages && asksForPages(linked, contents) ? await pages() : undefined;
    return writeContents(linked, contents, {
      headings,
      ...(given === undefined ? {} : { pages: () => given }),
    });
  });
  return inMarkdownStyle(listed.finish(), input.format.markdown).text;
}
