/**
 * How much of a section says which layouts fit it, and how far a section that a layout with no
 * opening could write reaches. A layout writes a few lines around the item's parts, which hold any
 * text. So the first lines of a section and its last ones fit the same layouts as the whole of it.
 */
import type { LayoutForm, LayoutPattern } from './classify-layouts.ts';
import { openlessFits } from './layout-fit.ts';
import type { OwnText, PlacesBack } from './places-back.ts';
import { startsOf } from './text-parts.ts';

/** How much of each end of a section the first look takes. Each look after it takes twice as much. */
const FIRST_LOOK = 256;

/** How many line breaks a text holds. */
const breaksOf = (text: string) => text.split('\n').length - 1;

/** The least that `take` gives, by its length, that is enough: all of it where nothing less is. */
function widened(
  length: number,
  take: (size: number) => string,
  isEnough: (text: string) => boolean,
): string {
  for (let size = FIRST_LOOK; size < length; size *= 2) {
    const text = take(size);
    if (isEnough(text)) {
      return text;
    }
  }
  return take(length);
}

/** A section's text without its middle, where that says nothing of the layouts that fit it. */
export interface ShortText {
  /** The text, which fits the same layouts as the whole section's, in the same ways. */
  text: string;
  /** Whether it is the whole section's text. */
  isWhole: boolean;
  /** The end of the section's text that it holds. */
  end: string;
}

/**
 * A section's text without its middle. The start holds more lines than any layout writes before the
 * item's parts. The end holds more than any writes after them, before the late suffixes and the line
 * breaks that end the section. So no layout's text can run across the gap, and what the gap held is
 * the item's own.
 *
 * @param own - The section's own text, run back.
 * @param patterns - Each section type's layout, as `layoutPatterns` gives them.
 * @returns The text, and the end of it.
 */
export function shortText(own: OwnText, patterns: readonly LayoutPattern[]): ShortText {
  const { length } = own;
  const start = widened(
    length,
    (size) => own.slice(0, size),
    (text) => patterns.every(({ lines }) => breaksOf(text) > lines),
  );
  const end = widened(
    length,
    (size) => own.slice(length - size, length),
    (text) =>
      patterns.every(
        ({ lines, ended }) => breaksOf(text.slice(0, ended.toEnd(text).first)) > lines,
      ),
  );
  const isWhole = start.length + end.length >= length;
  return { text: isWhole ? own.slice(0, length) : start + end, isWhole, end };
}

/** A place where a section can end, and how the text before it ends. */
interface SectionEnd {
  end: number;
  /** The forms with no opening that can end there. */
  closed: ReadonlySet<LayoutForm>;
  /** Where the whole text run back and the text to this end part. */
  parts: number;
  /** Where the late suffixes and the line breaks before it start, in the whole text run back. */
  run: number;
  /** Where those before a later end start: the earliest of them. */
  laterRun: number;
}

/** The ways with no opening that write the item's parts, and can write what is at the end of a text. */
const closingForms = ({ forms, ended }: LayoutPattern, text: string): LayoutForm[] =>
  forms.filter(
    ({ opening, after }) =>
      !opening && after && startsOf(after, text, ended.toEnd(text)).first !== undefined,
  );

/** What the text before a place where a section can end says of the sections that end there. */
function sectionEnd(
  own: OwnText,
  patterns: readonly LayoutPattern[],
  end: number,
): Omit<SectionEnd, 'laterRun'> {
  const short = shortText(own, patterns);
  const run = Math.min(...patterns.map(({ ended }) => ended.toEnd(short.end).first!));
  const at = own.length - short.end.length + run - own.headLength + own.from;
  return {
    end,
    closed: new Set(patterns.flatMap((pattern) => closingForms(pattern, short.end))),
    parts: own.to,
    run: Math.min(own.to, Math.max(own.from, at)),
  };
}

/** What the text before each place where a section can end says, in the order of the places. */
function sectionEnds(
  file: PlacesBack,
  { start, ends }: SectionPlaces,
  patterns: readonly LayoutPattern[],
): SectionEnd[] {
  const read: SectionEnd[] = [];
  let laterRun = Infinity;
  for (const end of ends.toReversed()) {
    const found = sectionEnd(file.own(start, end), patterns, end);
    read.push({ ...found, laterRun });
    laterRun = Math.min(laterRun, found.run);
  }
  return read.toReversed();
}

/** Whether a layout with no opening fits the section to an end, and whether its text is short. */
type Look = (end: number) => { fits: boolean; isWhole: boolean };

/**
 * The last of the ends that a form can write where a section from `at` fits. A long section that does
 * not fit has a start that the form does not write, and so has each other long one.
 */
function lastClosed(closed: readonly SectionEnd[], at: number, look: Look): number | undefined {
  for (let index = closed.length - 1; index >= 0 && closed[index]!.end > at; index -= 1) {
    const { end } = closed[index]!;
    const { fits, isWhole } = look(end);
    if (fits || !isWhole) {
      return fits ? end : undefined;
    }
  }
  return undefined;
}

/**
 * The last end where a section from `at` fits, of the short sections there. A section after the first
 * long one is short only where late suffixes run from before that one's end to its own.
 */
function lastShort(read: readonly SectionEnd[], at: number, look: Look): number | undefined {
  let last: number | undefined;
  for (let index = firstAfter(read, at); index < read.length; index += 1) {
    const { end, laterRun, parts } = read[index]!;
    const { fits, isWhole } = look(end);
    last = fits ? end : last;
    if (!isWhole && laterRun >= parts) {
      break;
    }
  }
  return last;
}

/** The places of the sections of a part of a file, in the file's own text. */
export interface SectionPlaces {
  /** Where the first one starts. */
  start: number;
  /** Each place where one can end, in order. */
  ends: readonly number[];
}

/**
 * The last place where a layout with no opening fits the section from a start, for each start. Such
 * a layout fits only a whole section, so the place says whether a section can start there.
 *
 * A form that writes the item's parts fits a long section where the texts at its two ends fit. So
 * the last end that the form can write says so for each long section from a start. The short
 * sections from a start are few, and each is tested whole.
 *
 * @param file - The file's own text, run back.
 * @param places - Where the sections start and end.
 * @param patterns - Each section type's layout, as `layoutPatterns` gives them.
 * @returns The last end where one fits from a start in the file's own text, or none.
 */
export function reachIn(
  file: PlacesBack,
  places: SectionPlaces,
  patterns: readonly LayoutPattern[],
): (at: number) => number | undefined {
  const forms = patterns.flatMap(({ forms: each }) => each.filter(({ opening }) => !opening));
  const read = sectionEnds(file, places, patterns);
  const closedBy = forms.map((form) => read.filter(({ closed }) => closed.has(form)));
  const lookFrom =
    (at: number): Look =>
    (end) => {
      const { text, isWhole } = shortText(file.own(at, end), patterns);
      return { fits: openlessFits(patterns, text), isWhole };
    };
  return (at) => {
    const look = lookFrom(at);
    const found = [
      ...closedBy.map((closed) => lastClosed(closed, at, look)),
      lastShort(read, at, look),
    ];
    return found.reduce((last, end) => (end === undefined || end < (last ?? 0) ? last : end));
  };
}

/** The index of the first end after `at`: the number of them where none is. */
function firstAfter(read: readonly SectionEnd[], at: number): number {
  let low = 0;
  let high = read.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    [low, high] = read[middle]!.end <= at ? [middle + 1, high] : [low, middle];
  }
  return low;
}
