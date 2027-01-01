/** An item's documents: its text and notes, as rich text read into markup, and its synopsis. */
import { rtfIn } from '../rtf/rtf-syntax.ts';
import { itemFolder } from '../project/item-folders.ts';
import { bytesIfThere, isThere } from '../project/file-reads.ts';
import { latin1Text, readTextAsync, utf8Text } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import * as path from 'pathe';
import { groupParagraphs } from './grouping.ts';
import { markupText } from '../rtf/markup.ts';
import { parseParagraphs } from '../rtf/markup-reader.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { markupRuns } from '../rtf/markup-runs.ts';
import type { RichDocument } from '../rtf/rich-text.ts';
import { readDocumentRtf, rewriteRichText } from '../rtf/rich-text-rewrite.ts';
import { hasFont, inTextFont, isPlain, newTextFont } from '../rtf/text-font.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { escapeText } from '../rtf/rtf-text.ts';
import {
  attribute,
  element,
  repeated,
  string,
  text,
  newUnread,
  optionalAttribute,
  yesNo,
} from '../xml/xml-codec.ts';
import { color } from '../xml/xml-values.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec, Unread, Value } from '../xml/xml-codec.ts';
import { refuseUnknown } from '../project/unsupported.ts';
import { xmlOf } from '../xml/xml.ts';

/**
 * A document's text, or notes. It holds its rich text, with each paragraph's runs read into
 * markup, and the style IDs that its style markers number, from its `.styles` file. It also holds
 * its linked comments, from its `.comments` file, and the RTF that the library read it from, which
 * is `''` for an item with no such file.
 * `documentRichText` gives back its source rich text.
 */
export interface DocumentText extends RichDocument<MarkupNode[]> {
  /** The style IDs its style markers number, in the order its `.styles` file lists them. */
  styleIds: string[];
  /** Its linked comments and footnotes, in the order its `.comments` file lists them. */
  comments: Comment[];
  /** The RTF that the library read it from. `''` for an item with no such file. */
  source: string;
  /** The version its comments file names. Current Scrivener names none. */
  commentsVersion?: string;
  /** What its comments file holds that the library does not know, so cannot write back. */
  unsupported: Unread;
}

/** A comment linked to a range of a document's text. */
export interface Comment {
  /** Its ID, which the document's text names at the comment's link. */
  id: string;
  /** Older Scrivener writes this. Current Scrivener leaves it out. */
  collapsed?: boolean;
  /** A linked footnote, not a comment. */
  footnote?: boolean;
  /**
   * Whose comment it is: a new one takes your name from Author Information. Missing in a file that
   * names no author.
   */
  author?: string;
  /** Red, green and blue, each from 0 to 1. */
  color: number[];
  /** What the comment says, as a document of its own. */
  text: DocumentText;
}

/**
 * Lines of plain text as a document, in no font yet: a write gives it one (`withFont`).
 */
export function plainDocument(written: string): DocumentText {
  const lines = written.split('\n').map((line) => escapeText(line));
  return readDocumentText(`{\\rtf1\\ansi\\ansicpg1252\\uc0\n${lines.join('\\\n')}}`);
}

/** RTF that an XML element holds, which the library reads as a document and writes back over it. */
export const rtfText: Value<DocumentText> = {
  read: (raw) => readDocumentText(raw),
  write: documentRtf,
};

const comment = element<Comment>('Comment', {
  id: attribute('ID', string),
  footnote: optionalAttribute('Footnote', yesNo),
  collapsed: optionalAttribute('Collapsed', yesNo),
  author: optionalAttribute('Author', string),
  color: attribute('Color', color),
  text: text(rtfText, true),
});

/** A `.comments` file. */
export const commentsFile: Codec<{ version: string | undefined; comments: Comment[] }> = element(
  'Comments',
  {
    version: optionalAttribute('Version', string),
    comments: repeated(comment),
  },
);

/**
 * A document's comments as their `.comments` file, in the form that the library read: an older one
 * names a version and ends with a newline. It refuses comments whose read found anything that the
 * library does not know.
 *
 * @param document - The document's comments, the version its comments file named, and what the read
 *   of that file found that the library does not know.
 * @returns The `.comments` file's XML.
 * @throws {@link UnsupportedError} When the read of the comments file found anything that the
 *   library does not know, or anything missing.
 */
export function writeComments({
  comments,
  commentsVersion,
  unsupported,
}: Pick<DocumentText, 'comments' | 'commentsVersion' | 'unsupported'>): string {
  refuseUnknown('the comments file', unsupported);
  return commentsXml({ comments, commentsVersion });
}

/**
 * A comments file as `commentsXml` writes what it holds, which a save compares new comments with.
 *
 * @param file - The comments file's path, which an error names.
 * @param bytes - Its bytes, or none where there is no file.
 * @returns Its XML as written again, or `undefined` where there is no file.
 */
export function commentsAsWritten(file: string, bytes: Uint8Array | undefined): string | undefined {
  if (!bytes) {
    return undefined;
  }
  const { version, comments } = commentsFile.read(xmlOf(file, bytes, 'Comments'), newUnread());
  return commentsXml({ comments, commentsVersion: version });
}

/**
 * A document's comments as their `.comments` file, as `writeComments` writes them, whatever the
 * read of that file found that the library does not know. A save compares it with the file first.
 * An older file names a version and ends with a newline. A comment with no font takes the one that
 * Scrivener gives it: a project says only which font its inline footnotes take.
 */
export function commentsXml({
  comments,
  commentsVersion: version,
}: Pick<DocumentText, 'comments' | 'commentsVersion'>): string {
  const inFont = comments.map((held) => ({ ...held, text: withFont(held.text) }));
  return writeXml(commentsFile.write({ version, comments: inFont }), version !== undefined);
}

/**
 * The yellow of a new linked comment or footnote, in the text and beside it, as Scrivener gives one
 * by default. A footnote keeps its colour in case it becomes a comment again.
 */
export const NEW_COMMENT_COLOR: readonly number[] = [0.99913, 0.954826, 0.756384];

/**
 * A new linked comment or footnote that says lines of plain text, in the colour a new one has. It
 * names no author: when the edits make it, they give it their author.
 *
 * @param id - Its ID, which the text names where a link goes to it.
 * @param written - What it says, a paragraph a line.
 * @param footnote - Whether it is a footnote, not a comment.
 * @returns The comment.
 */
export function newComment(id: string, written: string, footnote: boolean): Comment {
  return {
    id,
    ...(footnote ? { footnote } : {}),
    color: [...NEW_COMMENT_COLOR],
    text: plainDocument(written),
  };
}

/** A document's lines, as the compile reads them: its paragraphs, with table rows grouped. */
export function documentLines(document: DocumentText): MarkupNode[][] {
  return groupParagraphs(document, []).map((paragraph) => paragraph.content);
}

/** A comment's text as the compile writes it: its paragraphs' text, with `between` between them. */
export function commentText({ text: document }: Comment, between = '\n'): string {
  return documentLines(document).map(markupText).join(between);
}

/**
 * The names of an item's documents: its text, `content`, and its notes. The files of each start
 * with its name.
 */
export const DOCUMENT_PARTS = ['content', 'notes'] as const;

/** Which of an item's documents: its text, or its notes. */
export type DocumentPart = (typeof DOCUMENT_PARTS)[number];

/** An item's documents as promises, which read each file when a call first needs it. */
export interface DocumentReads {
  /**
   * The item's text or notes. An item with no such file has no paragraphs. A read that fails
   * rejects.
   */
  text: (id: string, part?: DocumentPart) => Promise<DocumentText>;
  /** The item's synopsis, as its `synopsis.txt` holds it. Empty when it has none. */
  synopsis: (id: string) => Promise<string>;
}

/**
 * Where a compile, or anything else, gets an item's documents: read from the project's files, or
 * held in memory, as an editor holds the ones it changed.
 */
export interface ProjectDocuments {
  /** The documents as promises, which wait for a file that the files hold by its path alone. */
  promises: DocumentReads;
}

/**
 * A document read from its RTF, with the style IDs its markers number and its comments.
 *
 * @param source - The RTF.
 * @param styleIds - The style IDs its style markers number, from its `.styles` file. None by
 *   default.
 * @param comments - Its linked comments, from its `.comments` file. None by default.
 * @param unsupported - What the read of its comments file found that the library does not
 *   know. Nothing by default.
 * @returns The document, each paragraph's runs read into markup.
 */
export function readDocumentText(
  source: string,
  styleIds: string[] = [],
  comments: Comment[] = [],
  unsupported: Unread = newUnread(),
): DocumentText {
  const { paragraphs, ...rich } = readDocumentRtf(source);
  const markup = parseParagraphs(paragraphs.map(({ content }) => content));
  return {
    ...rich,
    paragraphs: paragraphs.map((paragraph, index) => ({ ...paragraph, content: markup[index]! })),
    styleIds,
    comments,
    source,
    unsupported,
  };
}

/**
 * A document as rich text again: its markup written back into runs.
 *
 * @param document - The document.
 * @returns Its settings, fonts, colors and lists, with each paragraph's markup as runs.
 */
export function documentRichText(document: DocumentText): RichDocument {
  const { settings, fonts, colors, lists, listOverrides } = document;
  return {
    settings,
    fonts,
    colors,
    lists,
    listOverrides,
    paragraphs: document.paragraphs.map((paragraph) => ({
      ...paragraph,
      content: markupRuns(paragraph.content),
    })),
  };
}

/** A document's RTF, as a save writes it: its source stays wherever that still reads the same. */
export function documentRtf(document: DocumentText): string {
  return rewriteRichText(document.source, documentRichText(document));
}

/**
 * A document in a font: each part of its text with no font takes the font, and the size where it has
 * none too. All else of its look stays. A document whose every part has a font is itself.
 *
 * @param document - The document.
 * @param fontOf - Gives the font. The one of a new project by default.
 * @returns The document, read from its new RTF.
 */
export function withFont(document: DocumentText, fontOf: FontOf = newTextFont): DocumentText {
  const rich = documentRichText(document);
  if (hasFont(rich)) {
    return document;
  }
  const { styleIds, comments, unsupported } = document;
  const rtf = rewriteRichText(document.source, inTextFont(rich, fontOf()));
  return { ...document, ...readDocumentText(rtf, styleIds, comments, unsupported) };
}

/** A document's RTF, as a write puts it in a file: one that changed has a font. */
export function writtenRtf(document: DocumentText, fontOf?: FontOf): string {
  const rtf = documentRtf(document);
  return rtf === document.source ? rtf : documentRtf(withFont(document, fontOf));
}

/**
 * Whether a comment has formatting of its own: more than lines of words in the font and size that a
 * save gives a new one.
 *
 * @param held - The comment.
 * @returns Whether it has.
 */
export const isFormattedComment = (held: Comment): boolean => !isPlain(documentRichText(held.text));

/** A document as its file reads after a save, so what it holds is what the file says. */
export const readAgain = (document: DocumentText): DocumentText =>
  readDocumentText(documentRtf(document), document.styleIds, document.comments);

/**
 * The documents in a project's folder, which it reads from their files each time a caller asks.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - Where it reads the files from, such as a project's files in memory.
 * @returns The documents, as promises. Its `text` throws when an item's `.comments` file has no
 *   `<Comments>` element.
 */
export function projectDocuments(dir: string, files: MemoryFiles): ProjectDocuments {
  const reads = files.promises;
  return {
    promises: {
      async text(id, part = 'content') {
        const held: (Uint8Array | undefined)[] = [];
        for (const file of documentPaths(dir, id, part)) {
          held.push(await bytesIfThere(reads, file));
        }
        return documentOf(dir, id, part, held);
      },
      async synopsis(id) {
        const file = synopsisFile(dir, id);
        return (await isThere(reads, file)) ? await readTextAsync(reads, file) : '';
      },
    },
  };
}

/** The path of an item's synopsis. */
export const synopsisFile = (dir: string, id: string): string =>
  path.join(itemFolder(dir, id), 'synopsis.txt');

/** The files a document comes from, by their extension. */
export const DOCUMENT_FILES = ['rtf', 'styles', 'comments'];

/** The path of each file that an item's text or notes come from, in the order of their extensions. */
export const documentPaths = (dir: string, id: string, part: DocumentPart): string[] =>
  DOCUMENT_FILES.map((extension) => path.join(itemFolder(dir, id), `${part}.${extension}`));

/** The path inside a project of an item's file that holds its text, notes or synopsis. */
const DOCUMENT_FILE = new RegExp(
  `^Files/Data/[^/]+/(?:(?:content|notes)\\.(?:${DOCUMENT_FILES.join('|')})|synopsis\\.txt)$`,
);

/**
 * Whether a file of a project holds an item's text, notes or synopsis, rather than its media or
 * anything else kept beside them.
 *
 * @param file - The file's path inside the project, such as `Files/Data/<ID>/content.rtf`.
 * @returns Whether it is one of those.
 */
export const isDocumentFile = (file: string): boolean => DOCUMENT_FILE.test(file);

/**
 * A document from the bytes of each of its files, in the order of {@link DOCUMENT_FILES}: none for a
 * file that is not there.
 */
export function documentOf(
  dir: string,
  id: string,
  part: DocumentPart,
  [rtf, styles, commented]: readonly (Uint8Array | undefined)[],
): DocumentText {
  const commentsPath = path.join(itemFolder(dir, id), `${part}.comments`);
  const found = newUnread();
  const comments =
    commented &&
    commentsFile.read(xmlOf(commentsPath, commented, 'Comments', { unread: found }), found);
  // The RTF is Latin-1, and the style IDs UTF-8, as a save writes them.
  const document = rtfIn(path.join(itemFolder(dir, id), `${part}.rtf`), () =>
    readDocumentText(
      rtf === undefined ? '' : latin1Text(rtf),
      styles === undefined ? [] : utf8Text(styles).text.trim().split(','),
      comments?.comments ?? [],
      found,
    ),
  );
  return comments?.version === undefined
    ? document
    : { ...document, commentsVersion: comments.version };
}
