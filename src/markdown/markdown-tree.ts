/**
 * Markdown as blocks of pieces of text, to and from a real Markdown tree (mdast). The parser reads
 * Markdown, and `treeMarkdown` writes it. This only moves between their tree and ours, a paragraph
 * to a block.
 */
import type { AsTyped } from './typed-text.ts';
import type {
  BlockContent,
  List,
  ListItem,
  PhrasingContent,
  Root,
  RootContent,
  Table,
} from 'mdast';
import { codeInRun, isWrittenBack, styledText, UNSTYLED, writtenText } from './styled-text.ts';
import type { EndInFile } from './end-in-file.ts';
import type { StyledMarkdown } from './styled-text.ts';
import type { StyledLook } from './look-styles.ts';
import { withPlainLinkEdges } from './link-edges.ts';
import { codeBlocks } from './code-blocks.ts';
import { cellsOf, heldCode, isCellBreak } from './table-cells.ts';
import { isAsTyped } from './typed-places.ts';
import { itemParts, looseItems } from './list-gaps.ts';
import { heldPlace, numberAt, splitLists, startsInside } from './split-lists.ts';
import { sectionedTree } from './sectioned-tree.ts';
import { readOf, wholeTree } from './whole-tree.ts';
import {
  NO_HTML,
  NO_PLACE,
  LONG_QUOTE,
  NOT_FIRST,
  NOT_HELD,
  NOT_IN_QUOTE,
  NOTE_IN_NOTE,
} from './markdown-refusals.ts';
import type { Alignment } from '../rtf/rich-text.ts';
import type { TextLink } from '../rtf/text-links.ts';
import type { BlockShape } from './style-mapping.ts';
import { NOTE_ADDRESS, PLACE_NAME, wordedNote } from './image-notes.ts';
import { noteText } from './notes-in.ts';
import { webPictureText } from './web-pictures.ts';

/** A piece of text and what it is in Markdown. A note is a place, with no text. */
export interface Atom {
  /** Its text, or a footnote's text, a new picture's file, or nothing for a note's place. */
  value: string;
  /** It is inline code. */
  code?: true;
  /** It is bold. */
  bold?: true;
  /** It is italic. */
  italic?: true;
  /** It is struck through. */
  strike?: true;
  /** The address it links to, when it is a link's text. */
  link?: string;
  /** The title of that link, where it has one, which a project has no place for. */
  linkTitle?: string;
  /** It is a note: a footnote, or the place of one the paragraph already holds. */
  note?: true;
  /** What the place of a note is called, where the note has a name, as a picture has. */
  name?: string;
  /** A note that is a footnote, whose text is the atom's. */
  footnote?: true;
  /** The links in a footnote's text, where it holds any. */
  links?: readonly TextLink[];
  /** A line break inside a paragraph, which is a node of its own. */
  line?: true;
  /** A new picture, whose value is its file. */
  image?: true;
  /** A new annotation or Preserve Formatting, whose value is its text. */
  added?: 'annotation' | 'preserved';
  /** The character style that a run around it gives it. */
  style?: string;
  /**
   * The looks that go on across it, where it is the white space between two texts of the same looks.
   * Its own bold, italic and strike are off, since a mark can't stand beside white space.
   */
  gap?: readonly StyledLook[];
}

/** Where an item starts, with the seal of its words as exported, or a paragraph's block. */
export type Block =
  | {
      /** Always `item`. */
      kind: 'item';
      /** The binder ID of the item whose text follows. */
      item: string;
      /** The seal of the item's words as export read them, when the form carries one. */
      seal?: string;
    }
  | TextBlock;

/** A paragraph's block: what kind of paragraph it is, and its text. */
export interface TextBlock {
  /** Always `text`. */
  kind: 'text';
  /** What kind of paragraph it is: a heading, a quote, a list item, a table cell and so on. */
  shape: BlockShape;
  /** Its text, piece by piece. */
  atoms: Atom[];
  /** It is the first line of a code fence, which Markdown keeps apart from a fence before it. */
  fence?: true;
  /**
   * The style that a classification gives it, which outdoes the style its shape means: a prefix
   * rule's, the format's, or the raw markup style.
   */
  style?: string;
  /** It is raw markup, whose lines are as the file has them. */
  raw?: true;
  /** The styles whose text starts it alike, so that each compiles it to the same text. */
  alike?: string[];
  /** It is an item of a list, with an empty line between it and the next item. */
  loose?: true;
  /** It ends a list, with an empty line between it and a list of the other kind, of bullets or numbers. */
  endsList?: true;
  /** Whether it goes on in the run of its style that the paragraph before it is in. */
  continues?: true;
  /** Whether the next paragraph of its node starts on the line after it. */
  tight?: true;
  /** How many empty lines stand after it, where its own space has to say so. */
  linesAfter?: number;
  /** Whether it is an empty line that is a paragraph of its own. */
  isEmptyLine?: true;
  /** Whether it is an empty line that parts two blocks which the project would join. */
  parts?: true;
  /** The empty lines after it that are paragraphs of their own, where they are held with it. */
  empties?: TextBlock[];
  /** How many empty lines the text of its item starts with, where it is the first block of one. */
  linesFirst?: number;
  /** Where it ends a block of the file that comes in over an item of the project. */
  inFile?: EndInFile;
  /**
   * It is an item of such a list in a new text. It takes no list style, whose own spacing can write
   * no empty line, and a line of space after it.
   */
  spaced?: true;
  /** It is a table cell's, whose column the table's alignment row lines up so. */
  alignment?: Extract<Alignment, 'left' | 'center' | 'right'>;
}

/** Markdown that has no place in a project. */
export class MarkdownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MarkdownError';
  }
}

/** Makes something that may stop on Markdown, and hands what stopped it to `stopped`. */
export function orStop(make: () => void, stopped: (message: string) => void): void {
  try {
    make();
  } catch (error) {
    if (!(error instanceof MarkdownError)) {
      throw error;
    }
    stopped(error.message);
  }
}

/** The comment that starts an item in Markdown, which says whose text follows, and its seal. */
export const itemComment = (id: string, seal?: string) =>
  `<!-- item ${id}${seal === undefined ? '' : ` ${seal}`} -->`;
/** The comment that starts an item, as read. */
const ITEM_COMMENT = /^<!-- item (?<item>\S+)(?: (?<seal>[0-9a-f]+))? -->$/;
/**
 * Markdown as a tree, as the code here reads every Markdown. With `asTyped`, the text is as typed,
 * as a compile that writes no escapes leaves it: an escape keeps its backslash, a character
 * reference stays as it is written, and a line break inside a paragraph is the backslash or the
 * spaces that end its line. No block starts at a place of `begun`, where a line goes on. In the text
 * of an MDX file, each block of code is HTML. Code can hold empty lines, so that text reads whole. A
 * block that a list item holds stands between two parts of the list, as `splitLists` puts it.
 */
export const markdownTree = (
  markdown: string,
  asTyped: AsTyped = false,
  begun: readonly number[] = [],
  isMdx = false,
): Root => splitLists(parsedTree(markdown, asTyped, begun, isMdx));

/** Markdown as a tree, as the parser reads it: each block that a list item holds is in its item. */
export function parsedTree(
  markdown: string,
  asTyped: AsTyped = false,
  begun: readonly number[] = [],
  isMdx = false,
): Root {
  return isMdx || begun.length > 0
    ? wholeTree(markdown, asTyped, begun, isMdx)
    : sectionedTree(markdown, readOf(asTyped));
}

/** A footnote's text, and the links in it, as its atom holds them. */
export type NoteText = Pick<Atom, 'value' | 'links'>;

/**
 * The text of a Markdown's footnotes, by identifier, or what stops one that holds more than a
 * project's footnote can.
 */
export type Notes = Map<string, NoteText | MarkdownError>;

/** The text of the footnote a reference names. One that a project can't hold stops. */
function noteAt(notes: Notes, identifier: string): NoteText {
  const note = notes.get(identifier) ?? new MarkdownError(NOTE_IN_NOTE);
  if (note instanceof MarkdownError) {
    throw note;
  }
  return note;
}

/** A tree's inline nodes as atoms, each with what the nodes around it make it. */
export function readAtoms(
  nodes: PhrasingContent[],
  notes: Notes,
  styled: StyledMarkdown,
  around: Omit<Atom, 'value'> = {},
): Atom[] {
  const atoms: Atom[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        atoms.push(...styledText(node, styled, around));
        break;
      case 'break':
        atoms.push({ value: '\n', line: true });
        break;
      case 'inlineCode': {
        const code = styled.inCell ? { ...node, value: heldCode(node.value) } : node;
        // Text as typed keeps its backticks, so it holds a code span that the style would change.
        atoms.push(
          ...(styled.codeAsText === 'all' ||
          ((styled.keepsEscapes || styled.codeAsText === 'unwritten') &&
            !isWrittenBack(code, styled.markdown))
            ? writtenText(node, styled, around)
            : [{ ...around, ...codeInRun(node, styled), value: code.value }]),
        );
        break;
      }
      case 'emphasis':
        atoms.push(...readAtoms(node.children, notes, styled, { ...around, italic: true }));
        break;
      case 'strong':
        atoms.push(...readAtoms(node.children, notes, styled, { ...around, bold: true }));
        break;
      case 'delete':
        atoms.push(...readAtoms(node.children, notes, styled, { ...around, strike: true }));
        break;
      case 'link':
        atoms.push(
          ...readAtoms(node.children, notes, styled, {
            ...around,
            link: node.url,
            ...(node.title ? { linkTitle: node.title } : {}),
          }),
        );
        break;
      case 'footnoteReference':
        atoms.push({ ...noteAt(notes, node.identifier), note: true, footnote: true });
        break;
      case 'image': {
        if (node.url === NOTE_ADDRESS) {
          const name = node.alt === PLACE_NAME ? '' : node.alt;
          atoms.push({ value: '', note: true, ...(name && { name }) });
        } else {
          atoms.push(wordedNote(node) ?? { ...around, value: webPictureText(node) });
        }
        break;
      }
      default:
        // HTML is what is left: the parser gives each reference as its link or its picture.
        if (
          node.type !== 'html' ||
          (!isAsTyped(node, styled.typed ?? []) &&
            (!styled.keepsCellBreaks || !styled.inCell || !isCellBreak(node)))
        ) {
          throw new MarkdownError(NO_HTML);
        }
        atoms.push(...writtenText(node, styled, around));
    }
  }
  return atoms;
}

const textBlock = (
  shape: BlockShape,
  children: PhrasingContent[],
  notes: Notes,
  styled: StyledMarkdown,
): TextBlock => ({
  kind: 'text',
  shape,
  atoms: withPlainLinkEdges(readAtoms(children, notes, styled)),
});

/** The paragraphs a container holds, each a block of this shape. Anything else stops. */
function paragraphsOf(
  children: BlockContent[] | ListItem['children'],
  shape: BlockShape,
  notes: Notes,
  styled: StyledMarkdown,
): TextBlock[] {
  return children.map((child) => {
    if (child.type !== 'paragraph') {
      throw new MarkdownError(shape.kind === 'list' ? NOT_FIRST : NOT_IN_QUOTE);
    }
    return textBlock(shape, child.children, notes, styled);
  });
}

/** The paragraphs of a list item as one, with a line break between each two of them. */
const oneItem = ([first, ...more]: TextBlock[]): TextBlock => ({
  ...first!,
  atoms: [
    ...first!.atoms,
    ...more.flatMap(({ atoms }): Atom[] => [{ value: '\n', line: true }, ...atoms]),
  ],
});

/** The items of a list and of the lists in it, each a block. An empty one is an item with no words. */
function itemsOf(list: List, notes: Notes, styled: StyledMarkdown, level = 0): TextBlock[] {
  const isOrdered = list.ordered === true;
  let isFirst = true;
  /** The shape of the next item with words. The first one says where its list starts, if not at 1. */
  const shapeAt = (at: number): BlockShape => {
    const start = isFirst ? (numberAt(list, at) ?? 1) : 1;
    isFirst = false;
    return { kind: 'list', ordered: isOrdered, level, ...(start === 1 ? {} : { start }) };
  };
  return list.children.flatMap((item, at) =>
    item.children.length === 0
      ? [textBlock(shapeAt(at), [], notes, styled)]
      : itemParts(item, styled.partsItems).flatMap(([first, ...more]) =>
          first!.type === 'list'
            ? itemsOf(first, notes, styled, level + 1)
            : [oneItem(paragraphsOf([first!, ...more], shapeAt(at), notes, styled))],
        ),
  );
}

/**
 * A table's cells as blocks: one for each of a cell's paragraphs, in reading order. With
 * `keepsCellBreaks`, a line break in HTML parts no paragraphs, since the compile writes the paragraphs
 * of a cell on one line, with a space between them.
 */
function readTable({ align, children }: Table, notes: Notes, styled: StyledMarkdown): Block[] {
  const inCell = { ...styled, inCell: true };
  return children.flatMap((tableRow, row) =>
    cellsOf(tableRow, children[0]!.children.length).flatMap((cell, column) => {
      const parts: PhrasingContent[][] = [[]];
      for (const node of cell.children) {
        if (isCellBreak(node) && !styled.keepsCellBreaks && !isAsTyped(node, styled.typed ?? [])) {
          parts.push([]);
        } else {
          parts.at(-1)!.push(node);
        }
      }
      const alignment = align?.[column];
      return parts.map((nodes, part) => ({
        ...textBlock({ kind: 'cell', row, column, part }, nodes, notes, inCell),
        ...(alignment ? { alignment } : {}),
      }));
    }),
  );
}

/** The blocks that a list item of a project holds in no form. */
const NOT_IN_ITEM: ReadonlySet<RootContent['type']> = new Set([
  'heading',
  'table',
  'thematicBreak',
  'html',
]);

/** Whether a block is a quote of more than one paragraph, which the compile writes in a list item as two. */
export const isLongQuote = (node: RootContent): boolean =>
  node.type === 'blockquote' && node.children.length > 1;

/** The blocks one top-level node reads as. */
export function blocksOf(
  node: RootContent,
  notes: Notes,
  styled: StyledMarkdown = UNSTYLED,
): Block[] {
  const held = heldPlace(node);
  const inList = held === undefined ? {} : { inList: held.level };
  if (held !== undefined && NOT_IN_ITEM.has(node.type)) {
    throw new MarkdownError(NOT_HELD);
  }
  if (held !== undefined && isLongQuote(node)) {
    throw new MarkdownError(LONG_QUOTE);
  }
  if (held !== undefined && startsInside(node)) {
    throw new MarkdownError(NOT_FIRST);
  }
  switch (node.type) {
    case 'heading':
      return [textBlock({ kind: 'heading', depth: node.depth }, node.children, notes, styled)];
    case 'paragraph':
      return [textBlock({ kind: 'paragraph', ...inList }, node.children, notes, styled)];
    case 'blockquote':
      return paragraphsOf(node.children, { kind: 'quote', ...inList }, notes, styled);
    case 'list':
      return looseItems(node, itemsOf(node, notes, styled), styled.partsItems);
    case 'table':
      return readTable(node, notes, styled);
    case 'footnoteDefinition':
      noteText(node);
      return [];
    case 'definition':
      return [];
    case 'code':
      return codeBlocks(node, held?.level);
    case 'html': {
      const { item, seal } = ITEM_COMMENT.exec(node.value)?.groups ?? {};
      if (item === undefined) {
        throw new MarkdownError(`"${node.value}" has no place. ${NO_HTML}`);
      }
      return [{ kind: 'item', item, ...(seal === undefined ? {} : { seal }) }];
    }
    default:
      throw new MarkdownError(NO_PLACE);
  }
}
