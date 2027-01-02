/**
 * The levels of the points of a list, where the compile writes an inner point with no indent. The file
 * then shows each point at an outer level, so the project says how deep a point is. It can say so only
 * where the place of the point in the file shows which point of the project it is.
 */
import { alignParagraphs } from '../compare/align.ts';
import { plainText } from '../compare/text-compare.ts';
import { writtenLevel } from '../document/list-items.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { Project } from '../project/project.ts';
import { wordsOf } from './markdown-pieces.ts';
import type { TextBlock } from './markdown-tree.ts';
import { shapeOf } from './paragraph-blocks.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** The level that a compile writes a point in a style at, by the point's own. */
export type LevelWritten = (style: string | undefined, level: number) => number;

/** The levels that a compile writes the points of a project at, by how it writes lists. */
export const levelWritten =
  ({ styles }: Pick<Project, 'styles'>, markdown: MarkdownStyle = {}): LevelWritten =>
  (style, level) =>
    writtenLevel(level, styles.find(({ name }) => name === style)?.lists, markdown);

/** A point of a compiled file whose level the file can't show. */
export interface UnknownLevel {
  /** The words of the point. */
  point: string;
  /** The level that it takes in the project, from 1. */
  level: number;
}

/** What to say of a point whose level its file can't show. */
export const unknownLevelLine = (title: string, { point, level }: UnknownLevel): string =>
  `The file can't show the level of the point "${point}" in the item "${title}", since the compile writes inner points of its list with no indent. The point is at level ${level} now. Look at its level in the project.`;

/** A point of a list: its level, and the one that a file shows. */
interface Point {
  level: number;
  shown: number;
  ordered: boolean;
}

/** A text of an item, with its point where it is one. */
interface ListText {
  words: string;
  point?: Point;
  /** Whether a list item holds it, so that the list goes on after it. */
  isHeld: boolean;
}

/** The level of a point, and whether the file and the project show that it is that one. */
interface PointLevel {
  level: number;
  isKnown: boolean;
}

/** Texts that changed side by side, by their places in the project and in the file. */
interface Changed {
  was: number[];
  now: number[];
}

/** A text of an item, by its words and its shape. */
const listText = (words: string, shape: BlockShape, shown?: number): ListText => ({
  words,
  ...(shape.kind === 'list' && {
    point: { level: shape.level, shown: shown ?? shape.level, ordered: shape.ordered },
  }),
  isHeld: 'inList' in shape && shape.inList !== undefined,
});

/** The texts of some paragraphs, with the level that the compile writes each point at. */
const paragraphTexts = (
  paragraphs: readonly WrittenParagraph[],
  roles: StyleRoles,
  written: LevelWritten,
): ListText[] =>
  paragraphs.flatMap((paragraph) => {
    const words = plainText(paragraph.text);
    const shape = shapeOf(paragraph, roles);
    const shown = shape.kind === 'list' ? written(paragraph.style, shape.level) : undefined;
    return words === '' && shape.kind !== 'list' ? [] : [listText(words, shape, shown)];
  });

/** What tells two texts apart: their words, and whether they are points. */
const keyOf = ({ words, point }: ListText): string => `${point ? '*' : ' '}${words}`;

/** The list that each text is in, by a number. None for a text in no list. */
function listsOf(texts: readonly ListText[]): (number | undefined)[] {
  let list = 0;
  return texts.map(({ words, point, isHeld }) => {
    if (point || isHeld) {
      return list;
    }
    list += words === '' ? 0 : 1;
    return undefined;
  });
}

/** Whether the compile writes a point at another level than its own. */
const isHidden = (point: Point | undefined): point is Point =>
  point !== undefined && point.level !== point.shown;

/** How the texts of a file stand for those of the project. */
class Levels {
  readonly #was: readonly ListText[];
  readonly #now: readonly ListText[];
  /** The text of the project that each text of the file is, with the same words or some of them. */
  readonly #mates = new Map<number, number>();
  /** The texts of the project whose words the file still has in their place. */
  readonly #staying = new Set<number>();
  /** The stretch that each text of the file which changed is in. */
  readonly #changed = new Map<number, Changed>();
  /** Whether the file has an indent at a point that the compile writes with none. */
  readonly #hasIndents: boolean;

  constructor(was: readonly ListText[], now: readonly ListText[]) {
    this.#was = was;
    this.#now = now;
    const [wasKeys, nowKeys] = [was.map(keyOf), now.map(keyOf)];
    const lines = alignParagraphs(
      was.map(({ words }) => words),
      now.map(({ words }) => words),
      { was: wasKeys, now: nowKeys },
    );
    let changed: Changed = { was: [], now: [] };
    for (const line of lines) {
      if (line.was !== undefined && line.now !== undefined) {
        this.#mates.set(line.now, line.was);
        if (wasKeys[line.was] === nowKeys[line.now]) {
          this.#staying.add(line.was);
          changed = { was: [], now: [] };
          continue;
        }
      }
      if (line.was !== undefined) {
        changed.was.push(line.was);
      }
      if (line.now !== undefined) {
        changed.now.push(line.now);
        this.#changed.set(line.now, changed);
      }
    }
    this.#hasIndents = [...this.#mates].some(([at, from]) => {
      const point = was[from]!.point;
      return this.#staying.has(from) && isHidden(point) && now[at]!.point!.shown !== point.shown;
    });
  }

  /** The level of each point of the file. None for any other text. */
  all(): (PointLevel | undefined)[] {
    const hidden = this.#hiddenBeside();
    return this.#now.map(({ point }, at) => {
      if (point === undefined) {
        return undefined;
      }
      const old = this.#placeOf(at);
      if (old === undefined) {
        return { level: point.shown, isKnown: !hidden[at]!.has(point.shown) };
      }
      if (!isHidden(old) || old.shown !== point.shown) {
        return { level: point.shown, isKnown: true };
      }
      // A point of the other kind of list leaves the style whose compile hides its level.
      return old.ordered === point.ordered
        ? { level: old.level, isKnown: !this.#hasIndents }
        : { level: point.shown, isKnown: false };
    });
  }

  /** The point of the project that the place and the words of a point of the file show it to be. */
  #placeOf(at: number): Point | undefined {
    const { words } = this.#now[at]!;
    const changed = this.#changed.get(at);
    const from = changed === undefined ? this.#mates.get(at) : this.#inStretch(at, changed);
    if (from === undefined || (changed !== undefined && this.#hasMoved(from, at))) {
      return undefined;
    }
    const old = this.#was[from]!.point;
    // The same words at another level, which went from their place, can be this point.
    const others = this.#was.filter(
      ({ point, words: own }, other) =>
        own === words &&
        point !== undefined &&
        point.level !== old?.level &&
        (changed === undefined || !this.#staying.has(other)),
    );
    const isOneOfMany =
      changed === undefined && this.#countIn(this.#was, words) === this.#countIn(this.#now, words);
    return others.length === 0 || isOneOfMany ? old : undefined;
  }

  /** Whether the words of a point of the project are at another changed place of the file than `at`. */
  #hasMoved(from: number, at: number): boolean {
    const key = keyOf(this.#was[from]!);
    return [...this.#changed.keys()].some((each) => each !== at && keyOf(this.#now[each]!) === key);
  }

  /** How many points have these words. */
  #countIn(texts: readonly ListText[], words: string): number {
    return texts.filter((each) => each.point !== undefined && each.words === words).length;
  }

  /**
   * The point of the project that a changed point stands for. It has the same place among as many points,
   * or it is one of points at one level, of which none came.
   */
  #inStretch(at: number, { was, now }: Changed): number | undefined {
    const old = was.filter((each) => this.#was[each]!.point !== undefined);
    const points = now.filter((each) => this.#now[each]!.point !== undefined);
    const isInPlace =
      old.length === points.length &&
      points.every((each, nth) => (this.#mates.get(each) ?? old[nth]) === old[nth]);
    if (isInPlace) {
      return old[points.indexOf(at)];
    }
    const levels = new Set(old.map((each) => this.#was[each]!.point!.level));
    return old.length >= points.length && levels.size === 1 ? old[0] : undefined;
  }

  /** The levels at which the lists that each text of the file comes from hide a point. */
  #hiddenBeside(): Set<number>[] {
    const wasLists = listsOf(this.#was);
    const nowLists = listsOf(this.#now);
    const from = new Map<number | undefined, Set<number | undefined>>();
    for (const [at, list] of nowLists.entries()) {
      const mate = this.#mates.get(at);
      const olds = [...(mate === undefined ? [] : [mate]), ...(this.#changed.get(at)?.was ?? [])];
      const lists = from.get(list) ?? new Set();
      from.set(list, lists);
      olds.forEach((old) => lists.add(wasLists[old]));
    }
    return nowLists.map(
      (list) =>
        new Set(
          this.#was.flatMap(({ point }, old) =>
            isHidden(point) && from.get(list)!.has(wasLists[old]) ? [point.shown] : [],
          ),
        ),
    );
  }
}

/** What a file shows of the levels of its points, where a compile wrote it. */
export interface FileLevels {
  /** The level that the compile writes each point at. */
  written: LevelWritten;
  /** Takes each point whose level the file can't show. */
  onUnknown?: (unknown: UnknownLevel) => void;
}

/** The blocks of a compiled file, each point at its level in the project where its place shows that. */
export function withHiddenLevels(
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  roles: StyleRoles,
  { written, onUnknown }: FileLevels,
): TextBlock[] {
  const levels = new Levels(
    paragraphTexts(before, roles, written),
    blocks.map((block) => listText(wordsOf(block), block.shape)),
  ).all();
  return blocks.map((block, at) => {
    const found = levels[at];
    if (found === undefined || block.shape.kind !== 'list') {
      return block;
    }
    if (!found.isKnown) {
      onUnknown?.({ point: wordsOf(block), level: found.level + 1 });
    }
    return { ...block, shape: { ...block.shape, level: found.level } };
  });
}

/**
 * The points of an item whose level no file shows, once an edit of its compiled file came in.
 *
 * @param before - The item's paragraphs before the edit.
 * @param after - Its paragraphs with the edit.
 */
export function unknownLevels(
  before: readonly WrittenParagraph[],
  after: readonly WrittenParagraph[],
  roles: StyleRoles,
  written: LevelWritten,
): UnknownLevel[] {
  const now = paragraphTexts(after, roles, written);
  const levels = new Levels(paragraphTexts(before, roles, written), now).all();
  return now.flatMap(({ words, point }, at) => {
    const found = levels[at];
    return point === undefined || (found!.isKnown && found!.level === point.level)
      ? []
      : [{ point: words, level: point.level + 1 }];
  });
}
