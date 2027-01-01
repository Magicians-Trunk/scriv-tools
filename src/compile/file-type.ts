/**
 * The file types that a compile writes Markdown for: plain MultiMarkdown, and those that another
 * tool makes from the Markdown. A compile format lists the types that it is for, and has one set of
 * settings for all of them. The project keeps the type that is current, and the last format of each
 * type.
 */
import { z } from 'zod';
import { settingOf } from './register/register.ts';
import type { SettingId } from './register/setting-id.ts';
import type { Scrformat } from './scrformat.ts';

/** Plain MultiMarkdown, by its name in Scrivener's files. */
export const MULTIMARKDOWN = 'mmd';

/** Each file type of Markdown, by its name in Scrivener's files. */
export const FILE_TYPES = [
  MULTIMARKDOWN,
  'mmd-latex',
  'mmd-html',
  'mmd-odt',
  'mmd-odf',
  'mmd-pdf',
  'pandoc-docx',
  'pandoc-docbook',
  'pandoc-epub',
] as const;

/** What Scrivener's files call each file type of Markdown. */
export type FileTypes = {
  /** Plain MultiMarkdown, with no tool after the compile. */
  mmd: 'mmd';
  /** LaTeX, which MultiMarkdown makes. */
  'mmd-latex': 'mmd-latex';
  /** A web page, which MultiMarkdown makes. */
  'mmd-html': 'mmd-html';
  /** An OpenDocument text file, which MultiMarkdown makes. */
  'mmd-odt': 'mmd-odt';
  /** A flat OpenDocument file, in one XML file, which MultiMarkdown makes. */
  'mmd-odf': 'mmd-odf';
  /** A PDF, which MultiMarkdown and LaTeX make. */
  'mmd-pdf': 'mmd-pdf';
  /** A Word document, which Pandoc makes. */
  'pandoc-docx': 'pandoc-docx';
  /** DocBook XML, which Pandoc makes. */
  'pandoc-docbook': 'pandoc-docbook';
  /** An EPUB book, which Pandoc makes. */
  'pandoc-epub': 'pandoc-epub';
};

/** The schema of a file type of Markdown. */
export const fileTypeSchema: z.ZodEnum<FileTypes> = z.enum(FILE_TYPES);

/** A file type of Markdown. See `FILE_TYPES`. */
export type FileType = z.infer<typeof fileTypeSchema>;

/** The error of a file type that a format does not have, or that nothing chooses. */
export class FileTypeError extends Error {
  /** Tells this error from others, also in a log. */
  override name = 'FileTypeError';
}

/** The register's entry of a file type. */
const entryOf = (type: FileType): SettingId =>
  type === MULTIMARKDOWN ? 'file-types/markdown' : `file-types/${type}`;

/**
 * The name of a file type in the compile window.
 *
 * @param type - The file type.
 * @returns The name, such as `Pandoc (ePub)`.
 */
export const fileTypeName = (type: FileType): string => settingOf(entryOf(type)).name;

/** A file type by both of its names, such as `pandoc-epub (Pandoc (ePub))`. */
export const bothNames = (type: FileType): string => `${type} (${fileTypeName(type)})`;

/** The types as a sentence lists them, each by both of its names. */
export const listedTypes = (types: readonly FileType[]): string => types.map(bothNames).join(', ');

/** Whether Pandoc makes the final file of a type. */
export const isForPandoc = (type: FileType): boolean => type.startsWith('pandoc-');

/** Whether the final file of a type comes from LaTeX. */
export const isForLatex = (type: FileType): boolean => type === 'mmd-latex' || type === 'mmd-pdf';

/**
 * The types whose Markdown takes annotations as HTML, to match L&L manual 24.19.2, Markdown-Based
 * Annotations.
 */
const HTML_ANNOTATIONS: ReadonlySet<FileType> = new Set([MULTIMARKDOWN, 'mmd-html', 'pandoc-epub']);

/** Whether the Markdown of a type takes annotations as HTML. */
export const takesHtmlAnnotations = (type: FileType): boolean => HTML_ANNOTATIONS.has(type);

/**
 * Whether a format compiles to a file type. One that lists no file types is available to all of
 * them, as Scrivener's own new ones are.
 */
export const compilesTo = (
  { supportedTypes }: Pick<Scrformat, 'supportedTypes'>,
  type: FileType,
): boolean => supportedTypes.length === 0 || supportedTypes.includes(type);

/** The file types of Markdown that a format compiles to, plain MultiMarkdown first. */
export const fileTypesOf = (model: Pick<Scrformat, 'supportedTypes'>): FileType[] =>
  FILE_TYPES.filter((type) => compilesTo(model, type));

/**
 * The file type that a format compiles to where nothing asks for one: plain MultiMarkdown where the
 * format has it, else its only type, else the project's current type.
 *
 * @param model - The format, as its file reads.
 * @param current - The file type that the project's compile settings hold as the current one.
 * @returns The type, or none where nothing chooses among several.
 */
export function usualFileType(
  model: Pick<Scrformat, 'supportedTypes'>,
  current: string | undefined,
): FileType | undefined {
  const types = fileTypesOf(model);
  if (types.includes(MULTIMARKDOWN)) {
    return MULTIMARKDOWN;
  }
  return types.length === 1 ? types[0] : types.find((type) => type === current);
}

/**
 * The file type that a compile writes for.
 *
 * @param format - The format's name, and its model, which has at least one type of Markdown.
 * @param current - The file type that the project's compile settings hold as the current one.
 * @param asked - The type that the caller asks for, if any.
 * @returns The type.
 * @throws {@link FileTypeError} When the format does not have the type that the caller asks for, or
 *   nothing chooses among its types. It names the types that the format has.
 */
export function chosenFileType(
  { name, model }: { name: string; model: Pick<Scrformat, 'supportedTypes'> },
  current: string | undefined,
  asked?: FileType,
): FileType {
  const types = fileTypesOf(model);
  if (asked !== undefined) {
    if (!types.includes(asked)) {
      throw new FileTypeError(
        `The compile format "${name}" does not compile to ${bothNames(asked)}. It compiles to: ${listedTypes(types)}.`,
      );
    }
    return asked;
  }
  const usual = usualFileType(model, current);
  if (usual === undefined) {
    throw new FileTypeError(
      `The compile format "${name}" has no ${fileTypeName(MULTIMARKDOWN)}, and nothing says which of its file types to compile for: ${listedTypes(types)}. Give one of them with --file-type.`,
    );
  }
  return usual;
}
