import type { FilledSeparators } from './separator-images.ts';
import type { PartLeftOut } from './format-left-out.ts';
import type { CountSettings } from './counts.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { GivenLook } from '../document/direct-look.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { diskCalls } from '../project/local-files.ts';
import { latin1Text, utf8Text } from '../project/files.ts';
import { isFailedRead } from '../project/held-files.ts';
import { isThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import * as path from 'pathe';
import type { PlaceholderPart } from './placeholder-syntax.ts';
import type { MetadataEntry } from '../project/metadata.ts';
import type { Project } from '../project/project.ts';
import { rtfIn } from '../rtf/rtf-syntax.ts';
import type { Replacement } from './replacements.ts';
import { scrformat, writeScrformatOver } from './scrformat.ts';
import type { Scrformat } from './scrformat.ts';
import type { SectionLayout, Separators } from './section-layout.ts';
import { bothNames, compilesTo, MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import { FORMAT_EXTENSION, isCalled, oneCalled } from './called-format.ts';
import { formatRequest, lastUsedFormat } from './format-request.ts';
import type { FormatRequest } from './format-request.ts';
import { NoLastFormatError } from './no-last-format.ts';
import type { ParagraphSpacing } from './sample-spacing.ts';
import { refuseUnknown } from '../project/unsupported.ts';
import { newUnread } from '../xml/xml-codec.ts';
import type { Unread } from '../xml/xml-codec.ts';
import { xmlOf } from '../xml/xml.ts';

export { FORMAT_EXTENSION };

export const PROJECT_FORMATS = ['Settings', 'Compile Formats'] as const;

/** A `.scrformat` file of the project's own. */
export interface FormatFile {
  /** The format's name, as the compile panel lists it. */
  name: string;
  /** The format's ID, by which the project's compile settings name it. */
  id: string;
  /** The path of its `.scrformat` file. */
  file: string;
}

/** A style's compile settings, matched to the project's styles by name. */
export interface FormatStyle {
  /** Written before the styled text. */
  prefix: string;
  /** Written after the styled text. */
  suffix: string;
  /** Inserted at the start of every non-empty line in the style's range. */
  paraPrefix: string;
  /** Inserted at the end of every non-empty line in the style's range. */
  paraSuffix?: string;
  /** The compile leaves out the styled text. */
  deleteText: boolean;
  /** A paragraph style that sets no character attributes (`Type="Para"`). */
  paragraphOnly: boolean;
  /**
   * A character style (`Type="Char"`), which writes its prefix and suffix around a run of text
   * inside a paragraph, and no paragraph prefix.
   */
  characterOnly?: true;
  /** Treat as raw markup: a conversion of rich text leaves the styled text as it is. */
  rawMarkup: boolean;
  /**
   * The paragraph spacing of the style's own formatting, for a paragraph style that has one: it
   * takes the place of the editor's.
   */
  spacing?: ParagraphSpacing;
  /** The bold and italics of the style's own formatting, which the conversion of rich text writes. */
  look?: GivenLook;
  /** The HTML header level that the style gives its paragraphs, which makes them headings. */
  headerLevel?: number;
  /** What the style sets that the compile goes on without. */
  leftOut?: readonly PartLeftOut[];
  /**
   * The character style of the same name, where this is a paragraph style. It counts for a run of
   * text, and this one for a paragraph.
   */
  characterTwin?: FormatStyle;
}

/** The type of a character style, which writes no line markers and no text at each line. */
export const CHARACTER = 'Char' as const;

/** The type of a paragraph style. */
export const PARAGRAPH = 'Para' as const;

/** A compile format, with every setting the compile reads. */
export interface CompileFormat extends FormatFile {
  /** The format's section layouts, by ID. */
  layouts: Map<string, SectionLayout>;
  /** What goes before and between folders. */
  folderSeparators: Separators;
  /** What goes before and between documents. */
  textSeparators: Separators;
  /** Each separator with a placeholder, by its text, once the compile has filled in its images. */
  filledSeparators?: FilledSeparators;
  /** The format's style settings, by the style's name. */
  styles: Map<string, FormatStyle>;
  /** Names of the styles given MultiMarkdown functions: this one's become block quotes. */
  blockQuoteStyle?: string;
  /** The style whose paragraphs become code blocks. */
  codeBlockStyle?: string;
  /** The style whose text becomes code spans. */
  codeSpanStyle?: string;
  /** The style whose paragraphs become image and table captions. */
  captionStyle?: string;
  /** Curly quotes, dashes and ellipses become plain text: see `SMART_PUNCTUATION`. */
  removeSmartPunctuation: boolean;
  /** Paragraph spacing becomes empty lines, by "Convert to plain text". */
  paragraphSpacing: boolean;
  /**
   * Whether an empty line stands where a line break alone would go between two sections. An uncompile
   * and an ingest read the compile so. No setting of a format gives it.
   */
  sectionsApart?: true;
  /**
   * Writes Pandoc's syntax: the metadata as a YAML block between `---` lines, its keys in
   * lowercase, and links to headings by their anchors (`heading-anchors.ts`).
   */
  usePandocSyntax: boolean;
  /**
   * Writes struck-through text between two tildes, as GitHub's Markdown does. It is so where the
   * format writes Pandoc's syntax and has a style that writes an alert, which only GitHub reads.
   */
  writesStruck?: true;
  /** The file type that the compile writes its Markdown for. */
  fileType: FileType;
  /**
   * How the compile writes the marks of lists and the dash row of tables. No `.scrformat` holds it. The
   * options of a compile give it, or whoever reads the model. Without it, both are as Scrivener writes them.
   */
  markdown?: MarkdownStyle | undefined;
  /** The format's replacements, applied after the project's. */
  replacements: Replacement[];
  /** Titles end with the same hashes they start with: `## Title ##`. */
  addClosingHashes: boolean;
  /** Wraps an annotation the compile keeps. */
  annotationPrefix: string;
  /** Closes an annotation the compile keeps. */
  annotationSuffix: string;
  /**
   * How the compile writes a kept linked comment, with `<$lnk>` for its text and `<$cmt>` for the
   * comment, read once into text and placeholders.
   */
  commentFormat: PlaceholderPart[];
  /** A layout's notes come before its text instead of after it. */
  notesBeforeText: boolean;
  /**
   * Each included part (synopsis, notes, text) has a heading: `**Synopsis**`, `**Notes**`,
   * `**Text**`.
   */
  includeSubtitles: boolean;
  /** An untitled item takes the name that the binder shows: Include placeholder titles. */
  placeholderTitles: boolean;
  /** An untitled item takes no title prefix or suffix. */
  plainPlaceholderTitles: boolean;
  /** The format's metadata, with `undefined` where the project's metadata goes. */
  metadata: (MetadataEntry | undefined)[];
  /** Document links to a section take its title's prefix and suffix (Document Title Links). */
  updateTitleLinks: boolean;
  /** Updated links take the title prefix alone (Links use title prefixes only). */
  titleLinksPrefixOnly: boolean;
  /** Updated links leave the title suffix out (Do not include title suffixes in updated links). */
  titleLinksExcludeSuffix: boolean;
  /**
   * What updated links put in place of the separator at the end of a title prefix: Override title
   * prefix separator in links. With `newlinesOnly`, only line breaks are a separator.
   */
  titleLinksSeparator?: {
    /** The text. */
    text: string;
    /** Whether only line breaks at the end of a prefix are a separator. */
    newlinesOnly: boolean;
  };
  /** What the words of updated links put around the title suffix: Suffix enclosing markers. */
  titleLinksSuffixMarkers: {
    /** Before the suffix. */
    open: string;
    /** After it. */
    close: string;
  };
  /**
   * The Document suffix, as the format holds it: the text that follows the last character of the
   * compile. Empty when the format has none.
   */
  documentSuffix: string;
  /** The format's MultiMarkdown settings run a command after the compile, which runs none. */
  runsOldCommand?: boolean;
  /** The compile writes the annotations that it keeps in HTML, with no markers. */
  htmlAnnotations?: boolean;
  /** Use format for comments is off, so the comments take the markers of the annotations. */
  commentsAsAnnotations?: boolean;
  /**
   * What the word and character counts take in: the choices of the Statistics pane. Missing when the
   * format has none: each count is then 0, as Scrivener writes it.
   */
  statistics?: CountSettings;
}

/** The Remove smart punctuation transformation: each curly mark, and the plain text for it. */
export const SMART_PUNCTUATION: [RegExp, string][] = [
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"],
  [/…/g, '...'],
  [/—/g, '---'],
  [/–/g, '--'],
];

/** Where a project keeps a format of a name, as a file. */
export function projectFormatFile({ dir }: Pick<Project, 'dir'>, name: string): string {
  const file = name.replaceAll('/', '-');
  return path.join(dir, ...PROJECT_FORMATS, `${file}${FORMAT_EXTENSION}`);
}

/** A format of another copy of a project as this one holds it: its file keeps its own name. */
export const formatIn = ({ dir }: Pick<Project, 'dir'>, format: FoundFormat): FoundFormat => ({
  ...format,
  file: path.join(dir, ...PROJECT_FORMATS, path.basename(format.file)),
});

/** The folder a project keeps its compile formats in. */
const formatFolder = ({ dir }: Pick<Project, 'dir'>): string => path.join(dir, ...PROJECT_FORMATS);

/**
 * The file of each of the project's compile formats, in the order of their names, and it reads
 * none of them. A project keeps its formats in its own folder, and the library reads no other.
 */
export async function formatFiles(project: Project): Promise<string[]> {
  const dir = formatFolder(project);
  const reads = project.files.promises;
  if (!(await isThere(reads, dir))) {
    return [];
  }
  const names = (await reads.readdir(dir)).filter((name) => name.endsWith(FORMAT_EXTENSION));
  return names.toSorted().map((name) => path.join(dir, name));
}

/**
 * Each of the project's compile formats. It reads each one only when the search comes to it, so a
 * search for one reads no further than the one it finds.
 *
 * @yields A compile format, read from its file, in the order of the file names.
 */
async function* eachFormat(project: Project): AsyncGenerator<FoundFormat> {
  for (const file of await formatFiles(project)) {
    yield await readFormatFile(file, project.files.promises);
  }
}

/**
 * The project's compile formats, each read from its file.
 *
 * @param project - The project.
 * @returns The formats, in the order of their file names. None when the project keeps none.
 * @throws Error What the read of a format throws, as `readFormatFile` gives it.
 */
export async function listFormats(project: Project): Promise<FoundFormat[]> {
  const formats: FoundFormat[] = [];
  for await (const format of eachFormat(project)) {
    formats.push(format);
  }
  return formats;
}

/** A compile format read whole from its file: where it is, its model, and what that misses. */
export interface FoundFormat extends FormatFile {
  /**
   * The file that the CLI read it from, once a new name gives it another. A save removes that
   * file.
   */
  renamedFrom?: string;
  /** The format's settings, as its file holds them. */
  model: Scrformat;
  /** What the file holds that the library does not know, or leaves out. */
  unsupported: Unread;
  /** The text that the model was read from. A write keeps each line of it that does not change. */
  source: string;
}

/** What a compile format's file holds, as read: the format's settings, and what they miss. */
type FormatRead = Pick<FoundFormat, 'model' | 'unsupported' | 'source'>;

/**
 * Each compile format's read, by the bytes it was read from, as their text: a read of a file gives
 * new bytes each time, so the read goes by what they hold. A merge or a comparison of a project
 * reads each of its formats again, and a write gives the file new bytes, which the next read reads.
 */
const formatReads = new Map<string, FormatRead>();

/** How many reads of formats it keeps: the oldest goes when another comes past this. */
export const FORMAT_READS_KEPT = 256;

/** Reads a format's bytes, or gives the read of them it keeps. */
function formatRead(file: string, bytes: Uint8Array): FormatRead {
  const held = latin1Text(bytes);
  const kept = formatReads.get(held);
  if (kept) {
    return kept;
  }
  const unsupported = newUnread();
  const root = xmlOf(file, bytes, scrformat.name, {
    order: scrformat.ordered,
    unread: unsupported,
  });
  const model = rtfIn(file, () => scrformat.read(root, unsupported));
  const read = { model, unsupported, source: utf8Text(bytes).text };
  formatReads.set(held, read);
  if (formatReads.size > FORMAT_READS_KEPT) {
    formatReads.delete(formatReads.keys().next().value!);
  }
  return read;
}

/**
 * Reads a compile format's file. Each caller gets a copy of its own, to change as it needs.
 *
 * @param file - The `.scrformat` file's path.
 * @param files - The file system that holds it, in the promise form of @magicians/filesystem. The
 *   disk by default.
 * @returns The format, with what its file holds that the library does not know.
 * @throws Error When the function cannot read the file, or it is not a compile format.
 */
export async function readFormatFile(
  file: string,
  files: FileReads = diskCalls,
): Promise<FoundFormat> {
  return ownFormat(await keptFormat(file, files));
}

/**
 * A compile format as the read of its file that the library keeps. Nothing may change it, so a
 * caller that gets a format gets its own copy (see: {@link ownFormat}).
 */
async function keptFormat(file: string, files: FileReads): Promise<FoundFormat> {
  const read = formatRead(file, await files.readFile(file));
  const { model } = read;
  return {
    name: model.name || path.basename(file, FORMAT_EXTENSION),
    id: model.id,
    file,
    ...read,
  };
}

/** A format whose settings, and what they miss, are a copy of its own, to change as it needs. */
const ownFormat = (format: FoundFormat): FoundFormat => ({
  ...format,
  ...structuredClone({ model: format.model, unsupported: format.unsupported }),
});

/**
 * A compile format as its `.scrformat` file, with each line that does not change as the text it
 * was read from spells it. A format with no change gives that text. It refuses a format whose
 * file held anything the library does not know, or lacks something Scrivener writes. A write
 * would drop that or make it up.
 */
export function writeFormat({ model, unsupported, source }: FoundFormat): string {
  refuseUnknown(`the compile format "${model.name}"`, unsupported);
  return writeScrformatOver(source, model);
}

/**
 * Whether a format compiles to MultiMarkdown, so that Scrivener lists it for that file type. One
 * that lists no file types is available to all of them, as Scrivener's own new ones are.
 */
export const compilesToMultiMarkdown = (model: Scrformat): boolean =>
  compilesTo(model, MULTIMARKDOWN);

/**
 * Finds one of the project's compile formats by name, file name or path. With none given, it is
 * the one that `lastUsedFormat` gives. A name two formats share is the one that compiles to the file
 * type that the caller asks for, or to MultiMarkdown, when only one does. Otherwise it stops, with both
 * files. After the first file it finds, the search passes over a file that is no compile format.
 *
 * @param project - The project.
 * @param asked - The format's name, file name or path, alone or with the file type. The format last
 *   used by default.
 * @returns The format.
 * @throws {@link NotFoundError} When the project has no such format, or no last one of the file type.
 * @throws Error When the name names several formats, or a file before the first found is no compile
 *   format.
 * @throws Error What stopped a read of one of the files, as the files give it.
 */
export async function findFormatFile(
  project: Project,
  asked?: string | FormatRequest,
): Promise<FoundFormat> {
  const { format: request, fileType } = formatRequest(asked);
  const reads = project.files.promises;
  if (request?.endsWith(FORMAT_EXTENSION) && (await isThere(reads, path.resolve(request)))) {
    return await readFormatFile(path.resolve(request), reads);
  }
  const lastUsedId = lastUsedFormat(project, fileType)?.id ?? '';
  if (request === undefined && fileType !== undefined && lastUsedId === '') {
    throw new NotFoundError(
      'compile format',
      `The project has no last compile format for ${bothNames(fileType)}. Give the format with --format.`,
    );
  }
  const formats: FoundFormat[] = [];
  const called: FoundFormat[] = [];
  for (const file of await formatFiles(project)) {
    let format: FoundFormat;
    try {
      format = await keptFormat(file, reads);
    } catch (error) {
      if (called.length === 0 || isFailedRead(error)) {
        throw error;
      }
      continue;
    }
    if (request === undefined && format.id === lastUsedId) {
      return ownFormat(format);
    }
    if (request !== undefined && isCalled(format, request)) {
      called.push(format);
    } else {
      formats.push(format);
    }
  }
  if (request !== undefined && called.length > 0) {
    return ownFormat(oneCalled(request, called, fileType));
  }
  const found = formats.map((format) => format.name);
  if (request === undefined && lastUsedId === '') {
    throw new NoLastFormatError(found);
  }
  const wanted = request ?? `the last used format (${lastUsedId})`;
  throw new NotFoundError(
    'compile format',
    `Compile format not found: ${wanted}. Found: ${found.join(', ')}`,
  );
}
