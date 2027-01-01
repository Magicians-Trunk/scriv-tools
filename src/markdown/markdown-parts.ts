/**
 * Markdown read part by part, so that after a change the parser reads again only the parts the
 * change touches. A part is one of Markdown's top-level nodes. What a part holds is up to its
 * reader: scriv-tools reads each as blocks, and an editor can read where each block's words sit.
 */
import type { Nodes, RootContent } from 'mdast';
import { namedDefinition } from './link-references.ts';
import { wordedNote } from './image-notes.ts';
import { blocksOf, markdownTree, MarkdownError, orStop } from './markdown-tree.ts';
import { notesIn } from './notes-in.ts';
import type { Atom, Block, Notes } from './markdown-tree.ts';

/**
 * Each note and picture that a node and those in it show by its own words, in order. A block of
 * HTML takes in each line up to the next blank one, so the parser reads those lines one by one.
 */
function wordedNotesIn(node: Nodes): Atom[] {
  if (node.type === 'html') {
    const lines = node.value.split('\n').slice(1);
    return lines.flatMap((line) => wordedNotesIn(markdownTree(line)));
  }
  if (node.type === 'image') {
    const note = wordedNote(node);
    return note ? [note] : [];
  }
  return 'children' in node ? node.children.flatMap(wordedNotesIn) : [];
}

/** What a part reads as: its blocks, or why it has none, and the definitions it goes by. */
export interface PartBlocks {
  /** Its blocks, none where it has no place in a project. */
  blocks: Block[];
  /** Why it has no place in a project, where it has none. */
  stopped?: string;
  /** The notes and pictures that it shows by their own words, where it has no place. */
  worded?: Atom[];
  /** The footnotes and link definitions that it names. */
  names: string[];
  /** The footnote or link definition that it is, where it is one. */
  defines?: string;
}

/** One of Markdown's top-level nodes: where its source starts and ends, and what it reads as. */
export interface MarkdownPart<T = PartBlocks> {
  /** The node's type, such as `paragraph` or `heading`. */
  type: RootContent['type'];
  /** Where its source starts in the Markdown. */
  start: number;
  /** Where its source ends, past its last character. */
  end: number;
  /** What its reader read of it. */
  read: T;
}

/** Markdown read, kept by its top-level nodes. */
export interface MarkdownRead<T = PartBlocks> {
  /** The Markdown read. */
  markdown: string;
  /** Its top-level nodes, in order, each with what its reader read of it. */
  parts: MarkdownPart<T>[];
}

/** How a part reads, and how it moves when a change before it moves its text. */
export interface PartReader<T> {
  /**
   * What a top-level node reads as. Its places count in `markdown`, which starts at `offset` in
   * the whole Markdown, and `notes` reads the footnotes the whole defines, for a reader that needs
   * them.
   */
  read: (node: RootContent, notes: () => Notes, markdown: string, offset: number) => T;
  /** What a part reads as once its text moves by `shift` characters, if that changes it. */
  move?: (read: T, shift: number) => T;
}

/** What a footnote goes by beside a link definition, which can have the same label. */
const footnoteName = (identifier: string) => `^${identifier}`;

/** The footnotes and link definitions that a node and those in it name. */
function namesIn(node: Nodes): string[] {
  if (node.type === 'footnoteReference') {
    return [footnoteName(node.identifier)];
  }
  const named = namedDefinition(node);
  return [
    ...(named === undefined ? [] : [named]),
    ...('children' in node ? node.children.flatMap(namesIn) : []),
  ];
}

/** The footnote or link definition that a node is, if it is one. */
function definedBy(node: RootContent): string | undefined {
  if (node.type === 'footnoteDefinition') {
    return footnoteName(node.identifier);
  }
  return node.type === 'definition' ? node.identifier : undefined;
}

/** The reader of Markdown's blocks, which do not say where they are. */
const BLOCKS: PartReader<PartBlocks> = {
  read(node, notes) {
    const defines = definedBy(node);
    const read: PartBlocks = {
      blocks: [],
      names: namesIn(node),
      ...(defines === undefined ? {} : { defines }),
    };
    orStop(
      () => {
        read.blocks = blocksOf(node, notes());
      },
      (stopped) => {
        read.stopped = stopped;
        read.worded = wordedNotesIn(node);
      },
    );
    return read;
  },
};

/** What one part of Markdown says to the others: a definition anywhere reaches into every part. */
const DEFINITIONS = new Set<RootContent['type']>(['definition', 'footnoteDefinition']);

const defines = ({ type }: { type: RootContent['type'] }) => DEFINITIONS.has(type);

/**
 * Top-level nodes as parts, their places counted from `offset` in the whole. The footnotes come
 * from `defining`, read once and only for a reader that asks for them.
 */
function partsOf<T>(
  children: RootContent[],
  defining: RootContent[],
  markdown: string,
  offset: number,
  reader: PartReader<T>,
): MarkdownPart<T>[] {
  let read: Notes | undefined;
  const notes = () => (read ??= notesIn(defining));
  return children.map((node) => ({
    type: node.type,
    start: node.position!.start.offset! + offset,
    end: node.position!.end.offset! + offset,
    read: reader.read(node, notes, markdown, offset),
  }));
}

/** Markdown read part by part, each part by a reader. */
export function readParts<T>(markdown: string, reader: PartReader<T>): MarkdownRead<T> {
  const { children } = markdownTree(markdown);
  return { markdown, parts: partsOf(children, children, markdown, 0, reader) };
}

/** Markdown read as blocks, part by part. */
export const readMarkdownParts = (markdown: string) => readParts(markdown, BLOCKS);

/**
 * The blocks of what the parser read, in order.
 *
 * @throws {@link MarkdownError} When a part has no place in a project.
 */
export function readBlocks({ parts }: MarkdownRead): Block[] {
  const stopped = parts.find(({ read }) => read.stopped !== undefined)?.read.stopped;
  if (stopped !== undefined) {
    throw new MarkdownError(stopped);
  }
  return parts.flatMap(({ read }) => read.blocks);
}

/** How much two texts share at their start, and then at their end. */
function sharedEnds(was: string, now: string) {
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) {
    start += 1;
  }
  let end = 0;
  while (end < most - start && was.at(-1 - end) === now.at(-1 - end)) {
    end += 1;
  }
  return { start, end };
}

/** Where the line that holds an offset starts. */
const lineStart = (markdown: string, offset: number) => markdown.lastIndexOf('\n', offset - 1) + 1;

/**
 * Markdown read again after a change, from what the parser read before. The parser reads again
 * only the parts the change touches, with one unchanged part on each side, and then the
 * definitions, which every part reads by. It reads from the start of the first part's line, so
 * each column counts as in the whole. The parts on each side must read as they did, and the
 * definitions must stay apart. Otherwise the change reached beyond them, as an opened code fence
 * does, and the parser reads the whole. It does the same for a change to a definition. The parts
 * after the change keep what they read, moved by the reader where the reader says where it is.
 */
export function rereadParts<T>(
  read: MarkdownRead<T>,
  markdown: string,
  reader: PartReader<T>,
): MarkdownRead<T> {
  const { parts } = read;
  if (read.markdown === markdown) {
    return read;
  }
  if (parts.length === 0) {
    return readParts(markdown, reader);
  }
  const shared = sharedEnds(read.markdown, markdown);
  const shift = markdown.length - read.markdown.length;
  const changedEnd = read.markdown.length - shared.end;
  const touched = parts.findIndex(({ end }) => end >= shared.start);
  const before = (touched < 0 ? parts.length : touched) - 1;
  const after = parts.findLastIndex(({ start }) => start <= changedEnd) + 1;
  if (parts.slice(Math.max(before, 0), after + 1).some(defines)) {
    return readParts(markdown, reader);
  }
  const head = parts[before];
  const tail = parts[after];
  const from = head ? lineStart(markdown, head.start) : 0;
  const to = (tail?.end ?? read.markdown.length) + shift;
  const source = markdown.slice(from, to);
  const defined = parts.filter(defines).map(({ start, end }) => read.markdown.slice(start, end));
  const parsed = [source, ...defined].join('\n\n');
  const { children: all } = markdownTree(parsed);
  const ends = all.findIndex((node) => node.position!.start.offset! >= source.length);
  const children = all.slice(0, ends < 0 ? all.length : ends);
  const definitions = all.slice(children.length);
  const first = children[0];
  const last = children.at(-1);
  const kept =
    !children.some(defines) &&
    definitions.length === defined.length &&
    definitions.every(defines) &&
    (!last || last.position!.end.offset! <= source.length) &&
    (!head ||
      (first?.type === head.type &&
        first.position!.start.offset! + from === head.start &&
        first.position!.end.offset! + from === head.end)) &&
    (!tail ||
      (last?.type === tail.type && last.position!.start.offset! + from === tail.start + shift));
  if (!kept) {
    return readParts(markdown, reader);
  }
  const move = (part: MarkdownPart<T>): MarkdownPart<T> => ({
    ...part,
    start: part.start + shift,
    end: part.end + shift,
    read: reader.move && shift !== 0 ? reader.move(part.read, shift) : part.read,
  });
  return {
    markdown,
    parts: [
      ...parts.slice(0, Math.max(before, 0)),
      ...partsOf(children, definitions, parsed, from, reader),
      ...parts.slice(tail ? after + 1 : parts.length).map(move),
    ],
  };
}

/** Markdown's blocks read again after a change, from what the parser read before. */
export const rereadMarkdown = (read: MarkdownRead, markdown: string) =>
  rereadParts(read, markdown, BLOCKS);
