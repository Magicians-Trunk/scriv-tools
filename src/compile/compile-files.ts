/** A compile written to many files: one for each value of a custom field. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentText } from '../document/document.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { LinkWriter } from '../rtf/written-links.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { imageFiles, prepareCompile } from './compile.ts';
import { writeParts } from './write-parts.ts';
import type { CompiledFileImage, CompileOptions, PreparedCompile } from './compile.ts';
import { markdownHeadings } from './heading-anchors.ts';
import { ancestorsOf, indexBinder } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { joinSections } from './join-sections.ts';
import { withFileNotes } from './file-notes.ts';
import type { PreparedSection } from './section.ts';
import { linksBetween } from './links-between.ts';
import { imagesIn } from './image-names.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { contentsList } from './table-of-contents.ts';
import type { RepeatedCompile } from './compile-context.ts';
import type { ContentsEntry, TableOfContents } from './table-of-contents.ts';
import { fileLinkPath } from './file-address.ts';
import type { FileAddress } from './file-address.ts';
import { fileOfValueAsync, NO_FILE, folderOf, within } from './file-paths.ts';
import { sharedFileWarnings } from './shared-files.ts';

/** One file of a compile written to many: the items a custom field gave the same value. */
export interface CompiledFile {
  /** The file's path: the field's value, or a file in the folder that the value names. */
  name: string;
  /** The items the file holds, in binder order. */
  items: BinderItem[];
  /** The file's MultiMarkdown. */
  text: string;
  /** The image files its text refers to. */
  images: CompiledFileImage[];
}

/** A compile written to many files, and the items it compiles that no value names. */
export interface CompiledFiles {
  /** Each file, one for each value. */
  files: CompiledFile[];
  /** The items with text of their own that the field gives no value, which no file holds. */
  unnamed: BinderItem[];
}

/** What a compile to many files takes besides its model and field. */
export interface CompileFilesOptions extends CompileOptions, Pick<RepeatedCompile, 'keepsShapers'> {
  /**
   * Whether the compile writes a value's file, so that links can go to it. Defaults to every
   * value's.
   */
  writes?: (name: string) => boolean;
}

/** A file a compile writes, as a table of contents lists it. */
interface ListedFile {
  /** Its path from the output's top folder. */
  name: string;
  /** The text of its first heading of level one, or else the name of its first item. */
  title: string;
  /** Whether it has a table of contents of its own. */
  listsFiles: boolean;
  /** Whether the layout of its first item keeps it out of a table of contents. */
  hidden: boolean;
  /** How many folders hold its first item in the binder. */
  binderDepth: number;
  /** The level of its top heading, in hashes: 1 when it has none. */
  headingLevel: number;
}

/** Each written file as its table of contents lists it. */
function listedFiles(
  model: ScrivenerModel,
  format: CompileFormat,
  written: [string, PreparedSection[]][],
): ListedFile[] {
  const index = indexBinder(model.project.binder);
  return written.map(([name, sections]) => {
    const headings = markdownHeadings(joinSections(sections, format).text, format.usePandocSyntax);
    const top = headings.find(({ depth }) => depth === 1);
    const levels = headings.map(({ depth }) => depth);
    return {
      name,
      title: top ? top.text : sections[0]!.name,
      listsFiles: sections.some(({ text }) => text.marks.some(ofKind('contents'))),
      hidden: sections[0]!.layout?.hideInContents === true,
      binderDepth: ancestorsOf(index, sections[0]!.item).length,
      headingLevel: levels.length > 0 ? Math.min(...levels) : 1,
    };
  });
}

/**
 * The level of each file in a list, by the nesting the choices give, from 1 at the list's top:
 * none for a file the list leaves out, deeper than Contents Depth or the binder's depth limit.
 */
function levelsOf(files: ListedFile[], { nesting, depth }: TableOfContents) {
  if (nesting.by === 'Headings') {
    return files.map(({ headingLevel }) => (headingLevel <= depth ? headingLevel : undefined));
  }
  const top = Math.min(...files.map(({ binderDepth }) => binderDepth));
  return files.map(({ binderDepth }) => {
    const level = binderDepth - top + 1;
    return nesting.depth === undefined || level <= nesting.depth ? level : undefined;
  });
}

/**
 * The table of contents of file `from`: a link to each other file in its folder and below it, in
 * binder order, nested as the choices say. A folder below that has a file with a table of contents
 * of its own is listed as that file alone, as it lists the rest.
 */
function filesContents(
  from: string,
  files: ListedFile[],
  contents: TableOfContents,
  addressOf: FileAddress,
): string {
  const folder = folderOf(from);
  const inScope = files.filter(({ name }) => name !== from && within(name, folder));
  const nested = inScope.filter((file) => file.listsFiles && folderOf(file.name) !== folder);
  const shown = inScope.filter(
    (file) =>
      !file.hidden && !nested.some((toc) => toc !== file && within(file.name, folderOf(toc.name))),
  );
  const levels = levelsOf(shown, contents);
  const entries = shown.flatMap(({ name, title }, at): ContentsEntry[] => {
    const level = levels[at];
    return level === undefined
      ? []
      : [{ level, written: { text: title, href: addressOf(from, name) } }];
  });
  return contentsList(entries, contents);
}

/**
 * The sections that a custom field gives a value, by the file that each goes in. The files are in
 * the order of their first sections.
 */
function sectionsByFile(sections: readonly PreparedSection[]): [string, PreparedSection[]][] {
  const files = new Map<string, PreparedSection[]>();
  for (const section of sections) {
    const file = section.file!;
    if (file !== NO_FILE) {
      files.set(file, [...(files.get(file) ?? []), section]);
    }
  }
  return [...files];
}

/** Names the file of the item that a stop is in, after the item, where the item goes in one. */
async function placeFile(error: UnsupportedError, model: ScrivenerModel, field: string) {
  const item =
    error.item === undefined ? undefined : indexBinder(model.project.binder).byId.get(error.item);
  const value = item?.metadata?.custom[field] ?? '';
  if (item !== undefined && value !== '') {
    error.placeIn(`of ${await fileOfValueAsync(value, item, model.documents.promises)}`);
  }
}

/** Names the file of the item that the compile stops in, where the item goes in one. */
async function inFileAsync<T>(
  model: ScrivenerModel,
  field: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof UnsupportedError) {
      await placeFile(error, model, field);
    }
    throw error;
  }
}

/**
 * A compile to one file for each value of a custom field, prepared once: each file's sections, and
 * how to write one. A file's table of contents of pages lists the files the compile writes. That
 * list is made once, at the first `<$toc>` that asks for it. The format's Document suffix ends each
 * file, or only the last one in compile order that the compile writes, as `suffixFiles` says.
 */
export async function filesCompile(
  model: ScrivenerModel,
  field: string,
  { writes = () => true, ...options }: CompileFilesOptions,
  prepare: (
    model: ScrivenerModel,
    options: RepeatedCompile,
  ) => Promise<PreparedCompile> = prepareCompile,
) {
  const whole = await inFileAsync(model, field, () => prepare(model, { ...options, field }));
  const prepared = withFileNotes(whole);
  const named = sectionsByFile(prepared.sections);
  const written = named.filter(([name]) => writes(name));
  const addressOf: FileAddress = (from, to) =>
    model.heldAddress?.(from, to) ?? fileLinkPath(from, to);
  const linksFrom = linksBetween(prepared, written, addressOf);
  let listed: ListedFile[] | undefined;
  const pagesOf = (name: string) =>
    filesContents(
      name,
      (listed ??= listedFiles(model, prepared.format, written)),
      prepared.contents,
      addressOf,
    );
  const last = written.at(-1)?.[0];
  const endsWithSuffix = (name: string) => options.suffixFiles !== 'last' || name === last;
  return {
    prepared,
    named,
    pagesOf,
    write: (name: string, sections: PreparedSection[]) => {
      const ending = endsWithSuffix(name) ? prepared.suffix : undefined;
      return writeSections(prepared, sections, {
        elsewhere: linksFrom(name),
        pages: () => pagesOf(name),
        suffix: ending,
        endsFile: prepared.format.paragraphSpacing,
      });
    },
    unnamed: prepared.sections.filter(({ file }) => file === NO_FILE),
  };
}

/** What a paragraph can hold with no word of its own. */
const WORDLESS: ReadonlySet<MarkupNode['kind']> = new Set(['break', 'style']);

/** Whether a document holds more than spaces. */
const hasWords = ({ paragraphs }: DocumentText): boolean =>
  paragraphs.some(({ content }) =>
    content.some((node) =>
      node.kind === 'text' ? node.text.trim() !== '' : !WORDLESS.has(node.kind),
    ),
  );

/**
 * Compiles to one file for each value of a custom field. The compile is the project's, evaluated
 * once. So numbers and placeholders are what one file would have, and a section reads as it does
 * there. Items with the same value share a file, joined by the format's separators. Each file has
 * the footnotes and images of its own sections. The labels of its footnotes count from 1. A link to a section in another file links to that
 * file, or to its heading there where the format's links go to GitHub's anchors. A link to a
 * section whose file the compile does not write is plain text. The metadata block has no section,
 * so it has no file. A front or back matter item goes in the file of its own value, as any other
 * item does. The format's Document suffix ends every file, or only the last one in compile order,
 * as `suffixFiles` says. It warns of each file that documents share since a title gives its name.
 */
export async function compileFiles(
  model: ScrivenerModel,
  field: string,
  options: CompileFilesOptions = {},
): Promise<CompiledFiles> {
  const { prepared, named, write, unnamed } = await filesCompile(model, field, options);
  const files: CompiledFile[] = [];
  for (const [name, sections] of named) {
    const { text, images } = write(name, sections);
    files.push({
      name,
      items: sections.map(({ item }) => item),
      text,
      images: await imageFiles(model, images),
    });
  }
  if (options.onWarning) {
    for (const warning of await sharedFileWarnings(files, field, model)) {
      options.onWarning(warning);
    }
  }
  const missing: BinderItem[] = [];
  for (const section of unnamed) {
    const { item } = section;
    // A layout can write a title alone, which leaves none of the item's own words out.
    const isWritten = writeSections(prepared, [section]).text.trim() !== '';
    if (isWritten && hasWords(await model.documents.promises.text(item.id))) {
      missing.push(item);
    }
  }
  return { files, unnamed: missing };
}

/** A compiled file, by its path, as text with the marks that say where each part came from. */
export interface MarkedFile {
  /** The file's path. */
  name: string;
  /** Its text, with its marks. */
  marked: BoundText;
  /**
   * The binder IDs of the items that go in it, those too that write nothing. None for a compile to
   * one file.
   */
  items?: readonly string[];
}

/** Each file of a compile to many files, as `compileFiles` writes it, with its marks. */
export async function markedFiles(
  model: ScrivenerModel,
  field: string,
  options: CompileOptions = {},
): Promise<MarkedFile[]> {
  const { named, write } = await filesCompile(model, field, options);
  return named.map(([name, sections]) => ({
    name,
    marked: write(name, sections).marked,
    items: sections.map(({ item }) => item.id),
  }));
}

/**
 * The table of contents of pages that the file holding `item` has, in a compile to many files. It
 * stops on an item that no file holds, which has no pages to list. The stop does not name the
 * item, which the caller names where it reads it.
 */
export async function itemPages(
  model: ScrivenerModel,
  field: string,
  item: BinderItem,
  options: CompileOptions = {},
): Promise<string> {
  const { named, pagesOf } = await filesCompile(model, field, options);
  const file = named.find(([, sections]) => sections.some((section) => section.item === item));
  if (file) {
    return pagesOf(file[0]);
  }
  throw new UnsupportedError(
    'a table of contents of pages outside every file',
    `Give the item a value in the custom field ${field}`,
  );
}

/** What a file of a compile to many files has beside its sections. */
export interface FileParts {
  /** Writes a link to a section that the file does not hold. */
  elsewhere?: LinkWriter;
  /** The list of pages that `<$toc>` writes. */
  pages?: () => string;
  /** The format's Document suffix, where the file ends with it. */
  suffix?: BoundText | undefined;
  /** Whether the file ends in a line break, where the project does not say that it has none. */
  endsFile?: boolean;
}

/**
 * Some of a compile's sections, written alone: the text of those sections, the images they refer
 * to, and their footnotes. The footnotes keep the labels that the prepared compile gives them, and
 * the headings keep the reference labels that it gave them. `elsewhere` writes a link to a section
 * left out. By default that link is plain text, as a link to an item the compile leaves out is.
 */
export function writeSections(
  prepared: PreparedCompile,
  sections: PreparedSection[],
  { elsewhere, pages, suffix, endsFile }: FileParts = {},
) {
  const items = new Set(sections.map(({ item }) => item));
  const footnotes = prepared.footnotes.filter(({ item }) => items.has(item));
  const ids = new Set(sections.map(({ item }) => item.id));
  const labels = new Map([...prepared.labels].filter(([id]) => ids.has(id)));
  const marked = writeParts(prepared.format, [], sections, footnotes, {
    contents: prepared.contents,
    elsewhere,
    labels,
    warn: prepared.warn,
    endsFile,
    ...(pages ? { pages } : {}),
    ...(suffix
      ? { last: BoundText.marked(suffix, { kind: 'format', from: 'document-suffix' }) }
      : {}),
  });
  return {
    /** The sections' MultiMarkdown, with their footnotes. */
    text: marked.text,
    /** The same text, with the marks that say which item each part came from. */
    marked,
    /** The images the sections refer to. */
    images: imagesIn(marked),
  };
}
