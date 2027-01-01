/**
 * The soft wraps of a Markdown paragraph: a line end inside it that means a space (CommonMark 0.31,
 * 6.8 Soft line breaks). No paragraph of a project holds one, since a line feed in RTF text ends the
 * paragraph where macOS reads it. So the lines of a paragraph join as they come in.
 */
import type { FootnoteDefinition, Heading, InlineCode, Nodes, Paragraph, Text } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { ClassifiedConstruct, ConstructStyle } from './classify-constructs.ts';
import { heldStyle } from './held-styles.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import { spanOf } from './typed-places.ts';

/** A character of a script that writes no spaces between its words, or a full-width mark of one. */
const UNSPACED = String.raw`[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Bopomofo}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\uFF01-\uFF60\uFFE0-\uFFE6]`;

/** The marks that stand in text of any script, and go by the text beside them: `…`, `—`, quotes, emoji. */
const SHARED = String.raw`[…—·“”‘’\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]`;

/** The end of text of such a script, or of marks alone. */
const UNSPACED_END = new RegExp(`(?<own>${UNSPACED}|^)${SHARED}*$`, 'u');

/** The start of text of such a script, or of marks alone. */
const UNSPACED_START = new RegExp(`^${SHARED}*(?<own>${UNSPACED}|$)`, 'u');

/** The last word before a line feed, the line feed, and the first word after it. */
const WORDS_BESIDE = /(?<=(\S*))\n(?=(\S*))/g;

/** What stands in the place of the line end between two stretches of text: a space, or nothing. */
function joint(before: string, after: string): string {
  const [end, start] = [UNSPACED_END.exec(before), UNSPACED_START.exec(after)];
  return end && start && (end.groups!.own || start.groups!.own) ? '' : ' ';
}

/** Each line feed in a text, with the two words that it stands between. */
const feedsIn = (text: string) =>
  Array.from(text.matchAll(WORDS_BESIDE), ({ index, 1: before, 2: after }) => ({
    index,
    words: `${before}\n${after}`,
  }));

/**
 * What takes the place of each line feed in the text of a paragraph, as Markdown reads it. That text
 * holds a hard break as a node of its own, so each line feed is a soft wrap.
 *
 * @param text - The text.
 * @param held - A text whose line feeds stay, each between the same two words.
 */
function jointsIn(text: string, held = ''): Map<number, string> {
  const stays = new Set(feedsIn(held).map(({ words }) => words));
  return new Map(
    feedsIn(text)
      .filter(({ words }) => !stays.has(words))
      .map(({ index }) => [index, joint(text.slice(0, index), text.slice(index + 1))]),
  );
}

/** A stretch of a text that starts at `from`, with its soft wraps joined. */
const joinedIn = (text: string, from: number, joints: ReadonlyMap<number, string>): string =>
  text.replaceAll('\n', (end, at: number) => joints.get(from + at) ?? end);

/** A note with the soft wraps of its own text joined, and each link still on its words. */
function noteJoined(note: Atom, held: string): Atom {
  const { value, links } = note;
  const joints = jointsIn(value, held);
  const placed = (at: number) => joinedIn(value.slice(0, at), 0, joints).length;
  return {
    ...note,
    value: joinedIn(value, 0, joints),
    ...(links && {
      links: links.map((link) => ({ ...link, start: placed(link.start), end: placed(link.end) })),
    }),
  };
}

/** Whether an atom is text of its paragraph, and no note or line break. */
const isText = ({ note, line }: Atom): boolean => !note && !line;

/** The text of pieces that are notes, or that are none. */
const textOf = (pieces: readonly Inline[], areNotes: boolean): string[] =>
  pieces.flatMap(({ note, text }) => ((note !== undefined) === areNotes ? [text] : []));

/**
 * A paragraph's atoms with their soft wraps joined. A wrap can stand at the edge of an atom, so the
 * text around it goes by the whole paragraph.
 *
 * @param atoms - The atoms, as the Markdown gives them.
 * @param was - The pieces of the paragraph that it was. A line feed that it has stays.
 */
export function wrapsJoined(atoms: readonly Atom[], was: readonly Inline[] = []): Atom[] {
  const text = atoms.map((atom) => (isText(atom) ? atom.value : '')).join('');
  const joints = jointsIn(text, textOf(was, false).join(''));
  const notes = textOf(was, true).join('\n\n');
  let from = 0;
  return atoms.flatMap((atom) => {
    if (!isText(atom)) {
      return [atom.note ? noteJoined(atom, notes) : atom];
    }
    const value = joinedIn(atom.value, from, joints);
    from += atom.value.length;
    return value === '' && atom.value !== '' ? [] : [{ ...atom, value }];
  });
}

/**
 * The atoms of a paragraph, cut at each soft wrap. A note, a link and a code span stay whole, since each
 * half would be one of its own.
 */
function atomLines(atoms: readonly Atom[]): Atom[][] {
  const lines: Atom[][] = [[]];
  for (const atom of atoms) {
    if (atom.note || atom.link || atom.code) {
      lines.at(-1)!.push(atom);
      continue;
    }
    for (const [at, value] of atom.value.split('\n').entries()) {
      if (at > 0) {
        lines.push([]);
      }
      if (value !== '') {
        lines.at(-1)!.push({ ...atom, value });
      }
    }
  }
  return lines;
}

/**
 * The style whose lines a construct's text has: the one that the file or the format gives it, or the
 * one that a list item's block takes.
 */
export const lineStyle = (style: ConstructStyle | undefined): string | undefined =>
  style?.by === 'rules' ||
  style?.by === 'format' ||
  (style?.by === 'markdown' && heldStyle(style.style) !== undefined)
    ? style.style
    : undefined;

/**
 * A block as the paragraphs that its lines are, where the compile writes each paragraph of its style
 * on its own line. Any other block stays as one, and its lines join.
 *
 * @param block - The block.
 * @param writing - How the compile writes text.
 * @param meant - The style whose lines it has, where the block names none.
 */
export function linesOfBlock(
  block: TextBlock,
  writing: CompileWriting,
  meant?: string,
): TextBlock[] {
  const { shape, style, raw } = block;
  const isWords = shape.kind === 'paragraph' || shape.kind === 'quote';
  if (raw || !isWords || !writing.ownLines(style ?? meant)) {
    return [block];
  }
  const lines = atomLines(block.atoms);
  return lines.map((atoms, at) => ({
    ...block,
    atoms,
    ...(at < lines.length - 1 ? { tight: true as const } : {}),
    ...(at > 0 && style !== undefined ? { continues: true as const } : {}),
  }));
}

/** A soft wrap in a file: its line end with the marks that start the next line, and what replaces them. */
export interface SoftWrap extends BlockPlace {
  joint: string;
}

/** The end of a line, the spaces around it, and the marks of the quotes that the next line is in. */
const LINE_END = /[ \t]*\n(?:[ \t]*>)*[ \t]*/g;

/** The end of a line in text as Markdown reads it, with the spaces around it, which code keeps. */
const READ_END = /[ \t]*\n[ \t]*/g;

/** What the soft wraps of a file read of it. */
export interface WrapReading {
  /** The Markdown that the nodes read. */
  body: string;
  /** Where that Markdown starts in the file. */
  from: number;
  /** The construct that starts at a place in the file. */
  constructAt: (start: number) => ClassifiedConstruct | undefined;
  /** The own text of the item that a place in the body is in. All of the body without it. */
  textAt?: (place: number) => BlockPlace;
  writing?: Pick<CompileWriting, 'ownLines'>;
}

/** The text or the code of a paragraph, and whether it is in a link or in code. */
interface Stretch {
  node: Text | InlineCode;
  isWhole: boolean;
}

/** The text and the code under a node, in order. */
function stretchesIn(node: Nodes, isWhole = false): Stretch[] {
  if (node.type === 'text' || node.type === 'inlineCode') {
    return [{ node, isWhole: isWhole || node.type === 'inlineCode' }];
  }
  const isLink = isWhole || node.type === 'link';
  return 'children' in node ? node.children.flatMap((each) => stretchesIn(each, isLink)) : [];
}

/** The ends of the lines inside a stretch of a text, each with the marks after it, past the stretch too. */
export function lineEndsIn(
  text: string,
  { start, end }: { start: number; end: number },
): BlockPlace[] {
  const ends: BlockPlace[] = [];
  const pattern = new RegExp(LINE_END);
  pattern.lastIndex = start;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    // Spaces that end the stretch can stand before the end of its last line.
    if (found.index + found[0].indexOf('\n') >= end) {
      break;
    }
    ends.push({ start: found.index, end: pattern.lastIndex });
  }
  return ends;
}

/** The part of a paragraph that is an item's own text, and not what a layout writes beside it. */
function ownPart(read: WrapReading, node: Paragraph | Heading): BlockPlace {
  const { start, end } = spanOf(node);
  const text = read.textAt?.(start) ?? { start, end };
  return { start: Math.max(start, text.start), end: Math.min(end, text.end) };
}

/** The soft wraps of a paragraph or a heading. */
function wrapsOf(read: WrapReading, node: Paragraph | Heading, isApart: boolean): SoftWrap[] {
  const { body, from, writing } = read;
  const { start, end } = spanOf(node);
  const { style, textFrom, textTo, more = [] } = read.constructAt(start + from) ?? {};
  const given = lineStyle(style);
  if (style?.by === 'raw') {
    return [];
  }
  const isOwnLines = !isApart && node.type === 'paragraph' && writing?.ownLines(given) === true;
  const own = [{ start: textFrom ?? start + from, end: textTo ?? end + from }, ...more];
  const part = ownPart(read, node);
  const stretches = stretchesIn(node);
  const joints = jointsIn(stretches.map((each) => each.node.value).join(''));
  let before = 0;
  return stretches
    .flatMap(({ node: { value, position }, isWhole }) => {
      const span = { start: position!.start.offset!, end: position!.end.offset! };
      const ends = lineEndsIn(body, span);
      const feeds = [...value.matchAll(READ_END)];
      const at = before;
      before += value.length;
      // A line feed can be a character reference too, which ends no line of the file.
      if ((isOwnLines && !isWhole) || feeds.length !== ends.length) {
        return [];
      }
      return feeds.map(({ 0: feed, index }, each) => ({
        start: ends[each]!.start + from,
        end: ends[each]!.end + from,
        joint: feed.replace('\n', joints.get(at + index + feed.indexOf('\n'))!),
      }));
    })
    .filter((wrap) => own.some((each) => each.start <= wrap.start && wrap.end < each.end))
    .filter((wrap) => wrap.start >= part.start + from && wrap.start < part.end + from);
}

/** A paragraph or a heading, whether it is in a list or a footnote, and whether it is in raw markup. */
interface Words {
  words: Paragraph | Heading;
  isApart: boolean;
  isRaw: boolean;
}

/** Whether all of a node is raw markup, such as an alert that no style writes. */
function isRawWhole({ from, constructAt }: WrapReading, node: Nodes): boolean {
  const { start, end } = spanOf(node);
  const construct = constructAt(start + from);
  return construct?.style.by === 'raw' && construct.place.end >= end + from;
}

/** The paragraphs and headings under a node. */
function wordsIn(read: WrapReading, node: Nodes, isApart = false, isRaw = false): Words[] {
  if (node.type === 'paragraph' || node.type === 'heading') {
    return [{ words: node, isApart, isRaw }];
  }
  if (!('children' in node)) {
    return [];
  }
  const isOwn = isApart || node.type === 'list' || node.type === 'footnoteDefinition';
  const isIn = isRaw || isRawWhole(read, node);
  return node.children.flatMap((each) => wordsIn(read, each, isOwn, isIn));
}

/** The place in the file of each paragraph and heading under a node, with the soft wraps in it, in order. */
export const paragraphWraps = (read: WrapReading, node: Nodes) =>
  wordsIn(read, node).map(({ words, isApart, isRaw }) => {
    const { start, end } = spanOf(words);
    const wraps = isRaw ? [] : wrapsOf(read, words, isApart);
    return { start: start + read.from, end: end + read.from, wraps };
  });

/**
 * The soft wraps under a node that an ingest joins, by their places in the file, in order. The text
 * that a style writes on lines of its own holds none but in a link or a code span. Raw markup holds none. The text of a list or a
 * footnote has no lines of its own in any format.
 */
export const softWraps = (read: WrapReading, node: Nodes): SoftWrap[] =>
  paragraphWraps(read, node).flatMap(({ wraps }) => wraps);

/**
 * A line that a reader of Markdown takes by itself: the mark of a container (`:::`), of math (`$$`)
 * or of a line block (`|`), a table of contents (`{{TOC}}`), or attributes (`{.name}`).
 */
const LINE_MARKUP =
  /^(?::::|\$\$|\||\{\{TOC[^{}]*\}\}$|\{:?(?:[ \t]*(?:[#.][\w:-]+|[\w:-]+=(?:"[^"]*"|[^\s{}"]+)))+[ \t]*\}$)/;

/** A line after a term that defines it, as MultiMarkdown's definition list has it. */
const DEFINITION = /^:[ \t]+\S/;

/** Whether the soft wraps under a node part lines that a reader of Markdown takes one by one. */
export const holdsLineMarkup = (read: WrapReading, node: Nodes): boolean =>
  wordsIn(read, node).some(({ words, isApart }) => {
    const { start, end } = ownPart(read, words);
    const lines = read.body.slice(start, end).split(LINE_END);
    return (
      lines.some((line, at) => LINE_MARKUP.test(line) || (at > 0 && DEFINITION.test(line))) &&
      wrapsOf(read, words, isApart).length > 0
    );
  });

/** Text from a place in the file on, with the soft wraps in it joined. */
export const withWrapsJoined = (text: string, from: number, wraps: readonly SoftWrap[]): string =>
  wraps.reduceRight(
    (joined, { start, end, joint: between }) =>
      joined.slice(0, start - from) + between + joined.slice(end - from),
    text,
  );

/** A footnote's definition in a text that starts it at `from`, with its soft wraps joined. */
export function noteUnwrapped(body: string, note: FootnoteDefinition): string {
  const { start, end } = spanOf(note);
  const read = { body, from: 0, constructAt: () => undefined };
  return withWrapsJoined(body.slice(start, end), start, softWraps(read, note));
}
