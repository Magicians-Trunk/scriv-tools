/**
 * The lists of a file that hold the items of more than one section, where a section layout writes the mark
 * that starts a list item, such as `<$n>. `. Markdown reads the texts of two such sections as one list.
 */
import type { RootContent } from 'mdast';
import type { BoundText } from '../rtf/bound-text.ts';
import { sectionCuts } from './file-sections.ts';
import { startsWithMark } from './mark-runs.ts';
import { placedLines } from './placed-lines.ts';

/** Where each section of a compile starts that starts with text of its layout, right before the item's own. */
export const startsInCompile = (compiled: BoundText): ReadonlySet<number> =>
  new Set(
    placedLines(compiled).flatMap((line, at, lines) =>
      startsWithMark(line) && lines[at - 1]?.section !== line.section ? [line.start] : [],
    ),
  );

/** Where each of those sections starts in the file. */
export function startsInFile(compiled: BoundText, markdown: string): ReadonlySet<number> {
  const starts = startsInCompile(compiled);
  return starts.size === 0
    ? starts
    : new Set(
        sectionCuts(compiled, markdown).flatMap((cut) => (starts.has(cut.was) ? [cut.now] : [])),
      );
}

/** Blocks where each list is parted before the items that start at some places. */
export const withListsParted = (
  nodes: readonly RootContent[],
  starts: ReadonlySet<number>,
): RootContent[] =>
  nodes.flatMap((node) => {
    if (node.type !== 'list') {
      return [node];
    }
    const { children } = node;
    const cuts = children.flatMap(({ position }, at) =>
      at > 0 && starts.has(position!.start.offset!) ? [at] : [],
    );
    return [0, ...cuts].map((from, nth): RootContent => {
      const own = children.slice(from, cuts[nth]);
      const position = { start: own[0]!.position!.start, end: own.at(-1)!.position!.end };
      return cuts.length === 0 ? node : { ...node, children: own, position };
    });
  });
