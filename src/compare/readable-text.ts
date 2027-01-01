/**
 * One file of a project as readable text, for git to diff: what a comparison of two versions reads
 * of the file, a line for each paragraph, title or value. What a comparison never shows, such as the
 * stamps of a save, is not in the text.
 */
import * as path from 'pathe';
import { namedFields } from '../binder/binder-compare.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { readDocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { latin1Bytes, latin1Text, utf8Text } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { checksumOf } from '../project/search-index.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { pictureBytes } from '../rtf/rich-text-pictures.ts';
import type { Picture } from '../rtf/rich-text.ts';
import { readRtfSyntax } from '../rtf/rtf-syntax.ts';
import { firstWord } from '../rtf/rtf-text.ts';
import { binderTitle, derivedTitle } from '../project/project.ts';
import { isProjectFile } from '../project/project-names.ts';
import type { Scrivx } from '../project/scrivx.ts';
import { projectSettings } from './project-compare.ts';
import { readScrivx } from './scrivx-merge.ts';
import { plainText } from './text-compare.ts';
import { heldValues } from './value-compare.ts';

/** The pattern of a title's line in the text of a `.scrivx` file, as git's `xfuncname` takes it. */
export const TITLE_LINE = '^(#+ .*)$';

/** The heading of the project's settings, after the binder. */
const SETTINGS_HEADING = '# Project settings';

/**
 * The marks that git leaves around a conflict, each on a line of its own, in order. A line of a
 * page's text ends with a backslash or a word of RTF, so no text of a page has the bare middle line.
 */
const CONFLICT = /^<{7}(?: .*)?$[^]*^={7}\r?$[^]*^>{7}(?: .*)?$/m;

/** What can follow the end of an RTF file: blanks. */
const AFTER_RTF = /^\s*$/;

/** How many digits of a picture's checksum its line has. */
const SHORT_CHECKSUM = 10;

/** The project's styles, which a file on its own does not have. */
const NO_STYLES = { styles: [], files: memoryFiles() };

/** Whether RTF is whole: one group, which closes, with nothing after it. */
function isWholeRtf(rtf: string): boolean {
  const [page, ...after] = readRtfSyntax(rtf);
  const whole = page?.kind === 'group' && firstWord(page) === 'rtf' && !page.open;
  return whole && after.every((token) => token.kind === 'text' && AFTER_RTF.test(token.text));
}

/** A picture's checksum, in short: of its file, or of its RTF where the library reads no file in it. */
function pictureChecksum(picture: Picture): string {
  const file = pictureBytes(picture);
  return checksumOf(file.length > 0 ? file : latin1Bytes(picture.rtf)).slice(0, SHORT_CHECKSUM);
}

/** What a node holds besides words, a line for each. */
function nodeLines(node: MarkupNode): string[] {
  switch (node.kind) {
    case 'link':
      return [
        `  [link] ${markupText(node.content)}: ${linkAddress(node.target)}`,
        ...heldLines(node.content),
      ];
    case 'picture':
      return [`  [picture] ${node.picture.name ?? 'no name'}: ${pictureChecksum(node.picture)}`];
    case 'image':
      return [`  [image] ${node.path}`];
    case 'footnote':
    case 'annotation':
    case 'preserved':
      return [`  [${node.kind}] ${markupText(node.content)}`, ...heldLines(node.content)];
    default:
      return [];
  }
}

/** What a paragraph holds besides its words, a line for each: notes, links, pictures and images. */
const heldLines = (nodes: readonly MarkupNode[]): string[] => nodes.flatMap(nodeLines);

/** The paragraphs of a page's text or notes, a line for each, with what each holds under it. */
function pageLines(rtf: string): string[] {
  const document = readDocumentText(rtf);
  return readParagraphs(NO_STYLES, document).flatMap(({ paragraph, text }) => [
    plainText(text),
    ...heldLines(document.paragraphs[paragraph]!.content),
  ]);
}

/** Each value that a thing holds, a line for each. An empty list has none. */
const valueLines = (value: object): string[] =>
  heldValues(value).map(
    ({ path: keys, value: held }) => `${keys.join('.')}: ${JSON.stringify(held)}`,
  );

/** Items and those under them: the title of each, marked with its depth, then its ID and fields. */
const itemLines = (project: Scrivx, items: readonly BinderItem[], depth = 1): string[] =>
  items.flatMap((item) => [
    `${'#'.repeat(depth)} ${binderTitle(item) ?? derivedTitle(item.type, '', [])}`,
    ...valueLines({ id: item.id, ...namedFields(project, item) }),
    ...itemLines(project, item.children, depth + 1),
  ]);

/** The binder of a project's `.scrivx` file, then the project's settings. */
function scrivxLines(project: Scrivx): string[] {
  return [
    ...itemLines(project, project.binder),
    SETTINGS_HEADING,
    ...valueLines(projectSettings(project)),
  ];
}

/** Lines as the text of a file. */
const textOf = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join('');

/**
 * One file of a project as readable text: the text or notes of a page, or the `.scrivx` file. Any
 * other file, such as a synopsis, is text as it is.
 *
 * @param file - The file's path or name, whose extension says what it is.
 * @param bytes - The file's bytes.
 * @returns The text, or `undefined` for a file that is not whole: one with the marks of a conflict,
 *   RTF that does not close, or another file with bytes that are not UTF-8.
 * @throws XmlFormatError When the file is a `.scrivx` file that does not read as one.
 */
export function readableText(file: string, bytes: Uint8Array): string | undefined {
  const { text, utf8 } = utf8Text(bytes);
  if (isProjectFile(file)) {
    return utf8 && !CONFLICT.test(text) ? textOf(scrivxLines(readScrivx(text))) : undefined;
  }
  if (path.extname(file) !== '.rtf') {
    return utf8 ? text : undefined;
  }
  const rtf = latin1Text(bytes);
  return isWholeRtf(rtf) && !CONFLICT.test(rtf) ? textOf(pageLines(rtf)) : undefined;
}
