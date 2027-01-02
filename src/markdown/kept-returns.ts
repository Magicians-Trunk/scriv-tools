/**
 * The empty lines of a file in a format that has a single return between its sections and turns no
 * paragraph spacing into empty lines. Each one there is a paragraph of its own, so that the compile
 * writes it again.
 */
import type { Blockquote, List } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import { SINGLE_RETURN } from '../compile/section-layout.ts';
import type { Separators } from '../compile/section-layout.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import { EMPTY_LINE, linesBetween } from './block-space.ts';
import { blocksByNode } from './classified-blocks.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { EndInFile } from './end-in-file.ts';
import { listGaps } from './list-gaps.ts';
import type { TextBlock } from './markdown-tree.ts';

/** Whether a format has a single return among the separators that its sections can take. */
export const hasSingleReturn = ({
  textSeparators,
  folderSeparators,
  layouts,
}: CompileFormat): boolean =>
  [
    textSeparators,
    folderSeparators,
    ...[...layouts.values()].flatMap(({ separators }) => separators ?? []),
  ].some(({ before, between, after }) => [before, between, after].includes(SINGLE_RETURN));

/** Whether a layout's own separators write a single return before and after each of its sections. */
const areSingleReturns = ({ before, between, after }: Separators): boolean =>
  (after === undefined ? [before, between] : [after]).every((text) => text === SINGLE_RETURN);

/** Whether a single return goes between any two texts of a format, whatever their layouts. */
export const hasOnlySingleReturns = (format: CompileFormat): boolean =>
  (format.textSeparators.after ?? format.textSeparators.between) === SINGLE_RETURN &&
  [...format.layouts.values()].every(
    ({ separators }) => separators === undefined || areSingleReturns(separators),
  );

/** Whether an empty line stands between the paragraphs of a list or of a quote. */
const holdsGap = (node: List | Blockquote): boolean =>
  node.type === 'list'
    ? listGaps(node).includes(true)
    : node.children.slice(1).some((next, at) => linesBetween(node.children[at]!, next) > 0);

/** What the ingest says of the empty lines inside a list or a quote that do not come in. */
const gapsLeft = ({ type, position }: List | Blockquote, linesBefore: number): string =>
  `The empty lines inside the ${type === 'list' ? 'list' : 'quote'} on line ${linesBefore + position!.start.line} do not come in, since the compile writes none there. Turn on paragraph spacing in the format's conversion to plain text to keep them.`;

/** The own text of one section of a file. */
export interface OwnText {
  /** Where it stands in the file. */
  place: BlockPlace;
  /** The line breaks after it that no separator writes, where the project can hold them. */
  after: string | undefined;
  /** Whether it comes in over the text of an item that the project had. */
  isHeld: boolean;
  /** Its top-level blocks that stay out, by their order, if any. */
  out?: ReadonlySet<number> | undefined;
}

/** The blocks of a node, whose last one with text says how it ends in the file. */
const withEnd = (blocks: readonly TextBlock[], inFile: EndInFile): TextBlock[] =>
  blocks.map((block, at) =>
    at === blocks.findLastIndex(({ isEmptyLine }) => !isEmptyLine) ? { ...block, inFile } : block,
  );

/** The blocks of an item's text, whose first one says how many empty lines the text starts with. */
const withStart = (blocks: readonly TextBlock[], linesFirst: number): TextBlock[] =>
  blocks.map((block, at) => (at === 0 ? { ...block, linesFirst } : block));

/**
 * A section's own text as blocks, with its classification's styles, and with its empty lines where
 * the compile writes them only as paragraphs.
 *
 * @param text - The file's text.
 * @param classified - The file's classification, as `classifyFolder` gives it.
 * @param own - The section's own text.
 * @param writing - How the compile writes text, as `compileWriting` gives it.
 * @returns The blocks, why a construct with no place and no style given can't come in, and each
 *   empty line that does not come in, in words.
 */
export function classifiedBlocks(
  text: string,
  classified: ClassifiedFile,
  { place, after, isHeld, out = new Set() }: OwnText,
  writing: CompileWriting,
): { blocks: TextBlock[]; problems: string[]; left: string[] } {
  const read = blocksByNode(text, classified, place, writing, after);
  const { nodes, problems } = read;
  const comes = (_: unknown, at: number) => !out.has(at);
  const linesBefore = text.slice(0, place.start).split('\n').length - 1;
  const blocks = isHeld
    ? read.blocks.map((own, at) => {
        const [node, next] = [nodes[at]!, nodes[at + 1]];
        const begun = at === 0 ? withStart(own, node.position!.start.line - 1) : own;
        return withEnd(begun, {
          line: linesBefore + node.position!.end.line,
          lines: next ? Math.max(linesBetween(node, next), 0) : after?.length,
          isRaw: read.raw[at]! && writing.spaces,
          ...(writing.keepsReturns && node.type === 'list' && holdsGap(node)
            ? {
                gaps: {
                  count: listGaps(node).filter(Boolean).length,
                  said: gapsLeft(node, linesBefore),
                },
              }
            : {}),
        });
      })
    : read.blocks.map((own, at) => (out.has(at) ? [] : own));
  if (!writing.keepsReturns) {
    return { blocks: blocks.flat(), problems, left: [] };
  }
  const kept = nodes.flatMap((node, at) => {
    if (out.has(at)) {
      return [];
    }
    const next = nodes[at + 1];
    const length = next ? Math.max(linesBetween(node, next), 0) : (after?.length ?? 0);
    // An empty line inside a run of a style is a paragraph of the run, which goes on after it.
    const following = blocks[at + 1]?.[0];
    const style = following?.continues ? following.style : undefined;
    const empty = style === undefined ? EMPTY_LINE : { ...EMPTY_LINE, style };
    return [...blocks[at]!, ...Array.from({ length }, () => empty)];
  });
  const left = nodes
    .filter(comes)
    .filter((node) => node.type === 'list' || node.type === 'blockquote')
    .filter((node) => holdsGap(node) && !(isHeld && node.type === 'list'))
    .map((node) => gapsLeft(node, linesBefore));
  return { blocks: kept, problems, left };
}
