/** The changes of a file's blocks, with how a list holds each block and the marks of the compile. */
import type { RootContent } from 'mdast';
import type { AlignedLine } from '../compare/align.ts';
import { inOwnMarks } from '../markdown/own-marks.ts';
import { blockPlace } from './compiled-changes.ts';
import type { BlockChange, CompiledChange } from './compiled-changes.ts';
import { listStand } from './list-stands.ts';
import type { StylesBack } from './styles-back.ts';

/** The top-level blocks of both texts. */
interface ChangedNodes {
  wasNodes: readonly RootContent[];
  nowNodes: readonly RootContent[];
}

/** A changed block with the marks of the compile, where the change is of all of it and the file has others. */
function ownMarks(
  markdown: string,
  { now }: CompiledChange,
  nodes: readonly RootContent[],
  at: number | undefined,
  { marks }: Pick<StylesBack, 'marks'> = {},
): Pick<CompiledChange, 'own'> {
  const node = at === undefined ? undefined : nodes[at];
  if (marks === undefined || now === undefined || node === undefined) {
    return {};
  }
  const { start, end } = blockPlace(node);
  const text = markdown.slice(now.start, now.end);
  const own =
    now.start === start && now.end === end ? inOwnMarks(node, nodes[at! + 1], text, marks) : text;
  return own === text ? {} : { own };
}

/** The changes of one block, each with how a list holds the block, and with the marks of the compile. */
export function withLists(
  markdown: string,
  changes: readonly BlockChange[],
  { wasNodes, nowNodes }: ChangedNodes,
  { was, now }: Pick<AlignedLine, 'was' | 'now'>,
  styles: StylesBack | undefined,
): BlockChange[] {
  const stands = {
    was: listStand(was === undefined ? undefined : wasNodes[was]),
    now: listStand(now === undefined ? undefined : nowNodes[now]),
  };
  return changes.map((change) => ({
    ...change,
    ...(stands.was || stands.now ? { stands } : {}),
    ...ownMarks(markdown, change, nowNodes, now, styles),
  }));
}
