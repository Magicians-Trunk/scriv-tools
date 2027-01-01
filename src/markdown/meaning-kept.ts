/**
 * Whether a project holds all that a block of Markdown means. A project's paragraphs have no form
 * for some of it, such as a link's title, a hard line break or a list that starts at 3. Two lists
 * or quotes in a row become one in a project, as their paragraphs take one form. The classification
 * takes such a block in as raw markup, so that the compile writes it as it stands.
 */
import { holdsBold, joinsCode, lookLoss, struckLoss } from './look-losses.ts';
import { listLoss } from './list-losses.ts';
import { firstOf } from './raw-reasons.ts';
import { ALERT_LINE } from './alert-line.ts';
import { itemMark } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { Blockquote, Code, Heading, Image, Nodes, RootContent, Table } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import {
  escapeMarks,
  isEmphasisEscaped,
  unescapeEmphasis,
  withoutCompileEscapes,
} from '../rtf/markdown-escapes.ts';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { isHeldAddress } from '../rtf/link-target.ts';
import { FENCE_CHARACTERS, isLanguage } from './fence-languages.ts';
import { codeShape, keepsFenceWords } from './fence-words.ts';
import { same } from '../rtf/rich-text.ts';
import { standsAsCompiled } from './one-row-tables.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { RawReason } from './raw-reasons.ts';
import { heldPlace } from './split-lists.ts';
import type { StyleRoles } from './style-mapping.ts';
import { isCellBreak } from './table-cells.ts';
import { isAsTyped, piecesOf, spanOf } from './typed-places.ts';
import type { StyledRun } from './typed-places.ts';
import { isWebPicture, webPictureText } from './web-pictures.ts';

/** What the check of a file's blocks reads. */
export interface MeaningReading {
  /** The Markdown that the nodes stand in. */
  body: string;
  roles: StyleRoles;
  /** The look that the style of the block gives its text in the project. */
  given: Pick<CharacterFormat, 'bold' | 'italic'>;
  /** Whether the compile writes bold and italics that no style gives, but none in code. */
  scripts: boolean;
  /** Whether the compile escapes Markdown's punctuation in the text. */
  escapes: boolean;
  /** Whether the compile escapes a star and an underscore in the text, and no other mark. */
  escapesEmphasis: boolean;
  /** The styles whose bold or italic look the compile writes as marks around their text. */
  looksMarked: ReadonlySet<string | undefined>;
  /** Whether the compile writes marks around struck text. */
  writesStruck: boolean;
  /** How the compile writes lists and tables, where that is not as Scrivener does. */
  markdown?: MarkdownStyle | undefined;
  /** The footnotes whose text the project keeps whole, by identifier. */
  notes: ReadonlySet<string>;
  /** The places of text in styles that keep it as typed, which a project holds with its marks. */
  typed: readonly BlockPlace[];
  /** The runs of text in a character style, each with the text that the style writes around it. */
  runs: readonly StyledRun[];
  /** Where the own text of the block's first paragraph starts, after the text that its style writes. */
  ownFrom: number | undefined;
  /** Whether each line of a quote is a paragraph, which the compile writes on a line of its own. */
  quotesByLine: boolean;
  /** Whether the nodes are those of an MDX file. */
  isMdx?: boolean;
}

/** A line of code that reads as a fence, which can end the fence that the compile writes. */
const FENCE_LINE = new RegExp(`^ {0,3}${FENCE_CHARACTERS}`, 'm');

/** Such a line in an MDX file, where any indent can stand before a fence. */
const MDX_FENCE_LINE = new RegExp(`^[ \\t]*${FENCE_CHARACTERS}`, 'm');

/** An empty line at the start or the end of code, which the compile leaves out. */
const EDGE_EMPTY_LINE = /^[ \t]*\n|\n[ \t]*$/;

/** A character reference, such as `&lt;`. */
export const REFERENCE = /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/i;

/** An escaped character in Markdown. */
export const ESCAPED = /\\([!-/:-@[-`{-~])/g;

/**
 * Whether text holds an escape or a character reference that the compile does not write there, such
 * as the escape in `a 1\\. x`, or `&lt;`, whose character the compile escapes.
 */
function losesEscape({ start, end }: BlockPlace, body: string): boolean {
  const before = body.slice(body.lastIndexOf('\n', start - 1) + 1, start);
  const left = withoutCompileEscapes(body.slice(start, end), before);
  return REFERENCE.test(left) || left.search(ESCAPED) !== -1;
}

/** Whether Markdown has no star and no underscore that the compile escapes. */
const isUnescaped = (markdown: string) => escapeMarks(markdown, 'emphasis') === markdown;

/** What the compile writes otherwise of a table: the place of its rows, or a cell with no heading. */
function tableLoss(table: Table): RawReason | undefined {
  if (!standsAsCompiled(table)) {
    return 'tableRows';
  }
  return table.children.some(({ children }) => children.length > table.align!.length)
    ? 'tableCells'
    : undefined;
}

/** Where a heading's own text stands, from its first inline node to its last. */
const inside = ({ children }: Heading) => ({
  start: children[0]!.position!.start,
  end: children.at(-1)!.position!.end,
});

/**
 * Whether a picture on the web reads in a file as the words that a project holds of it. A picture that
 * names its address through a definition takes the address itself, as a link does.
 */
const isOwnWords = (picture: Image, source: string): boolean =>
  !source.endsWith(')') || webPictureText(picture) === source;

/** Whether a block is an alert: a quote whose first line names its kind, and nothing else. */
export const isAlert = (node: Nodes, body: string): node is Blockquote =>
  node.type === 'blockquote' && ALERT_LINE.test(textOf(node, body));

/**
 * Whether a project holds an alert: in a style that writes its first line, as text as typed, or in a
 * format that writes each line of a quote on a line of its own.
 */
function keepsAlert(node: Blockquote, reading: MeaningReading): boolean {
  const { body, escapes, ownFrom = 0, quotesByLine, typed } = reading;
  const { start, end } = spanOf(node);
  const [line] = ALERT_LINE.exec(body.slice(start, end))!;
  return (
    (quotesByLine && !escapes) ||
    ownFrom >= start + line.trimEnd().length ||
    node.children.every((child) => isAsTyped(child, typed))
  );
}

/** An address of characters that Markdown reads as they are, with no check. */
const BARE = /^[\w.~!*'@$+,;=:/?#%-]*$/;

/**
 * Whether Markdown reads a link to an address without angle brackets, as the compile writes it. One
 * with a space in it is no link then.
 */
function isWrittenBare(address: string): boolean {
  if (BARE.test(address)) {
    return true;
  }
  return fromMarkdown(`[a](${address})`).children.some(
    (node) =>
      node.type === 'paragraph' &&
      node.children.some((each) => each.type === 'link' && each.url === address),
  );
}

/** Whether a code block's fence says more than a language. */
const saysMore = (code: Code): boolean => codeShape(code, isLanguage).fenceLine === true;

/** What a project can't hold of a block, whatever the nodes in it mean, if anything. */
function blockLoss(node: Nodes, reading: MeaningReading): RawReason | undefined {
  const { body, roles, looksMarked } = reading;
  switch (node.type) {
    case 'paragraph':
    case 'tableCell':
      return joinsCode(node) ? 'codeBeside' : undefined;
    case 'heading':
      // The compile writes nothing for an empty heading, and a heading on one line alone.
      if (node.children.length === 0) {
        return 'noText';
      }
      return firstOf(
        [looksMarked.has(roles.headings[node.depth]), 'headingLook'],
        [roles.looks?.bold === undefined && holdsBold(node.children), 'headingBold'],
        [textOf({ position: inside(node) }, body).includes('\n'), 'headingLines'],
        [joinsCode(node), 'codeBeside'],
      );
    case 'blockquote':
      return firstOf(
        [node.children.length === 0, 'noText'],
        [looksMarked.has(roles.quote), 'headingLook'],
        [isAlert(node, body) && !keepsAlert(node, reading), 'alert'],
      );
    case 'list':
      return listLoss(node, reading.markdown ?? {});
    case 'code':
      return firstOf(
        [node.value.trim() === '', 'noText'],
        [saysMore(node) && !keepsFenceWords(node, textOf(node, body)), 'codeWords'],
        [(reading.isMdx ? MDX_FENCE_LINE : FENCE_LINE).test(node.value), 'codeFence'],
        [EDGE_EMPTY_LINE.test(node.value), 'codeEdge'],
      );
    case 'table':
      return tableLoss(node);
    default:
      return undefined;
  }
}

/** What a project can't hold of one node, whatever the nodes in it mean, if anything. */
function ownLoss(node: Nodes, reading: MeaningReading): RawReason | undefined {
  const { body, roles, scripts, escapes, escapesEmphasis, notes, typed, writesStruck } = reading;
  switch (node.type) {
    case 'break':
      return 'hardBreak';
    case 'delete':
      return roles.looks?.strike === undefined && !writesStruck
        ? 'struck'
        : struckLoss(node, reading);
    case 'definition':
      return 'definition';
    case 'link':
      // The compile writes nothing for a link, a quote or code with no text.
      return firstOf(
        [Boolean(node.title), 'linkTitle'],
        [node.children.length === 0, 'noText'],
        [!isHeldAddress(node.url) || !isWrittenBare(node.url), 'linkAddress'],
      );
    case 'image':
      // A project holds a picture on the web as its words, which the compile escapes.
      return isWebPicture(node) &&
        !escapes &&
        isOwnWords(node, textOf(node, body)) &&
        (!escapesEmphasis || isUnescaped(textOf(node, body)))
        ? undefined
        : 'picture';
    case 'inlineCode':
      // Text as typed holds such a code span with its backticks.
      return node.value.includes('`') &&
        (escapes || (escapesEmphasis && !isUnescaped(textOf(node, body))))
        ? 'codeMark'
        : undefined;
    case 'strong':
    case 'emphasis':
      return scripts || (roles.strong ?? roles.emphasis) !== undefined
        ? lookLoss(node, reading)
        : undefined;
    case 'text':
      return piecesOf(spanOf(node), typed).every(
        (piece) =>
          piece.isTyped ||
          ((!escapes || !losesEscape(piece, body)) &&
            (!escapesEmphasis || isEmphasisEscaped(body.slice(piece.start, piece.end)))),
      )
        ? undefined
        : 'escapes';
    case 'html':
      // The compile writes the paragraphs of a cell on one line, and escapes a break that is text.
      return escapes && isCellBreak(node) ? 'html' : undefined;
    case 'footnoteReference':
    case 'footnoteDefinition':
      return notes.has(node.identifier) ? undefined : 'footnote';
    default:
      return blockLoss(node, reading);
  }
}

/** A node's Markdown. */
const textOf = ({ position }: Pick<Nodes, 'position'>, body: string) =>
  body.slice(position!.start.offset, position!.end.offset);

/** What a project can't hold of a node and the nodes in it, if anything. */
export function meaningLoss(node: Nodes, reading: MeaningReading): RawReason | undefined {
  if (node.type !== 'heading' && isAsTyped(node, reading.typed)) {
    return undefined;
  }
  const own = ownLoss(node, reading);
  return own ?? ('children' in node ? firstLoss(node.children, reading) : undefined);
}

/** What a project can't hold of the first of some nodes that loses any of its meaning, if one does. */
export function firstLoss(nodes: readonly Nodes[], reading: MeaningReading): RawReason | undefined {
  for (const node of nodes) {
    const loss = meaningLoss(node, reading);
    if (loss !== undefined) {
      return loss;
    }
  }
  return undefined;
}

/** The mark that starts a list, with the character that tells it from others: its bullet, or what ends its number. */
const LIST_MARK = /^\d*([-+*.)])/;

/**
 * Whether a list would become one with a list beside it, whose marks are those that the compile
 * writes in a style.
 */
export function isListBeside(
  node: RootContent,
  beside: RootContent | undefined,
  body: string,
  style: MarkdownStyle = {},
): boolean {
  if (node.type !== 'list' || beside?.type !== 'list' || !joinsBefore(node, beside)) {
    return false;
  }
  const written = itemMark(style, node.ordered ? 1 : undefined);
  return LIST_MARK.exec(textOf(beside, body))![1] === written.at(-1);
}

/**
 * Whether a block joins the one before it, as both are lists of one kind, quotes, tables, or code in
 * one language. Two that stand at different depths of a list are apart.
 */
export function joinsBefore(node: RootContent, before: RootContent | undefined): boolean {
  if (before === undefined || heldPlace(node)?.level !== heldPlace(before)?.level) {
    return false;
  }
  switch (node.type) {
    case 'list':
      return before.type === 'list' && before.ordered === node.ordered;
    case 'blockquote':
    case 'table':
      return before.type === node.type;
    case 'code':
      return (
        before.type === 'code' && same(codeShape(before, isLanguage), codeShape(node, isLanguage))
      );
    default:
      return false;
  }
}

/** The footnotes that blocks refer to, by identifier. */
export const notesReferredTo = (nodes: readonly Nodes[]): string[] =>
  nodes.flatMap((node) => [
    ...(node.type === 'footnoteReference' ? [node.identifier] : []),
    ...('children' in node ? notesReferredTo(node.children) : []),
  ]);

/**
 * The footnotes whose text a project keeps whole, by identifier: each a paragraph of plain text and links in
 * one part of the file with each reference to it, and with one at least.
 *
 * @param nodes - The file's top-level blocks.
 * @param reading - The file's Markdown, and what the compile escapes in it.
 * @param partOf - Which part of the file a place is in, by the number of the part.
 */
export function keptNotes(
  nodes: readonly RootContent[],
  reading: NoteReading,
  partOf: (place: number) => number,
): Set<string> {
  const parts = new Map<string, Set<number>>();
  const plain = new Set<string>();
  const look = (node: Nodes, part: number) => {
    if (node.type === 'footnoteReference' || node.type === 'footnoteDefinition') {
      parts.set(node.identifier, (parts.get(node.identifier) ?? new Set()).add(part));
    }
    if (node.type === 'footnoteDefinition' && isPlainNote(node.children, reading)) {
      plain.add(node.identifier);
    }
    if ('children' in node) {
      node.children.forEach((child) => look(child, part));
    }
  };
  for (const node of nodes) {
    look(node, partOf(node.position!.start.offset!));
  }
  const referred = new Set(notesReferredTo(nodes));
  return new Set([...plain].filter((note) => referred.has(note) && parts.get(note)!.size === 1));
}

/** What the check of a footnote's text reads. */
type NoteReading = Pick<MeaningReading, 'body' | 'escapes' | 'escapesEmphasis'>;

/** A line end in a footnote, with the indent of the next line. */
const NOTE_LINE_END = /\n[ \t]*/g;

/**
 * Whether the compile writes a footnote's text as the file has it. A footnote holds its text with no
 * escapes and no character references, and the compile writes back only those of its own.
 */
function isPlainText(node: Nodes, { body, escapes, escapesEmphasis }: NoteReading): boolean {
  if (node.type !== 'text') {
    return false;
  }
  const source = textOf(node, body).replaceAll(NOTE_LINE_END, '\n');
  return escapes || node.value === (escapesEmphasis ? unescapeEmphasis(source) : source);
}

/** Whether a node is a link that a footnote holds: plain words, with no title. */
const isPlainLink = (node: Nodes, reading: NoteReading) =>
  node.type === 'link' &&
  !node.title &&
  node.children.every(
    (child) => isPlainText(child, reading) && textOf(child, reading.body) !== node.url,
  );

/** Whether a footnote's text is one paragraph of plain text and plain links. */
const isPlainNote = (children: readonly RootContent[], reading: NoteReading) =>
  children.length === 1 &&
  children[0]!.type === 'paragraph' &&
  children[0].children.every((node) => isPlainText(node, reading) || isPlainLink(node, reading));
