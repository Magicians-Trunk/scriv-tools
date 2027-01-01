/**
 * The words that the project would lose, or hold twice, where some changes go in and others stay
 * out. A word counts only where it stands at no other place, since a word that does is still there.
 */
import type { Nodes } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { edited } from './text-steps-back.ts';
import { wordLists } from './word-merge.ts';

/** The words that a change takes out of its place, and those it puts there, in order. */
export interface WordsMoving {
  wentWords: readonly string[];
  cameWords: readonly string[];
}

/** The words of the compiled files, as they were and as they are, with those that came or went. */
export interface FileWords {
  was: readonly string[];
  now: readonly string[];
}

/** The words that two changes share, in lower case, by the change that goes in. */
export interface StrayWords {
  /** Those that it takes out, that a change that stays out puts in, and that stand nowhere else. */
  lost: ReadonlySet<string>;
  /** Those that it puts in, that a change that stays out takes out, and that came from there. */
  twice: ReadonlySet<string>;
}

const placeOf = ({ position }: Nodes): BlockPlace => ({
  start: position!.start.offset!,
  end: position!.end.offset!,
});

/** A place in a text that holds no word of a person. */
interface MarkPlace extends BlockPlace {
  /** Whether it is the end of a link, from its words on. If not, it is the label of a footnote. */
  isAddress: boolean;
}

/** The places in a node that hold no word of a person: a footnote's label and a link's address. */
function marksIn(node: Nodes): MarkPlace[] {
  const { start, end } = placeOf(node);
  if (node.type === 'footnoteReference' || node.type === 'definition') {
    return [{ start, end, isAddress: false }];
  }
  const inside = 'children' in node ? node.children.flatMap(marksIn) : [];
  const [first, last] =
    'children' in node ? [node.children.at(0), node.children.at(-1)] : [undefined, undefined];
  if (node.type === 'footnoteDefinition') {
    const label = { start, end: first === undefined ? end : placeOf(first).start };
    return [{ ...label, isAddress: false }, ...inside];
  }
  return node.type === 'link' && last !== undefined
    ? [...inside, { start: placeOf(last).end, end, isAddress: true }]
    : inside;
}

/** A text with what `put` gives in the place of each label of a footnote and each address of a link. */
export function withoutMarks(text: string, put: (place: MarkPlace) => string): string {
  const marks = markdownTree(text).children.flatMap(marksIn);
  return edited(
    text,
    marks.map((place) => ({ start: place.start, end: place.end, text: put(place) })),
  );
}

/** Spaces of the length of a place. */
const spaces = ({ start, end }: BlockPlace) => ' '.repeat(end - start);

/** The texts of an uncompile without their marks, each read once. */
export class PlainTexts {
  readonly #known = new Map<string, string>();

  /** A text of the same length, with spaces for the labels of its footnotes and its addresses. */
  of(text: string): string {
    const plain = this.#known.get(text) ?? withoutMarks(text, spaces);
    this.#known.set(text, plain);
    return plain;
  }

  /** The words of some whole texts, without their marks. */
  words(texts: Iterable<string>): string[] {
    return wordLists([...texts].map((text) => this.of(text))).flat();
  }
}

/** How often each word stands in some lists, in any letter case. */
function countOf(lists: readonly (readonly string[])[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of lists.flat().map((each) => each.toLowerCase())) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/** How often a word stands in some lists, as `countOf` counts it. */
const timesIn = (counts: ReadonlyMap<string, number>, word: string) => counts.get(word) ?? 0;

/** The words of `gone`, which some change of `other` has too, that `all` holds no more of. */
function strayOf(
  all: readonly string[],
  gone: readonly (readonly string[])[],
  back: readonly (readonly string[])[],
  other: readonly (readonly string[])[],
): Set<string> {
  const [held, left, put] = [countOf([all]), countOf(gone), countOf(back)];
  const shared = countOf(other);
  return new Set(
    [...left]
      .filter(([word]) => shared.has(word))
      .filter(([word, times]) => timesIn(held, word) - times + timesIn(put, word) <= 0)
      .map(([word]) => word),
  );
}

/**
 * The words that the project would lose, or hold twice.
 *
 * @param files - The words of the compiled files.
 * @param parts - The changes that go in.
 * @param out - The changes that stay out.
 */
export function strayWords(
  { was, now }: FileWords,
  parts: readonly WordsMoving[],
  out: readonly WordsMoving[],
): StrayWords {
  const went = parts.map(({ wentWords }) => wentWords);
  const came = parts.map(({ cameWords }) => cameWords);
  return {
    lost: strayOf(
      was,
      went,
      came,
      out.map(({ cameWords }) => cameWords),
    ),
    twice: strayOf(
      now,
      came,
      went,
      out.map(({ wentWords }) => wentWords),
    ),
  };
}
