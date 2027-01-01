/**
 * The marks of a compiled text by their kind and their place, so that a look for the marks at one
 * place reads those around it and not every mark of the text.
 */
import { ofKind } from './bound-marks.ts';
import type { Mark, MarkOf } from './bound-marks.ts';
import type { BoundText } from './bound-text.ts';

/** A place in a text, by character offset. */
interface Place {
  /** Where it starts. */
  start: number;
  /** Just past where it ends. */
  end: number;
}

/** The first index from 0 to `length` that `isPast` holds for, where it holds for each after it. */
export function firstPast(length: number, isPast: (at: number) => boolean): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isPast(middle)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/** A mark, with its place among the marks of its text. */
interface Placed<M extends Mark> {
  mark: M;
  at: number;
}

/** Marks in the order of their text's marks. */
const inOrder = <M extends Mark>(found: readonly Placed<M>[]): M[] =>
  found.toSorted((a, b) => a.at - b.at).map(({ mark }) => mark);

/** Some marks of a text, to find by their places. Each find gives them in the order of the text's marks. */
class MarksByPlace<M extends Mark> {
  /** The marks in the order that they start in. */
  readonly #byStart: Placed<M>[];
  /** The furthest end of the marks up to each of `#byStart`, itself too. */
  readonly #ends: number[] = [];

  constructor(marks: readonly M[]) {
    this.#byStart = marks
      .map((mark, at) => ({ mark, at }))
      .toSorted((a, b) => a.mark.start - b.mark.start);
    let furthest = 0;
    for (const { mark } of this.#byStart) {
      furthest = Math.max(furthest, mark.end);
      this.#ends.push(furthest);
    }
  }

  /**
   * The marks that hold part of a place, or that hold the place itself, their ends too, where the
   * place is empty.
   */
  touching({ start, end }: Place): M[] {
    const reach = start === end ? 1 : 0;
    const past = firstPast(
      this.#byStart.length,
      (at) => this.#byStart[at]!.mark.start >= end + reach,
    );
    const found: Placed<M>[] = [];
    for (let at = past - 1; at >= 0 && this.#ends[at]! + reach > start; at -= 1) {
      if (this.#byStart[at]!.mark.end + reach > start) {
        found.push(this.#byStart[at]!);
      }
    }
    return inOrder(found);
  }

  /** The marks that start at `start` or after it, and before `end`. */
  startingIn({ start, end }: Place): M[] {
    const from = firstPast(this.#byStart.length, (at) => this.#byStart[at]!.mark.start >= start);
    const found: Placed<M>[] = [];
    for (let at = from; at < this.#byStart.length && this.#byStart[at]!.mark.start < end; at += 1) {
      found.push(this.#byStart[at]!);
    }
    return inOrder(found);
  }
}

/** The marks of one text, by their kinds. */
class MarkIndex {
  readonly #text: string;
  readonly #marks: readonly Mark[];
  readonly #kinds = new Map<Mark['kind'], MarksByPlace<Mark>>();
  #all: MarksByPlace<Mark> | undefined;
  #titles: MarksByPlace<MarkOf<'heading'>> | undefined;
  #definitions: ReadonlyMap<string, MarkOf<'definition'>> | undefined;
  #notes: ReadonlyMap<string, MarkOf<'note'>> | undefined;
  #words: ReadonlyMap<string, MarkOf<'source'>[]> | undefined;

  constructor({ text, marks }: BoundText) {
    this.#text = text;
    this.#marks = marks;
  }

  /** The marks of every kind. */
  get all(): MarksByPlace<Mark> {
    this.#all ??= new MarksByPlace(this.#marks);
    return this.#all;
  }

  /** The marks of one kind. */
  of<K extends Mark['kind']>(kind: K): Pick<MarksByPlace<MarkOf<K>>, 'touching' | 'startingIn'> {
    const isOf = ofKind(kind);
    const marks = this.#kinds.get(kind) ?? new MarksByPlace<Mark>(this.#marks.filter(isOf));
    this.#kinds.set(kind, marks);
    return {
      touching: (place) => marks.touching(place).filter(isOf),
      startingIn: (place) => marks.startingIn(place).filter(isOf),
    };
  }

  /** The titles, of the marks of headings. */
  get titles(): MarksByPlace<MarkOf<'heading'>> {
    this.#titles ??= new MarksByPlace(
      this.#marks.filter(ofKind('heading')).filter(({ part }) => part === 'title'),
    );
    return this.#titles;
  }

  /** The first definition of each footnote, by the footnote's marker. */
  get definitions(): ReadonlyMap<string, MarkOf<'definition'>> {
    this.#definitions ??= new Map(
      this.#marks
        .filter(ofKind('definition'))
        .toReversed()
        .map((mark) => [mark.marker, mark]),
    );
    return this.#definitions;
  }

  /** The first marker of each footnote in the text, by what the marker says. */
  get notes(): ReadonlyMap<string, MarkOf<'note'>> {
    this.#notes ??= new Map(
      this.#marks
        .filter(ofKind('note'))
        .toReversed()
        .map((mark) => [this.#text.slice(mark.start, mark.end), mark]),
    );
    return this.#notes;
  }

  /** The paragraphs of each item's text that hold more than spaces, by the item. */
  get words(): ReadonlyMap<string, MarkOf<'source'>[]> {
    this.#words ??= Map.groupBy(
      this.#marks
        .filter(ofKind('source'))
        .filter(({ start, end }) => this.#text.slice(start, end).trim() !== ''),
      ({ item }) => item,
    );
    return this.#words;
  }
}

/** The index of each text that a caller holds. A text never changes, so neither does its index. */
const indexes = new WeakMap<BoundText, MarkIndex>();

/**
 * The marks of a text by their kinds and places.
 *
 * @param text - The text.
 * @returns Its index, which each call for the text shares.
 */
export function marksOf(text: BoundText): MarkIndex {
  const index = indexes.get(text) ?? new MarkIndex(text);
  indexes.set(text, index);
  return index;
}
