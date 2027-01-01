/** Where empty lines part the lines of a paragraph in blocks, or join them. */
import type { RootContent } from 'mdast';
import type { AlignedLine } from '../compare/align.ts';
import { isPartedIn } from './changed-lines.ts';
import type { BesideBlocks } from './changed-lines.ts';

const isPaired = (line: AlignedLine) => line.was !== undefined && line.now !== undefined;

/** A text with its blocks. */
interface TextBlocks {
  text: string;
  nodes: readonly RootContent[];
}

/** The block right beside a pair of blocks each way, where only one side has it. */
function besidePair(
  lines: readonly AlignedLine[],
  at: number,
  side: 'was' | 'now',
  nodes: readonly RootContent[],
): BesideBlocks {
  const isStop = (line: AlignedLine) => isPaired(line) || line[side] !== undefined;
  const alone = (line: AlignedLine | undefined) =>
    line === undefined || isPaired(line) ? undefined : nodes[line[side]!];
  return {
    before: alone(lines.slice(0, at).findLast(isStop)),
    after: alone(lines.slice(at + 1).find(isStop)),
  };
}

/**
 * Whether empty lines that came part a paragraph's lines in more than one block, or some that went
 * join the lines of more than one. Then the pair of blocks does not hold the same lines.
 */
export function partsOrJoins(
  was: TextBlocks,
  now: TextBlocks,
  lines: readonly AlignedLine[],
  at: number,
): boolean {
  const pair = lines[at]!;
  const old = { text: was.text, node: was.nodes[pair.was!]! };
  const said = { text: now.text, node: now.nodes[pair.now!]! };
  return (
    isPartedIn(old, said, besidePair(lines, at, 'now', now.nodes)) ||
    isPartedIn(said, old, besidePair(lines, at, 'was', was.nodes))
  );
}
