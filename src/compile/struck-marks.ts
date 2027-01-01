/**
 * The tildes of struck-through text, which a format for GitHub's Markdown writes. The compile writes
 * them once the text is final, around each line of the text, with the spaces at its ends outside
 * them. It reads the text back, and writes them only where the reader reads the text as struck.
 */
import type { Nodes } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { LeftOut } from './left-out.ts';
import { withMarks } from './look-marks.ts';
import type { Stretch } from './look-places.ts';
import { ends } from './output.ts';

/** What GitHub's Markdown writes on each side of struck-through text. */
const TILDES = '~~';

/** The struck-through text of a compiled text. */
interface StruckText {
  /** Its stretches, with text that touches in one. */
  struck: Stretch[];
  /** Whether some of it lost its look to text that took its place and the place of text before it. */
  isLost: boolean;
}

/** Finds the struck-through text of a compiled text. */
function struckIn({ marks }: BoundText): StruckText {
  const edges = marks.filter(ofKind('struck')).toSorted((a, b) => a.start - b.start);
  const struck: Stretch[] = [];
  let depth = 0;
  let isLost = false;
  for (const { start, edge, isInside } of edges) {
    if (edge === 'close') {
      depth -= 1;
      struck.at(-1)!.end = start;
    } else {
      const last = struck.at(-1);
      if (depth === 0 && last?.end !== start) {
        struck.push({ start, end: start });
        isLost ||= isInside === true;
      }
      depth += 1;
    }
  }
  return { struck, isLost };
}

/** The part of a stretch on each line that it is on, without the spaces at its ends. */
function onLines(text: string, { start, end }: Stretch): Stretch[] {
  let at = start;
  return text
    .slice(start, end)
    .split('\n')
    .flatMap((line) => {
      const { lead, core } = ends(line);
      const from = at + lead.length;
      at += line.length + 1;
      return core === '' ? [] : [{ start: from, end: from + core.length }];
    });
}

/** The places of the struck-through text in a tree. */
const struckNodes = (node: Nodes): Stretch[] => [
  ...(node.type === 'delete'
    ? [{ start: node.position!.start.offset!, end: node.position!.end.offset! }]
    : []),
  ...('children' in node ? node.children.flatMap((child) => struckNodes(child)) : []),
];

/** The text with tildes around each stretch. */
const written = (bound: BoundText, stretches: readonly Stretch[]): BoundText =>
  withMarks(
    bound,
    stretches.flatMap(({ start, end }) => [
      { at: start, text: TILDES, opens: true },
      { at: end, text: TILDES, opens: false },
    ]),
  );

/** The stretches that a reader reads as struck through, once the tildes of all of them stand. */
function readAsStruck(bound: BoundText, stretches: readonly Stretch[]): Stretch[] {
  const read = new Set(
    struckNodes(markdownTree(written(bound, stretches).text)).map(({ start, end }) =>
      [start, end].join(),
    ),
  );
  return stretches.filter(({ start, end }, at) => {
    const before = at * 2 * TILDES.length;
    return read.has([start + before, end + before + 2 * TILDES.length].join());
  });
}

/**
 * Writes the tildes of the struck-through text. Text that a style of the format strikes through takes
 * no more. It warns where a reader would show the tildes instead, as in code, and where other text
 * took the place of the struck text and the text before it.
 *
 * @param bound - The text, final but for its tildes.
 * @param leftOut - Takes the warning.
 * @returns The text with the tildes, each a `look-marker` mark, and with no struck text left to mark.
 */
export function writeStruck(bound: BoundText, leftOut?: LeftOut): BoundText {
  const { struck, isLost } = struckIn(bound);
  if (struck.length === 0) {
    return bound;
  }
  const plain = new BoundText(
    bound.text,
    bound.marks.filter(({ kind }) => kind !== 'struck'),
  );
  const already = struckNodes(markdownTree(plain.text));
  const wanted = struck
    .flatMap((each) => onLines(plain.text, each))
    .filter(({ start, end }) => !already.some((node) => node.start <= start && end <= node.end));
  let kept = wanted;
  // Tildes that show can change how a reader reads the others, so it reads the rest again.
  for (let read = readAsStruck(plain, kept); read.length < kept.length;) {
    kept = read;
    read = readAsStruck(plain, kept);
  }
  if (isLost || kept.length < wanted.length) {
    leftOut?.add('text-to-markdown/strikethrough');
  }
  return written(plain, kept);
}
