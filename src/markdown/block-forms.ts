/**
 * What each block of a Markdown file comes in as, so that two texts of one file compare by what they
 * mean to the project, and not by the form that the compile writes.
 */
import { isAlertText } from './alert-line.ts';
import { meantStyle } from './block-style.ts';
import { blocksByNode } from './classified-blocks.ts';
import type { CompileWriting } from './compile-writing.ts';
import { classifyFile } from './classify-folder.ts';
import type { ClassifiedFile, ClassifiedSection } from './classify-folder.ts';
import { isFilledText } from './filled-text.ts';
import type { FilledPiece } from './filled-text.ts';
import { fileTree } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { indentBefore } from './raw-lines.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { lostWordsIn, writtenColumns } from './held-losses.ts';
import { inOwnMarks, listInMarks } from './own-marks.ts';
import { goesOn, heldPlace } from './split-lists.ts';
import type { TextBlock } from './markdown-tree.ts';
import { spanOf } from './typed-places.ts';
import { withHashes } from './underlined-headings.ts';
import { linesWithBlocks, looksByLine, quoteParts } from './own-lines.ts';
import { softWraps, wrapsJoined } from './soft-wraps.ts';
import type { WrapReading } from './soft-wraps.ts';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import { formBlocks, partedStarts } from './parted-blocks.ts';
import { notesReferredTo } from './meaning-kept.ts';
import type { Paragraph, RootContent } from 'mdast';
import { addressesPut, ownText } from './block-text.ts';
import {
  compiledWords,
  readAtoms,
  withoutEmpty,
  withoutReferences,
  EMPTY_AROUND,
  evenText,
  holdsLiteral,
  compiledAtoms,
  plainOf,
  alignmentsOf,
  readAlone,
  wrapReading,
} from './block-words.ts';
import type { HeldReading } from './block-words.ts';

/** A top-level block of a file: its place, what it comes in as, and its paragraphs' plain text. */
export interface Form {
  start: number;
  end: number;
  /** What it comes in as, with the compile's own changes to text made, as JSON. */
  form: string;
  /** Its Markdown, with the compile's own changes to text made. */
  markdown: string;
  /** Its Markdown as the file has it, with the soft wraps that come in as a space joined. */
  own: string;
  /** How many spaces before a fence are not in `own`. They stand before each line of its code. */
  indent: number;
  /** Of a list, the same with the marks and the columns of the compile. */
  inMarks?: string;
  heading: boolean;
  /** How many list items it stands in. */
  level: number;
  /** The columns that the compile writes before it for those items. */
  columns: number;
  /** Whether it is a line of a paragraph, in a format that writes each paragraph on its own line. */
  isLine: boolean;
  /** Whether it starts a section, and a line break alone stands between it and the section above. */
  isAfterBreak?: boolean;
  /** Whether it is HTML, which an empty line ends. */
  isHtml: boolean;
  /** Whether it is a quote. */
  isQuote: boolean;
  /** Whether it comes in as raw markup. */
  isRaw: boolean;
  /**
   * Whether the project would join it to the text beside it. A list is raw markup then, and an empty
   * paragraph parts any other block.
   */
  apart: boolean;
  /**
   * Whether the check of the project's compile says if the project can hold it beside its
   * neighbours: a list or a table.
   */
  isChecked: boolean;
  /** The form of each of its paragraphs, which `form` joins. */
  parts: string[];
  /** The plain text of each of its paragraphs, without the text that a section layout writes. */
  texts: string[];
  /** The section that it is in, by its number in the file, where a section layout fits there. */
  section?: number;
  /** The title that the section's layout writes in it, where it writes one. */
  title?: string;
  /** Whether the section's layout writes all of it. */
  layoutOnly?: boolean;
  /** Where the compile filled a placeholder in: the block in pieces, by each way to compare it. */
  filled?: FilledForm;
}

/** A block of the compiled file in pieces, each placeholder with its value. */
interface FilledForm {
  /** Its Markdown. */
  text: FilledPiece[];
  /** Its `form`, where the pieces of it are known. */
  form?: FilledPiece[];
}

/** What a section layout writes in a block of the file. */
type LayoutText = Pick<Form, 'section' | 'title' | 'layoutOnly'> & {
  /** Where the item's own text stands in the block, where the layout writes any of the block. */
  own?: BlockPlace;
};

/** How many spaces stand before a code block that no list item holds. Code by its indent starts with it. */
const fenceIndent = (text: string, node: RootContent, start: number): number =>
  node.type === 'code' && heldPlace(node) === undefined ? indentBefore(text, start) : 0;

/** Some lines with up to a number of spaces and tabs less before each. */
const withoutIndent = (text: string, indent: number): string =>
  text.replaceAll(new RegExp(`^[ \\t]{0,${indent}}`, 'gm'), '');

/** What the layout of a block's section writes in the block. */
function layoutText(
  sections: readonly ClassifiedSection[],
  text: string,
  { start, end }: BlockPlace,
): LayoutText {
  const section = sections.findIndex(({ place }) => place.start <= start && start < place.end);
  const { text: own, title } = sections[section]!;
  if (own === undefined) {
    return {};
  }
  const inner = { start: Math.max(start, own.start), end: Math.min(end, own.end) };
  const titled = title !== undefined && text.slice(start, inner.start).includes(title);
  return {
    section,
    ...(titled ? { title } : {}),
    layoutOnly: inner.start >= inner.end,
    ...(inner.start > start || inner.end < end ? { own: inner } : {}),
  };
}

/** Whether each line of a node comes in as a paragraph, by the style that its classification gives it. */
function isInLines(
  node: RootContent,
  construct: ClassifiedConstruct | undefined,
  writing: CompileWriting,
): node is Paragraph {
  if (node.type !== 'paragraph' || construct === undefined || construct.apart) {
    return false;
  }
  const { style } = construct;
  return writing.ownLines('style' in style ? style.style : undefined);
}

/**
 * A file's text as its lines come in, in a format that writes each paragraph on its own line: bold
 * and italic text that goes over a line end has its marks on each line. Raw markup stays as it is.
 */
export function withLooksByLine(
  { reading, writing }: HeldReading,
  file: string,
  text: string,
): string {
  if (!writing.ownLines(undefined)) {
    return text;
  }
  const from = frontMatter(text).end;
  const body = text.slice(from);
  const { constructs } = classifyFile(reading, file, text, { notesAnywhere: true });
  const { constructAt } = wrapReading(text, from, constructs, writing);
  const lines = fileTree(file, body, [], lostWordsIn(constructs, from)).children.filter((node) => {
    const construct = constructAt(from + node.position!.start.offset!);
    return isInLines(node, construct, writing) && construct?.style.by !== 'raw';
  });
  return text.slice(0, from) + looksByLine(body, lines);
}

/** The read of a file's text for the forms of its blocks. */
interface FormsReading {
  held: HeldReading;
  file: string;
  text: string;
  /** Where the text after the front matter starts. */
  from: number;
  /** Whether the compile wrote the text, which then has the compile's own changes already. */
  isCompiled: boolean;
  sections: readonly ClassifiedSection[];
  /** Where each block starts that the project would join to the text beside it. */
  apart: ReadonlySet<number>;
  wrapping: WrapReading;
}

/** A top-level node of a file, or one of its lines, with the blocks that it comes in as. */
interface NodePart {
  /** Where it starts in the text after the front matter. */
  start: number;
  end: number;
  blocks: TextBlock[];
  isLine: boolean;
}

/** The line ends that a text ends with. */
const LINES_END = /\n*$/;

/** The parts of a node that come in apart: its lines, where each is a paragraph, or the whole node. */
function partsOf(
  { held, file, from, isCompiled, wrapping }: FormsReading,
  node: RootContent,
  blocks: TextBlock[],
): NodePart[] {
  const { writing } = held;
  const { start, end } = spanOf(node);
  const isOwnLines = writing.ownLines(undefined);
  const construct = wrapping.constructAt(from + start);
  if (isInLines(node, construct, writing)) {
    const lines = linesWithBlocks(wrapping.body, node, blocks, construct?.style.by === 'raw');
    if (lines !== undefined) {
      return lines.map((line) => ({ ...line, isLine: true }));
    }
  }
  // A line under a quote that a file has is the quote's, as Markdown reads it.
  if (node.type === 'blockquote' && isCompiled && writing.marksQuotes && isOwnLines) {
    const quoted = quoteParts(wrapping.body, node);
    if (quoted.length > 1) {
      return quoted.map(({ isQuoted, ...place }) => ({
        ...place,
        blocks: readAlone(held, file, wrapping.body.slice(place.start, place.end)),
        isLine: !isQuoted,
      }));
    }
  }
  // Raw markup stands on lines of its own, as the definition of a link and HTML do.
  const isRaw =
    node.type === 'definition' ||
    node.type === 'html' ||
    (node.type === 'paragraph' && construct?.style.by === 'raw');
  const isLine = isRaw && writing.rawLines(held.reading.rawStyle);
  // HTML with no end goes on to the end of the file, with the line end that is the file's own.
  const [endOfFile] =
    node.type === 'html' ? LINES_END.exec(wrapping.body.slice(start, end))! : [''];
  // Raw markup holds the spaces that indent it, and those before a block in a list item say so.
  const isInList = heldPlace(node) !== undefined || goesOn(node);
  const indent = blocks[0]?.raw || isInList ? indentBefore(wrapping.body, start) : 0;
  return [{ start: start - indent, end: end - endOfFile.length, blocks, isLine }];
}

/** The form of a block from those of its paragraphs. */
export const formOfParts = (parts: readonly string[]) => `[${parts.join(',')}]`;

/** The form of a part of a node. */
function formOf(
  read: FormsReading,
  node: RootContent,
  next: RootContent | undefined,
  part: NodePart,
): Form {
  const { held, file, text, from, isCompiled, wrapping } = read;
  const { reading } = held;
  const { type } = node;
  const changes = (words: string) => (isCompiled ? words : compiledWords(reading, words));
  const readWords = holdsLiteral(node) ? String : withoutReferences;
  const even = (value: string) => readWords(evenText(type, value));
  const isApart = read.apart.has(from + spanOf(node).start);
  const start = from + part.start;
  const end = from + part.end;
  // Text beside a table or a quote can make it raw markup, so it compares as it reads alone.
  const own =
    isApart && (type === 'table' || type === 'blockquote')
      ? readAlone(held, file, text.slice(start, end))
      : part.blocks;
  const last = own.at(-1);
  const shown = formBlocks(own).map((block) => ({
    shape: block.shape,
    style: block.style ?? meantStyle(block.shape, reading.roles),
    // Markdown reads a list as one with empty lines where one stands between any two items.
    loose: own.some(({ loose }) => loose),
    atoms:
      block.raw || block.shape.kind === 'code'
        ? compiledAtoms(readAtoms(block, reading), reading, changes).map((atom) => ({
            ...atom,
            value: even(
              block === last || block === own[0]
                ? atom.value.replaceAll(EMPTY_AROUND, '')
                : atom.value,
            ),
          }))
        : compiledAtoms(wrapsJoined(readAtoms(block, reading)), reading, changes).map(
            // Only the text that starts a line has spaces that mean nothing.
            (atom, index) => ({
              ...atom,
              value: index === 0 ? even(atom.value) : readWords(atom.value),
            }),
          ),
  }));
  const parts = [...shown, ...alignmentsOf(node)].map((each) => JSON.stringify(each));
  // A block that can't come in has no blocks, so it is the same only where its Markdown is.
  const form = own.length === 0 ? text.slice(start, end) : formOfParts(parts);
  // A heading with a line under it is the one with hashes that the compile writes.
  const hashed = type === 'heading' ? withHashes(node, wrapping.body) : undefined;
  const markdown = even(withoutEmpty(changes(hashed ?? text.slice(start, end)), type));
  const { own: inner, ...layout } = layoutText(read.sections, text, { start, end });
  const isRaw = part.blocks[0]?.raw === true;
  const place = heldPlace(node);
  const addresses =
    isRaw || !reading.model.settings.text.convertLinks ? [] : addressesPut(node, from);
  const indent = fenceIndent(text, node, start);
  const words = withoutIndent(
    ownText(text, { start, end }, inner, softWraps(wrapping, node), addresses),
    indent,
  );
  return {
    start,
    end,
    form,
    parts,
    markdown,
    indent,
    own: inOwnMarks(node, next, words, reading.model.format.markdown),
    ...(type === 'list'
      ? { inMarks: listInMarks(node, words, reading.model.format.markdown) }
      : {}),
    heading: type === 'heading',
    level: place?.level ?? 0,
    columns: place === undefined ? 0 : writtenColumns(place, reading.model.format.markdown),
    apart: isApart,
    isChecked: type === 'list' || type === 'table',
    texts: inner
      ? readAlone(held, file, text.slice(inner.start, inner.end)).map(plainOf)
      : own.map(plainOf),
    ...layout,
    isLine: part.isLine,
    isHtml: type === 'html',
    isQuote: type === 'blockquote' && !part.isLine,
    isRaw,
  };
}

/** What the read of a file's blocks goes by. */
interface NodesReading {
  /** Where the text after the front matter starts. */
  from: number;
  classified: ClassifiedFile;
  nodes: RootContent[];
}

/** The spaces and the line end of a line break between two lines of one Markdown block. */
const LINE_BREAK = / +\n$/;

/** A text whose sections stand apart, and where each one starts that a line break joined to the one above. */
interface PartedSections {
  text: string;
  starts: ReadonlySet<number>;
}

/**
 * A text of the same length with an empty line between two sections that read as one block. A single
 * return between two sections can be a line break of Markdown, so the last words of the one and the
 * first of the next stand in one block. The empty line takes the place of the spaces that end a line.
 */
function withSectionsApart(
  text: string,
  { from, classified, nodes }: NodesReading,
): PartedSections {
  const starts = new Set<number>();
  let parted = text;
  for (const { place } of classified.sections.slice(1)) {
    const isInBlock = nodes.some((node) => {
      const { start, end } = spanOf(node);
      return start + from < place.start && place.start < end + from;
    });
    const spaces = LINE_BREAK.exec(text.slice(0, place.start))?.[0];
    if (isInBlock && spaces !== undefined) {
      const empty = `\n${' '.repeat(spaces.length - 2)}\n`;
      parted = parted.slice(0, place.start - spaces.length) + empty + parted.slice(place.start);
      starts.add(place.start);
    }
  }
  return { text: parted, starts };
}

/** The top-level nodes of a file, with its classification. */
function nodesOf({ reading }: HeldReading, file: string, text: string): NodesReading {
  const from = frontMatter(text).end;
  const classified = classifyFile(reading, file, text, { notesAnywhere: true });
  const lost = lostWordsIn(classified.constructs, from);
  return { from, classified, nodes: fileTree(file, text.slice(from), [], lost).children };
}

/**
 * Each top-level block of a file after its front matter, or none where the two reads differ. The
 * text of a file that the compile wrote has the compile's own changes already. A block that goes on
 * from one section into the next is a block of each.
 */
export function formsOf(
  held: HeldReading,
  file: string,
  text: string,
  isCompiled: boolean,
): Form[] | undefined {
  const read = nodesOf(held, file, text);
  const { text: parted, starts } = withSectionsApart(text, read);
  if (starts.size === 0) {
    return formsIn(held, file, text, isCompiled, read);
  }
  const { from, classified, nodes } = nodesOf(held, file, parted);
  const { sections } = read.classified;
  const own = { from, classified: { ...classified, sections }, nodes };
  return formsIn(held, file, parted, isCompiled, own)?.map((form) =>
    starts.has(form.start) ? { ...form, isAfterBreak: true } : form,
  );
}

/** The form of each top-level block of a file, from its nodes. */
function formsIn(
  held: HeldReading,
  file: string,
  text: string,
  isCompiled: boolean,
  { from, classified, nodes }: NodesReading,
): Form[] | undefined {
  const { writing } = held;
  const { constructs, sections } = classified;
  const whole = { start: from, end: text.length };
  const { blocks, raw } = blocksByNode(text, classified, whole, writing);
  // A character style's text around its run can read as a block of its own, such as HTML.
  if (blocks.length !== nodes.length) {
    return undefined;
  }
  // Raw markup keeps an alert's own lines, beside any text.
  const rawAlerts = new Set(
    constructs
      .filter(
        ({ style, place }) => style.by === 'raw' && isAlertText(text.slice(place.start, place.end)),
      )
      .map(({ place }) => place.start),
  );
  const isRaw = nodes.map((node, at) => raw[at]! || rawAlerts.has(from + spanOf(node).start));
  const read: FormsReading = {
    held,
    file,
    text,
    from,
    isCompiled,
    sections,
    apart: new Set([
      ...constructs
        .filter(({ apart, place }) => apart && !rawAlerts.has(place.start))
        .map(({ place }) => place.start),
      ...partedStarts(nodes, blocks, isRaw, writing).map((start) => from + start),
    ]),
    wrapping: wrapReading(text, from, constructs, writing),
  };
  const referred = new Set(notesReferredTo(nodes));
  return nodes.flatMap((node, at) =>
    // `alignedNotes` compares each footnote that the text refers to.
    node.type === 'footnoteDefinition' && referred.has(node.identifier)
      ? []
      : partsOf(read, node, blocks[at]!).map((part) => formOf(read, node, nodes[at + 1], part)),
  );
}

/** Whether a block of the file comes in as the compiled block does, and as deep in a list. */
export function sameForm(was: Form, now: Form): boolean {
  // Text that comes beside a block can make it raw markup, with no other change to it.
  if ((now.apart && !was.apart) || now.level !== was.level || now.columns !== was.columns) {
    return false;
  }
  const { filled } = was;
  return (
    was.form === now.form ||
    was.markdown === now.markdown ||
    (filled !== undefined && isFilledText(filled.text, now.markdown)) ||
    (filled?.form !== undefined && isFilledText(filled.form, now.form))
  );
}
