/**
 * Headings with a line of `=` or `-` under them, as the sections of a file read them. A layout writes
 * a title with hashes, which mean the same. So such a heading runs back to its form with hashes, as a
 * replacement runs back to what it found, and each place in the file keeps its place.
 */
import type { Heading, RootContent } from 'mdast';
import { closesMetadata } from '../compile/heading-anchors.ts';
import { literalPattern } from '../compile/literal-pattern.ts';
import type { RowBack } from '../compile/text-steps-back.ts';
import { spanOf } from './typed-places.ts';
import { isWrittenUnderline } from './written-underlines.ts';
import type { UnderlineReading } from './written-underlines.ts';

/** The end of a heading's words that hashes before them would make a mark of the heading's end. */
const CLOSING_HASHES = /(?:^|[ \t])#+$/;

/** A line end inside a heading's words, with the spaces around it, which reads as one space. */
const LINE_END = /[ \t]*\n[ \t]*/g;

/**
 * A heading with a line under it, as one with hashes. None for one with hashes already, and for one
 * whose words end in hashes, which would go.
 *
 * @param heading - The heading.
 * @param body - The Markdown that it is in.
 */
export function withHashes(heading: Heading, body: string): string | undefined {
  const { start, end } = heading.position!;
  // A heading with hashes is on one line. An underlined one ends on the line of its underline.
  if (start.line === end.line) {
    return undefined;
  }
  const source = body.slice(start.offset, end.offset);
  const words = source.slice(0, source.lastIndexOf('\n')).trim().replaceAll(LINE_END, ' ');
  return CLOSING_HASHES.test(words) ? undefined : `${'#'.repeat(heading.depth)} ${words}`;
}

/** The headings of a file with a line under them that stand as those with hashes do. */
interface UnderlinedBack {
  /** The row that turns each of them into one with hashes, or none where there is none. */
  rows: RowBack[];
  /** Whether a block is one of them. */
  has: (node: RootContent) => boolean;
}

/**
 * The headings with a line under them, run back to those with hashes. The end of a metadata block reads
 * as one, and is no title. A line that the project's own compile writes runs back with what wrote it.
 *
 * @param reading - What the project writes, and what runs it back.
 * @param nodes - The top-level blocks of the Markdown.
 * @param body - The Markdown.
 */
export function underlinedBack(
  reading: UnderlineReading,
  nodes: readonly RootContent[],
  body: string,
): UnderlinedBack {
  const forms = new Map<string, string>();
  const turned = new Set<RootContent>();
  for (const [at, node] of nodes.entries()) {
    if (node.type === 'heading' && !closesMetadata(node, nodes[at - 1], body)) {
      const hashed = withHashes(node, body);
      const { start, end } = spanOf(node);
      if (hashed !== undefined && !isWrittenUnderline(reading, nodes, at, body)) {
        turned.add(node);
        forms.set(body.slice(start, end), hashed);
      }
    }
  }
  const has = (node: RootContent) => turned.has(node);
  if (forms.size === 0) {
    return { rows: [], has };
  }
  // One heading can start with another one's lines, so the longest goes first.
  const sources = [...forms.keys()].toSorted((a, b) => b.length - a.length);
  const patterns = sources.map((source) => literalPattern(source, false));
  const row: RowBack = {
    pattern: new RegExp(
      `(?<![^\\n])(?:${patterns.map(({ source }) => source).join('|')})(?![^\\n])`,
      `g${patterns[0]!.flags}`,
    ),
    back: (found) => forms.get(found)!,
    longest: sources[0]!.length,
  };
  return { rows: [row], has };
}
