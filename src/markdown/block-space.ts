/**
 * The empty lines between the blocks of a file, as the space after each paragraph. The compile turns
 * that space into empty lines again.
 */
import type { RootContent } from 'mdast';
import type { ConstructStyle } from './classify-constructs.ts';
import type { CompileWriting } from './compile-writing.ts';
import { holdsList, listGaps, mixesKinds } from './list-gaps.ts';
import { joinInProject } from './joined-blocks.ts';
import type { TextBlock } from './markdown-tree.ts';

/** A paragraph of no text, which the compile writes as an empty line. */
export const EMPTY_LINE: TextBlock = {
  kind: 'text',
  shape: { kind: 'paragraph' },
  atoms: [],
  isEmptyLine: true,
};

/** Empty paragraphs with no space, each of which the compile writes as one empty line. */
const emptyLinesAlone = (length: number): TextBlock[] =>
  Array.from({ length }, () => ({ ...EMPTY_LINE, linesAfter: 0 }));

/** An empty paragraph that parts two blocks which the project would join. */
const PARTING_LINE: TextBlock = { ...EMPTY_LINE, linesAfter: 0, parts: true };

/** The blocks of a node with their last empty paragraph as the one that parts it from the next node. */
const withPartingLast = (own: readonly TextBlock[]): TextBlock[] => [
  ...own.slice(0, -1),
  { ...own.at(-1)!, parts: true },
];

/** How many empty lines stand between a node and the one after it. */
export const linesBetween = (
  { position: one }: Pick<RootContent, 'position'>,
  { position: next }: Pick<RootContent, 'position'>,
): number => next!.start.line - one!.end.line - 1;

/** The style of the format that writes code. One for a language that the format lacks is made from it. */
const codeStyleOf = (style: string | undefined, { hasStyle, codeStyle }: CompileWriting): string =>
  style !== undefined && hasStyle(style) ? style : codeStyle;

/** Whether a block is text whose space is its own, not that of a style that its Markdown means. */
const hasOwnSpace = ({ shape, style }: TextBlock, writing: CompileWriting) =>
  shape.kind !== 'cell' &&
  !(shape.kind === 'code' && writing.setsSpace(codeStyleOf(style, writing))) &&
  (style === undefined
    ? shape.kind === 'paragraph' || shape.kind === 'list'
    : !writing.spacesStyle(style));

/**
 * Whether the empty line after a quote is in the compile with no space after the quote: the compile
 * of rich text writes one after each quote, and so do a list and raw markup that start past it.
 */
export const isWrittenAfterQuote = (
  next: { type: RootContent['type']; isList: boolean; isRaw: boolean },
  { scripts }: Pick<CompileWriting, 'scripts'>,
): boolean => scripts || next.isList || (next.isRaw && next.type === 'blockquote');

/** Which node is the first of the footnotes at the end of a section that the project holds, if any. */
export function firstEndNote(
  nodes: readonly RootContent[],
  raw: readonly boolean[],
): number | undefined {
  const text = nodes.findLastIndex(({ type }, at) => type !== 'footnoteDefinition' || raw[at]);
  return text === nodes.length - 1 ? undefined : text + 1;
}

/** The top-level nodes of a section, their blocks, and where the section ends. */
interface NodeSpace {
  nodes: readonly RootContent[];
  blocks: TextBlock[][];
  /** Whether each node comes in as raw markup, whose text holds the line breaks after it. */
  raw: readonly boolean[];
  /** What gives the last construct of each node a style. */
  given: readonly (ConstructStyle | undefined)[];
  /** How many line breaks the space after its last paragraph writes, where it can write any. */
  end: number | undefined;
  /** Which node is the first of the footnotes that end the file, if any. */
  notesFrom: number | undefined;
}

/**
 * How many empty lines the file has after a block. None given where the block's kind says it, as for
 * a list item with other text after it.
 */
function linesOf(space: NodeSpace, writing: CompileWriting, at: number, place: number) {
  const { nodes, blocks, raw, end } = space;
  const own = blocks[at]!;
  const isLast = place === own.length - 1;
  if (raw[at]) {
    return undefined;
  }
  // The space after a quote's last paragraph writes the quote's mark on the empty line.
  const { shape, tight, spaced, loose } = own[place]!;
  const isLastQuote = isLast && shape.kind === 'quote';
  if (isLast && at === nodes.length - 1) {
    return isLastQuote ? 0 : end;
  }
  const next = nodes[at + 1]!;
  const isList = blocks[at + 1]?.[0]?.shape.kind === 'list';
  const isRaw = raw[at + 1]!;
  if (isLastQuote && isWrittenAfterQuote({ type: next.type, isList, isRaw }, writing)) {
    return 0;
  }
  if (shape.kind === 'list') {
    // The items of two lists in no style stand together, but for the space of the last one before.
    return isLast && isList && spaced && !loose
      ? Math.min(linesBetween(nodes[at]!, next), 1)
      : undefined;
  }
  if (!isLast) {
    return Number(!tight);
  }
  // The compile writes an empty line before the footnotes itself.
  const byCompile = Number(at + 1 === space.notesFrom);
  return Math.max(linesBetween(nodes[at]!, next) - byCompile, 0);
}

/**
 * Whether the space after the last paragraph of a node can write line breaks. A table has none, and
 * raw markup holds its line breaks as text. The format can set the space of a list's style itself.
 *
 * @param node - The node.
 * @param style - What gives the last construct in it a style.
 * @param writing - How the compile writes text, as `compileWriting` gives it.
 */
export function hasSpaceAfter(
  node: RootContent,
  style: ConstructStyle | undefined,
  {
    tightStyles: tight,
    tightLists,
    endsLists,
  }: Pick<CompileWriting, 'tightStyles' | 'tightLists' | 'endsLists'>,
): boolean {
  if (node.type === 'table' || style?.by === 'raw') {
    return false;
  }
  // An item with an empty line after it is in no style, so it has a space of its own. So has each item
  // of a list of numbers with bullets in it, where a list style writes a line break after its run.
  if (node.type !== 'list' || listGaps(node).includes(true) || (endsLists && mixesKinds(node))) {
    return true;
  }
  const named = style !== undefined && 'style' in style ? style.style : undefined;
  return named === undefined ? !(tightLists && holdsList(node)) : !tight.has(named);
}

/**
 * How many line breaks the compile writes after the last block of an item: those of its style's text,
 * and its space. A cell has none, and raw markup holds them all.
 */
function breaksAtEnd(
  { shape, style, linesAfter, raw, spaced }: TextBlock,
  given: ConstructStyle | undefined,
  writing: CompileWriting,
): number | undefined {
  if (shape.kind === 'cell') {
    return 0;
  }
  const named = style ?? (given && 'style' in given ? given.style : undefined);
  // An inner item in no style writes none, unless it has a space.
  const isUnstyled =
    shape.kind === 'list' &&
    ((named === undefined && shape.level > 0) || (spaced === true && style === undefined));
  if (isUnstyled && !raw && linesAfter === undefined) {
    return 0;
  }
  if (raw || named === undefined || (style === undefined && linesAfter !== undefined)) {
    return undefined;
  }
  const own = shape.kind === 'code' ? codeStyleOf(named, writing) : named;
  const bySpace = writing.setsSpace(own) ? undefined : linesAfter;
  return writing.breaksOfStyle(own).run + (bySpace ?? writing.linesAfterEither(own));
}

/** The fewest empty paragraphs after a table that the compile writes a line break for. */
const LINES_AFTER_TABLE = 2;

/**
 * The blocks of an item with an empty paragraph for each line break at its end that its last block does
 * not write. The compile writes no line break for one empty paragraph after a table, and two for two. So
 * a table with another section after it takes two, which keeps the two apart, unless the compile does.
 *
 * @param blocks - The blocks of each node, with their space.
 * @param end - How many line breaks end the item, and whether they end its file.
 * @param given - What gives the last construct of the item a style.
 * @param writing - How the compile writes text.
 */
export function withEndLines(
  blocks: readonly TextBlock[][],
  { lines, isFileEnd }: { lines: number; isFileEnd: boolean },
  given: ConstructStyle | undefined,
  writing: CompileWriting,
): TextBlock[][] {
  const last = blocks.at(-1)?.at(-1);
  if (last === undefined) {
    return [...blocks];
  }
  const isAlone = last.shape.kind === 'cell' && lines === 1;
  const isParted = isFileEnd || writing.markdown.tablesApart === true;
  const end = isAlone ? Number(!isParted) * LINES_AFTER_TABLE : lines;
  const written = breaksAtEnd(last, given, writing);
  const missing = written === undefined ? 0 : Math.max(end - written, 0);
  return blocks.map((own, at) =>
    at === blocks.length - 1 ? [...own, ...emptyLinesAlone(missing)] : own,
  );
}

/**
 * How many empty paragraphs follow the last paragraph of a node, for the empty lines before the next
 * node that its style does not write. The style of a heading has its own space, whatever the file has.
 */
function linesPastStyle(space: NodeSpace, writing: CompileWriting, at: number, place: number) {
  const { nodes, blocks, raw, given, notesFrom } = space;
  const own = blocks[at]!;
  const next = nodes[at + 1];
  const block = own[place]!;
  if (next === undefined || place < own.length - 1 || raw[at] || block.shape.kind === 'quote') {
    return 0;
  }
  // The compile writes an empty line before the footnotes itself.
  const lines = linesBetween(nodes[at]!, next) - Number(at + 1 === notesFrom);
  // The compile writes the one empty line after a table itself, and none for one empty paragraph.
  if (block.shape.kind === 'cell') {
    return lines < LINES_AFTER_TABLE ? 0 : lines;
  }
  // An item in no style writes one empty line itself.
  if (block.shape.kind === 'list' && hasSpaceAfter(nodes[at]!, given[at], writing)) {
    return Math.max(lines - 1, 0);
  }
  const written = breaksAtEnd(block, given[at], writing);
  // Where the style writes none, the compile sets a list and other text apart by one line, as a table.
  const isApart =
    block.shape.kind === 'list' &&
    blocks[at + 1]?.[0]?.shape.kind !== 'list' &&
    at + 1 !== notesFrom;
  if (written === 0 && isApart && lines === 1) {
    return 0;
  }
  return written === undefined ? 0 : Math.max(lines - written, 0);
}

/** A node of a file, with the blocks that it comes in as. */
interface NodeBlocks {
  node: RootContent;
  blocks: readonly TextBlock[];
  isRaw: boolean;
}

/** Whether a project joins the last paragraph of a node to the first one of the next node. */
export function joinsNext(one: NodeBlocks, next: NodeBlocks, writing: CompileWriting): boolean {
  const last = one.blocks.at(-1);
  const first = next.blocks[0];
  return (
    last !== undefined &&
    first !== undefined &&
    !first.continues &&
    !one.isRaw &&
    !next.isRaw &&
    joinInProject(
      { node: one.node, style: last.style },
      { node: next.node, style: first.style },
      writing,
    )
  );
}

/**
 * Whether a node is a table that opens an item, with other text than a list after it. A compile that
 * converts rich text writes no empty line between the two, so a reader would take the text as a row.
 */
const opensAtTable = ({ nodes, raw }: NodeSpace, { scripts }: CompileWriting, at: number) =>
  scripts &&
  at === 0 &&
  nodes[0]!.type === 'table' &&
  !raw[0] &&
  nodes.length > 1 &&
  nodes[1]!.type !== 'list';

/**
 * The blocks of each node, with an empty paragraph after each one that the project would join to the
 * next. It takes the place of a line of the space before it, where there is one.
 */
const withPartedRuns = (
  space: NodeSpace,
  blocks: readonly TextBlock[][],
  writing: CompileWriting,
): TextBlock[][] =>
  blocks.map((own, at) => {
    const last = own.at(-1);
    const [one, next] = [at, at + 1].map((place) => ({
      node: space.nodes[place]!,
      blocks: space.blocks[place] ?? [],
      isRaw: space.raw[place]!,
    }));
    const isOpening = opensAtTable(space, writing, at);
    if (last === undefined || !(isOpening || joinsNext(one!, next!, writing))) {
      return own;
    }
    // Such a format holds each empty line of the file as a paragraph already.
    if (writing.keepsReturns && linesBetween(one!.node, next!.node) > 0) {
      return own;
    }
    if (last.isEmptyLine) {
      return withPartingLast(own);
    }
    const { linesAfter } = last;
    const kept = linesAfter ? { ...last, linesAfter: linesAfter - 1 } : last;
    return [...own.slice(0, -1), kept, PARTING_LINE];
  });

/** Whether a block is a list item that no style is given. */
const isPlainItem = ({ shape, style }: TextBlock): boolean =>
  shape.kind === 'list' && style === undefined;

/**
 * The blocks of each node, where the list right above the footnotes that end the file has no space and
 * no style that ends it. The compile writes the empty line before the footnotes itself.
 */
function withListAboveNotes(
  { nodes, raw, notesFrom }: NodeSpace,
  blocks: TextBlock[][],
  { endsLists }: CompileWriting,
): TextBlock[][] {
  const at = (notesFrom ?? 0) - 1;
  if (nodes[at]?.type !== 'list' || raw[at]) {
    return blocks;
  }
  const own = blocks[at]!;
  const linesAfter = Math.max(linesBetween(nodes[at], nodes[at + 1]!) - 1, 0);
  if (!own.every(isPlainItem) || !(endsLists || own.at(-1)!.loose)) {
    return blocks;
  }
  const plain = own.map((block, place) => ({
    ...block,
    spaced: true as const,
    ...(place === own.length - 1 ? { linesAfter } : {}),
  }));
  return blocks.with(at, plain);
}

/** The nodes of each run of lists, where one of them stands right under another. */
function besideLists({ nodes, raw }: Pick<NodeSpace, 'nodes' | 'raw'>): number[][] {
  const runs: number[][] = [[]];
  for (const [at, { type }] of nodes.entries()) {
    if (type === 'list' && !raw[at]) {
      runs.at(-1)!.push(at);
    } else {
      runs.push([]);
    }
  }
  return runs.filter((run) =>
    run.slice(1).some((at) => linesBetween(nodes[at - 1]!, nodes[at]!) === 0),
  );
}

/**
 * Whether the last node is a list of such a run. Its items take no style where a list style writes a
 * line break after its run, so the space of the last one writes the line breaks that end the item.
 */
export const endsInBesideLists = (
  space: Pick<NodeSpace, 'nodes' | 'raw'>,
  { endsLists, spaces }: Pick<CompileWriting, 'endsLists' | 'spaces'>,
): boolean =>
  endsLists && spaces && besideLists(space).some((run) => run.at(-1) === space.nodes.length - 1);

/**
 * The blocks of each node, where no item takes a style in lists that stand right under each other. A
 * list style that writes a line break after its run would part them.
 */
function withListsBeside(
  space: NodeSpace,
  blocks: TextBlock[][],
  { endsLists }: CompileWriting,
): TextBlock[][] {
  if (!endsLists) {
    return blocks;
  }
  const { nodes, end } = space;
  const beside = new Set(besideLists(space).flat());
  return blocks.map((own, at) => {
    if (!beside.has(at) || !own.every(isPlainItem)) {
      return own;
    }
    const next = nodes[at + 1];
    const linesAfter = next === undefined ? end : linesBetween(nodes[at]!, next);
    return own.map((block, place) => ({
      ...block,
      spaced: true as const,
      ...(place === own.length - 1 && linesAfter !== undefined ? { linesAfter } : {}),
    }));
  });
}

/**
 * The blocks of each node, where a paragraph says how many empty lines stand after it, and so does
 * the list item that ends a section. A style whose own space comes to that number says nothing. In a
 * run of a style that the format gives no space, each empty line is a paragraph of the run.
 */
export function withSpace(space: NodeSpace, writing: CompileWriting): TextBlock[][] {
  const blocks = writing.spaces
    ? withListAboveNotes(
        space,
        withListsBeside(space, withFileSpace(space, writing), writing),
        writing,
      )
    : space.blocks;
  return withPartedRuns(space, blocks, writing);
}

/** The style of a block, or the one that its Markdown means for a quote in no list. */
const styleOf = (block: TextBlock, given: ConstructStyle | undefined): string | undefined =>
  block.shape.kind === 'quote' &&
  block.shape.inList === undefined &&
  block.style === undefined &&
  given &&
  'style' in given
    ? given.style
    : block.style;

/** The blocks of each node, with the space or the empty paragraphs for the empty lines of the file. */
const withFileSpace = (space: NodeSpace, writing: CompileWriting): TextBlock[][] =>
  space.blocks.map((own, at) =>
    own.flatMap((block, place) => {
      const style = styleOf(block, space.given[at]);
      const inFile = hasOwnSpace({ ...block, style }, writing)
        ? linesOf(space, writing, at, place)
        : undefined;
      const next = own[place + 1] ?? space.blocks[at + 1]?.[0];
      const written = style === undefined ? undefined : writing.breaksOfStyle(style);
      const byStyle = (next?.continues ? written?.paragraph : written?.run) ?? 0;
      const lines = inFile === undefined ? undefined : Math.max(inFile - byStyle, 0);
      if (next?.continues && lines !== undefined && writing.tightStyles.has(block.style)) {
        const empty = { ...EMPTY_LINE, style: next.style!, continues: true as const };
        return [block, ...Array.from({ length: lines }, () => empty)];
      }
      const isStyles = block.style !== undefined && lines === writing.linesAfterStyle(block.style);
      // The space of a quote writes the quote's mark on each empty line.
      if (lines && block.shape.kind === 'quote' && place === own.length - 1) {
        return [{ ...block, linesAfter: 0 }, ...emptyLinesAlone(lines)];
      }
      if (lines !== undefined) {
        return isStyles ? block : { ...block, linesAfter: lines };
      }
      return [block, ...emptyLinesAlone(linesPastStyle(space, writing, at, place))];
    }),
  );
