/**
 * The lists of a file that hold the items of more than one section, where a section layout writes the mark
 * that starts a list item, such as `<$n>. `. Markdown reads the texts of two such sections as one list.
 */
import type { RootContent } from 'mdast';
import type { BoundText } from '../rtf/bound-text.ts';
import { alignedFile, sectionCuts } from './file-sections.ts';
import { startsWithMark } from './mark-runs.ts';
import { placedLines } from './placed-lines.ts';

/** Where each section of a compile starts that starts with text of its layout, right before the item's own. */
export const startsInCompile = (compiled: BoundText): ReadonlySet<number> =>
  new Set(
    placedLines(compiled).flatMap((line, at, lines) =>
      startsWithMark(line) && lines[at - 1]?.section !== line.section ? [line.start] : [],
    ),
  );

/** Where each of those sections starts in the file. The first section of a file has no cut before it. */
export function startsInFile(compiled: BoundText, markdown: string): ReadonlySet<number> {
  const starts = startsInCompile(compiled);
  if (starts.size === 0) {
    return starts;
  }
  const { was, now, steps } = alignedFile(compiled, markdown);
  const first = steps
    .filter((step) => step.kind === 'same' || step.kind === 'changed')
    .filter((step) => step.was === 0 && starts.has(was[0]!.start))
    .map((step) => now[step.now]!.start);
  const cuts = sectionCuts(compiled, markdown);
  return new Set([...first, ...cuts.flatMap((cut) => (starts.has(cut.was) ? [cut.now] : []))]);
}

/**
 * Blocks where each list is parted around the items that start at some places. Such an item is a paragraph of
 * its section, so a list right below it is a list of its own, which starts from its own number.
 */
export const withListsParted = (
  nodes: readonly RootContent[],
  text: string,
  starts: ReadonlySet<number>,
): RootContent[] =>
  nodes.flatMap((node) => {
    if (node.type !== 'list') {
      return [node];
    }
    const { children } = node;
    const isStart = (at: number) => starts.has(children[at]!.position!.start.offset!);
    const cuts = children.flatMap((_, at) =>
      at > 0 && (isStart(at) || isStart(at - 1)) ? [at] : [],
    );
    return [0, ...cuts].map((from, nth): RootContent => {
      const own = children.slice(from, cuts[nth]);
      const position = { start: own[0]!.position!.start, end: own.at(-1)!.position!.end };
      const number = Number.parseInt(text.slice(position.start.offset), 10);
      const start = node.ordered ? number : node.start;
      return cuts.length === 0 ? node : { ...node, start, children: own, position };
    });
  });
