/** How deep in a list a paragraph stands, where the Markdown of its item can't show it. */
import { writtenLevel } from '../document/list-items.ts';
import { plainText } from '../compare/text-compare.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { Project } from '../project/project.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { wordsOf } from './markdown-pieces.ts';
import type { TextBlock } from './markdown-tree.ts';
import { shapeOf } from './paragraph-blocks.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** The depth of a shape in a list. */
function depthOf(shape: BlockShape): number | undefined {
  if (shape.kind === 'list') {
    return shape.level;
  }
  return 'inList' in shape ? shape.inList : undefined;
}

/** The depth that Markdown shows of a shape with so many levels of a list above it. */
function shownDepth(shape: BlockShape, open: number): number | undefined {
  const depth = depthOf(shape);
  if (depth === undefined || depth <= open) {
    return depth;
  }
  return shape.kind === 'list' ? open : undefined;
}

/** The level that a compile writes a point in a style at, by the point's own. */
export type LevelWritten = (style: string | undefined, level: number) => number;

/** The levels that a compile writes the points of a project at, by how it writes lists. */
export const levelWritten =
  ({ styles }: Pick<Project, 'styles'>, markdown: MarkdownStyle): LevelWritten =>
  (style, level) =>
    writtenLevel(level, styles.find(({ name }) => name === style)?.lists, markdown);

/** A point of a compiled file whose level the file can't show. */
export interface UnknownLevel {
  /** The words of the point. */
  point: string;
  /** The level that it takes in the project, from 1. */
  level: number;
}

/** What a file shows of the levels of its points, where a compile wrote it. */
export interface FileLevels {
  /** The level that the compile writes each point at. */
  written: LevelWritten;
  /** Takes each point whose level the file can't show. */
  onUnknown: (unknown: UnknownLevel) => void;
}

/** What to say of a point whose level its file can't show. */
export const unknownLevelLine = (title: string, { point, level }: UnknownLevel): string =>
  `The file can't show the level of the point "${point}" in the item "${title}", since the compile writes inner points of its list with no indent. The point is at level ${level} now. Look at its level in the project.`;

/** A depth in a list that a paragraph of a kind has, and the one that its Markdown shows. */
interface HiddenDepth {
  kind: BlockShape['kind'];
  own: number;
  shown: number | undefined;
  /** Whether the compile writes the point with less of an indent than its level has. */
  isFlat: boolean;
}

/**
 * The depth of each paragraph that its Markdown can't show. Markdown puts an item under an item right
 * above it alone, so an inner item after other text reads as an outer one. A compile can write an inner
 * item at an outer level too, as `written` says.
 */
function hiddenDepths(
  before: readonly WrittenParagraph[],
  roles: StyleRoles,
  written: LevelWritten = (_, level) => level,
): Map<WrittenParagraph, HiddenDepth> {
  const hidden = new Map<WrittenParagraph, HiddenDepth>();
  let open = 0;
  for (const paragraph of before.filter(({ text }) => text.length > 0)) {
    const shape = shapeOf(paragraph, roles);
    const own = depthOf(shape);
    const inFile =
      shape.kind === 'list' ? { ...shape, level: written(paragraph.style, shape.level) } : shape;
    const shown = shownDepth(inFile, open);
    if (own !== undefined && own !== shown) {
      hidden.set(paragraph, { kind: shape.kind, own, shown, isFlat: depthOf(inFile) !== own });
    }
    open = (shown ?? 0) + Number(shape.kind === 'list');
  }
  return hidden;
}

/** The lists of some blocks, each as the places of its points and of the blocks that they hold. */
function listsIn(blocks: readonly TextBlock[]): number[][] {
  const lists: number[][] = [[]];
  for (const [at, { shape }] of blocks.entries()) {
    if (depthOf(shape) === undefined) {
      lists.push([]);
    } else {
      lists.at(-1)!.push(at);
    }
  }
  return lists;
}

/** The places of a list in runs, each of points that changed side by side. */
function changedRuns(list: readonly number[], isChanged: (at: number) => boolean): number[][] {
  const runs: number[][] = [[]];
  for (const at of list) {
    if (isChanged(at)) {
      runs.at(-1)!.push(at);
    } else {
      runs.push([]);
    }
  }
  return runs;
}

/**
 * Names each point whose level the file can't show. In a list where the compile writes an inner point
 * with no indent, those are a new point and each changed one beside it, as any of them can be the new
 * one. Where the file has an indent at one such inner point, they are the other ones too.
 */
function nameUnknown(
  blocks: readonly TextBlock[],
  was: (at: number) => WrittenParagraph | undefined,
  hidden: ReadonlyMap<WrittenParagraph, HiddenDepth>,
  onUnknown: FileLevels['onUnknown'],
): void {
  const isPoint = (at: number) => blocks[at]!.shape.kind === 'list';
  const levelAt = (at: number) => depthOf(blocks[at]!.shape)!;
  const flatAt = (at: number) => {
    const paragraph = was(at);
    const depth = paragraph && hidden.get(paragraph);
    return depth?.isFlat && isPoint(at) ? depth : undefined;
  };
  const isNew = (at: number) => was(at) === undefined;
  const isChanged = (at: number) => {
    const paragraph = was(at);
    return paragraph === undefined || plainText(paragraph.text) !== wordsOf(blocks[at]!);
  };
  const hasIndents = blocks.some((_, at) => {
    const flat = flatAt(at);
    return flat !== undefined && flat.shown !== levelAt(at);
  });
  for (const list of listsIn(blocks)) {
    const flat = new Set(list.filter((at) => flatAt(at)?.shown === levelAt(at)));
    const levels = new Set([...flat].map(levelAt));
    const unsure = new Set(
      changedRuns(list, isChanged)
        .filter((run) => run.some(isNew))
        .flat(),
    );
    for (const at of list) {
      const level = levelAt(at);
      if (isPoint(at) && levels.has(level) && (unsure.has(at) || (hasIndents && flat.has(at)))) {
        const own = flat.has(at) ? flatAt(at)!.own : level;
        onUnknown({ point: wordsOf(blocks[at]!), level: own + 1 });
      }
    }
  }
}

/**
 * The blocks of an item's Markdown, each as deep in a list as its paragraph where the Markdown can't show
 * that. `levels` says what a file shows, where the Markdown is one that a compile wrote.
 */
export function withHiddenDepths(
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  was: (at: number) => WrittenParagraph | undefined,
  roles: StyleRoles,
  levels?: FileLevels,
): TextBlock[] {
  const hidden = hiddenDepths(before, roles, levels?.written);
  if (levels !== undefined) {
    nameUnknown(blocks, was, hidden, levels.onUnknown);
  }
  return blocks.map((block, at) => {
    const paragraph = was(at);
    const depth = paragraph && hidden.get(paragraph);
    return depth !== undefined &&
      depth.kind === block.shape.kind &&
      depth.shown === depthOf(block.shape)
      ? { ...block, shape: withDepth(block.shape, depth.own) }
      : block;
  });
}

/** A shape at another depth in a list. */
function withDepth(shape: BlockShape, depth: number): BlockShape {
  const held = { inList: depth };
  return shape.kind === 'list' ? { ...shape, level: depth } : { ...shape, ...held };
}
