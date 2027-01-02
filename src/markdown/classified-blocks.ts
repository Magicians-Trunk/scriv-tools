/**
 * A Markdown file read as blocks, with its classification applied. Each paragraph, heading and code
 * block takes the style that a prefix rule or the format gives it, and a paragraph or heading loses
 * the text at the start of its line that gave the style, since the compile writes it again. Each
 * construct with no place in a project comes in as it stands, in the style that a prefix rule or
 * the format's raw markup style gives it, so that the compile writes it again as the file holds it.
 * A run of text in a character style takes that style, and loses the text that the style writes
 * around it, which the compile writes again.
 */
import type { ListItem, RootContent } from 'mdast';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import {
  endsInBesideLists,
  firstEndNote,
  hasSpaceAfter,
  withEndLines,
  withSpace,
} from './block-space.ts';
import type { CompileWriting } from './compile-writing.ts';
import { fileBlocks } from './file-blocks.ts';
import { fileTree } from './file-tree.ts';
import { INLINE } from './inline-constructs.ts';
import { phrasingFrom } from './own-phrasing.ts';
import type { ReadAgain } from './own-phrasing.ts';
import { definitionsIn } from './link-references.ts';
import { spacedItems } from './list-gaps.ts';
import { blocksOf, orStop } from './markdown-tree.ts';
import { notesIn } from './notes-in.ts';
import type { Notes, TextBlock } from './markdown-tree.ts';
import { cutPlaces, withoutMarks } from './character-runs.ts';
import { linesOfBlock, lineStyle } from './soft-wraps.ts';
import { lostWordsIn } from './held-losses.ts';
import { heldPlace } from './split-lists.ts';
import { inOwnMarks } from './own-marks.ts';
import { indentBefore, noLines, rawParagraphs } from './raw-lines.ts';
import type { Words } from './style-runs.ts';
import type { StyleRun } from './styled-text.ts';
import { withTypedText } from './typed-phrasing.ts';
import { typedPlaces, spanOf } from './typed-places.ts';

/** The style that a construct's classification gives it over its Markdown's meaning, if any. */
function givenStyle({ style }: ClassifiedConstruct): string | undefined {
  return style.by === 'rules' || style.by === 'format' || style.by === 'raw'
    ? style.style
    : undefined;
}

/** What one file's blocks read from. */
interface FileBlocks {
  /** The Markdown that they read. */
  body: string;
  /** Where that Markdown starts in the file. */
  from: number;
  /** Each block construct, by where it starts in the file. */
  constructs: Map<number, ClassifiedConstruct>;
  notes: Notes;
  /** The runs of text in a character style, by their places in the body. */
  runs: StyleRun[];
  /** The places in the body of the text that styles keep as typed. */
  typed: BlockPlace[];
  writing: CompileWriting;
  /** The definitions of links and footnotes in the Markdown, and of the footnotes in no section. */
  definitions: string;
  /** The line breaks after the piece that its last block holds. */
  end: string;
}

/** The construct of a paragraph, a heading or a code block. */
const constructOf = (read: FileBlocks, node: RootContent) =>
  read.constructs.get(read.from + spanOf(node).start);

/** The own text of each paragraph that one paragraph or heading of Markdown holds. */
function ownPlaces(read: FileBlocks, node: Words): BlockPlace[] | undefined {
  const { textFrom, textTo, more = [] } = constructOf(read, node) ?? {};
  return textFrom === undefined
    ? undefined
    : [{ start: textFrom, end: textTo ?? read.from + spanOf(node).end }, ...more].map(
        ({ start, end }) => ({ start: start - read.from, end: end - read.from }),
      );
}

/** Whether a node is a paragraph or a heading. */
const isWords = (node: RootContent): node is Words =>
  node.type === 'paragraph' || node.type === 'heading';

/** A paragraph or heading as each paragraph in it, cut where its own text starts and ends. */
const cutWords = (read: FileBlocks, node: Words, block: ReadAgain): Words[] =>
  (
    ownPlaces(read, node)?.map((own) => ({
      ...node,
      children: phrasingFrom(read.body, node, own, constructOf(read, node)?.marker ?? '', block),
    })) ?? [node]
  ).map((each) => ({ ...each, children: withTypedText(each.children, read.body, read.typed) }));

/** The blocks inside a quote or a list item, each cut where its own text starts and ends. */
const cutInside = (
  read: FileBlocks,
  children: ListItem['children'],
  block: ReadAgain,
): ListItem['children'] =>
  children.flatMap((child): ListItem['children'] =>
    isWords(child) ? cutWords(read, child, block) : [cutNode(read, child, block)],
  );

/** A quote or a list with each paragraph and heading in it cut. Any other node stays. */
function cutNode<T extends RootContent>(read: FileBlocks, node: T, block: ReadAgain): T {
  if (node.type === 'blockquote') {
    return { ...node, children: cutInside(read, node.children, block) };
  }
  if (node.type === 'list') {
    const cutItem = (item: ListItem) => ({
      ...item,
      children: cutInside(read, item.children, block),
    });
    return { ...node, children: node.children.map(cutItem) };
  }
  return node;
}

/** A top-level node as the nodes that its paragraphs come to. */
function cutTop(read: FileBlocks, node: RootContent): RootContent[] {
  const { start, end } = spanOf(node);
  const { line, column } = node.position!.start;
  const block = { start: start - column + 1, end, line, definitions: read.definitions };
  return isWords(node) ? cutWords(read, node, block) : [cutNode(read, node, block)];
}

/** What the classification gives one paragraph of a node. */
type Given = Pick<TextBlock, 'style' | 'continues' | 'tight'> & {
  /**
   * Whether the text on its line is a plain paragraph's: its style writes the mark that Markdown
   * reads as its list item's, or it is in no style.
   */
  isPlain?: boolean;
};

/** What the classification gives each paragraph of a paragraph or heading of Markdown. */
function givenWords(read: FileBlocks, node: Words, isItem: boolean): Given[] {
  const construct = constructOf(read, node);
  const style = construct && givenStyle(construct);
  if (construct === undefined || style === undefined) {
    return [{}];
  }
  const { textFrom, more = [], continues } = construct;
  const first: Given = {
    style,
    ...(isItem && textFrom !== undefined ? { isPlain: true } : {}),
    ...(continues ? { continues } : {}),
  };
  // Another style can start on a line, so it goes on in no run.
  const others = more.map((line, at): Given => {
    const goesOn = line.style === (at === 0 ? style : more[at - 1]!.style);
    return {
      ...(line.style === undefined ? {} : { style: line.style }),
      // Text after the end of a run is in no style, whatever block the run stands in.
      ...(first.isPlain || line.style === undefined ? { isPlain: true } : {}),
      ...(goesOn && line.style !== undefined ? { continues: true } : {}),
    };
  });
  const last = others.length;
  return [first, ...others].map((given, at) => (at < last ? { ...given, tight: true } : given));
}

/** What the classification gives each paragraph of a node, in the order that its blocks have. */
function givenIn(read: FileBlocks, node: RootContent, isItem = false): Given[] {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return givenWords(read, node, isItem);
    case 'blockquote':
      return node.children.flatMap((child) => givenIn(read, child));
    case 'list':
      return node.children.flatMap(({ children }) =>
        children.length === 0 ? [{}] : children.flatMap((child) => givenIn(read, child, true)),
      );
    default:
      return [];
  }
}

/** A block with what the classification gives it. A list item that is `spaced` has a space of its own. */
function givenBlock(block: TextBlock, given: Given, spaced: boolean): TextBlock {
  const { isPlain, ...own } = given;
  if (own.style === undefined && !isPlain && !own.tight) {
    return spaced ? { ...block, spaced: true } : block;
  }
  const { loose, ...text } = block;
  // The items of a list stand on lines of their own, or an empty line follows each.
  return isPlain
    ? { ...text, ...own, shape: { kind: 'paragraph' }, ...(loose ? {} : { tight: true }) }
    : { ...block, ...own };
}

/** A top-level node with a place in a project, as blocks, each in the style it is given. */
function placedBlocks(read: FileBlocks, node: RootContent): TextBlock[] {
  const given = givenIn(read, node);
  const blocks = fileBlocks(
    cutTop(read, node).flatMap((each) =>
      blocksOf(each, read.notes, {
        markdown: read.body,
        runs: read.runs,
        typed: read.typed,
        keepsEscapes: !read.writing.escapes,
        keepsCellBreaks: !read.writing.escapes,
        dropsEmphasisEscapes: read.writing.escapesEmphasis,
        partsItems: given.some(({ style }) => style !== undefined),
      }),
    ),
  );
  if (node.type === 'code') {
    const construct = constructOf(read, node);
    const style = construct && givenStyle(construct);
    return style === undefined ? blocks : blocks.map((block) => ({ ...block, style }));
  }
  const spaced = spacedItems(blocks, read.writing);
  // A quote in a list item has one paragraph, and so has text in one.
  const words = node.type === 'blockquote' ? node.children[0] : node;
  const meant = heldPlace(node) && words && lineStyle(constructOf(read, words)?.style);
  const givenAt = (block: TextBlock, at: number) => givenBlock(block, given[at] ?? {}, spaced[at]!);
  return blocks.flatMap((block, at) => linesOfBlock(givenAt(block, at), read.writing, meant));
}

/**
 * A line in curly quotes right after a link definition. In straight quotes it would be the title of
 * the definition, so an empty line keeps the two apart.
 */
const QUOTED_LINE = /^[ \t]*\n[ \t]*[“”‘’]/;

/**
 * The line breaks after a construct that the compile won't write: the empty lines before more text,
 * or the ones that end the file.
 */
function linesAfter(read: FileBlocks, { type }: RootContent, end: number, style: string): string {
  const { spaces, spacesStyle, straightQuotes } = read.writing;
  if (!spaces || spacesStyle(style)) {
    return '';
  }
  const [breaks] = /^[ \t\n]*/.exec(read.body.slice(end))!;
  const lines = breaks.replaceAll(/[ \t]/g, '');
  if (type === 'definition' && straightQuotes && QUOTED_LINE.test(read.body.slice(end))) {
    return '\n';
  }
  return end + breaks.length < read.body.length ? lines.slice(1) : lines + read.end;
}

/** A top-level node, and the ones beside it, if any. */
interface NodePlace {
  node: RootContent;
  before: RootContent | undefined;
  after: RootContent | undefined;
}

/**
 * Whether raw markup starts with an empty line of its own: a quote after a quote, where the compile
 * can write the first one's mark on the line after it. A style that ends in a line break, raw markup
 * with its space, and the compile of rich text with no space each write an empty line that parts the two.
 */
function startsPastQuote(read: FileBlocks, { node, before }: NodePlace): boolean {
  const { scripts, spaces } = read.writing;
  if (node.type !== 'blockquote' || before?.type !== 'blockquote' || (scripts && !spaces)) {
    return false;
  }
  const { start, end } = spanOf(before);
  const last = [...read.constructs.values()].findLast(
    ({ place }) => place.start >= start + read.from && place.start < end + read.from,
  );
  const style = last?.more?.at(-1)?.style ?? (last && givenStyle(last));
  const isSpaced = last?.style.by === 'raw' && spaces;
  return !isSpaced && (style === undefined || read.writing.breaksOfStyle(style).run === 0);
}

/**
 * Whether raw markup ends with an empty line of its own: a quote before a quote that is no raw markup,
 * in a format that writes no empty line between the two.
 */
const endsBeforeQuote = (read: FileBlocks, { node, after }: NodePlace): boolean =>
  node.type === 'blockquote' &&
  after?.type === 'blockquote' &&
  !read.writing.spaces &&
  !read.writing.scripts &&
  !comesInRaw(read, after);

/**
 * A construct with no place, as it stands, in its given style. None where it has no style given,
 * and why it has no place goes to `problems`.
 */
function rawBlocks(
  read: FileBlocks,
  place: NodePlace,
  why: string,
  problems: string[],
): TextBlock[] {
  const { node } = place;
  const construct = constructOf(read, node);
  const style = construct && givenStyle(construct);
  if (construct === undefined || style === undefined) {
    problems.push(why);
    return [];
  }
  const { start, end } = construct.place;
  const to = end - read.from;
  const indent = indentBefore(read.body, start - read.from);
  // Raw markup is text by its own definition: the compile writes each line as it stands.
  const { textFrom = start - indent, textTo = end } = construct;
  const own = read.body.slice(textFrom - read.from, textTo - read.from);
  const text = inOwnMarks(node, place.after, own, read.writing.markdown);
  const apart = startsPastQuote(read, place) ? '\n' : '';
  const whole = `${apart}${text}${linesAfter(read, node, to, style)}${endsBeforeQuote(read, place) ? '\n' : ''}`;
  const blocks = rawParagraphs(whole, style, read.writing);
  if (blocks === undefined) {
    problems.push(`"${text}" can't come in. ${noLines(style)}`);
  }
  return blocks ?? [];
}

/** Whether a block comes in as raw markup, in a style that the classification gives it. */
function comesInRaw(read: FileBlocks, node: RootContent): boolean {
  const style = read.constructs.get(read.from + spanOf(node).start)?.style;
  return style?.by === 'raw' && style.style !== undefined;
}

/**
 * A top-level node as blocks: placed, or as it stands where it has no place. A definition that a layout
 * writes has none.
 */
function nodeBlocks(read: FileBlocks, place: NodePlace, problems: string[]): TextBlock[] {
  const { node } = place;
  if (read.constructs.get(read.from + spanOf(node).start)?.byLayout) {
    return [];
  }
  if (comesInRaw(read, node)) {
    return rawBlocks(read, place, '', problems);
  }
  let blocks: TextBlock[] = [];
  orStop(
    () => {
      blocks = placedBlocks(read, node);
    },
    (why) => {
      blocks = rawBlocks(read, place, why, problems);
    },
  );
  return blocks;
}

/**
 * A piece of a file's Markdown as blocks, with its classification's styles.
 *
 * @param text - The file's text.
 * @param classified - The file's classification, as `classifyFolder` gives it.
 * @param place - The piece: one item's own text.
 * @param writing - How the compile writes text, as `compileWriting` gives it.
 * @param after - The line breaks after the piece that its last block holds.
 * @returns The top-level nodes of the Markdown, the blocks of each, and why a construct with no place
 *   and no style given can't come in.
 */
export function blocksByNode(
  text: string,
  { file: name, constructs, notes }: Pick<ClassifiedFile, 'file' | 'constructs' | 'notes'>,
  place: BlockPlace,
  writing: CompileWriting,
  after?: string,
): { nodes: RootContent[]; blocks: TextBlock[][]; raw: boolean[]; problems: string[] } {
  const from = place.start;
  const marks = withoutMarks(text.slice(from, place.end), from, constructs);
  // A link takes its address from a definition anywhere in the file, and a footnote apart from the
  // sections its text, so the reader gets each one.
  const defined = constructs.filter(({ kind }) => kind === 'definition').map((each) => each.place);
  const elsewhere = defined
    .filter((each) => each.start < from || each.end > place.end)
    .map((each) => text.slice(each.start, each.end));
  const ownNotes = notes === undefined ? [] : [text.slice(notes.start, notes.end)];
  const read = [marks.body, ...elsewhere, ...ownNotes].join('\n\n');
  // Raw markup has no text cut before it, so its line reads as the file has it.
  const begun = marks.runs
    .filter(({ style }) => !writing.keepsAsTyped(style))
    .map(({ start }) => start);
  const blockConstructs = constructs
    .filter(({ kind }) => !INLINE.has(kind))
    .map((construct) => cutPlaces(construct, marks.cutBefore));
  const all = fileTree(name, read, begun, lostWordsIn(blockConstructs, from)).children;
  const nodes = all.filter((node) => spanOf(node).start < marks.body.length);
  const file: FileBlocks = {
    body: marks.body,
    from,
    constructs: new Map(blockConstructs.map((each) => [each.place.start, each])),
    notes: notesIn(all),
    runs: marks.runs,
    typed: [
      ...typedPlaces(blockConstructs, writing, 'own', from),
      ...marks.runs.filter(({ style }) => writing.keepsAsTyped(style)),
    ],
    writing,
    definitions: [definitionsIn(nodes, marks.body), ...ownNotes].filter(Boolean).join('\n\n'),
    end: after ?? /^\n*$/.exec(text.slice(place.end))?.[0] ?? '',
  };
  const problems: string[] = [];
  const blocks = nodes.map((node, at) =>
    nodeBlocks(file, { node, before: nodes[at - 1], after: nodes[at + 1] }, problems),
  );
  const last = nodes.at(-1);
  const breaks = last && marks.body.slice(spanOf(last).end).split('\n').length - 1;
  const end = after === undefined || breaks === undefined ? undefined : breaks + after.length;
  const styleBefore = (at: number) =>
    [...file.constructs.values()].findLast((each) => each.place.start < from + at)?.style;
  const style = styleBefore(marks.body.length);
  const raw = nodes.map((node) => comesInRaw(file, node));
  const isFileEnd = !/\S/.test(text.slice(place.end));
  const space = {
    nodes,
    blocks,
    raw,
    given: nodes.map((node) => styleBefore(spanOf(node).end)),
    end:
      last && (hasSpaceAfter(last, style, writing) || endsInBesideLists({ nodes, raw }, writing))
        ? end
        : undefined,
    notesFrom: isFileEnd ? firstEndNote(nodes, raw) : undefined,
  };
  const spaced = withSpace(space, writing);
  return {
    nodes,
    blocks:
      writing.returnsAfterSpace && end !== undefined
        ? withEndLines(spaced, { lines: end, isFileEnd }, style, writing)
        : spaced,
    raw,
    problems,
  };
}
