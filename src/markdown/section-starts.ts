/** The places of a compiled file where a section can start, and the part of the file that its sections are in. */
import type { RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { HARD_BREAK } from '../compile/section-layout.ts';
import { levelOf } from './layout-fit.ts';
import { showsText } from './layout-pieces.ts';
import { isInMarks } from './classify-steps.ts';
import type { Opening } from './classify-steps.ts';
import { PLACED_TITLE, TITLE } from './classify-layouts.ts';
import type { LayoutPattern } from './classify-layouts.ts';
import { FilledReader } from './filled-separators.ts';
import type { FilledSeparator } from './filled-separators.ts';
import { lineStartsOf } from './line-starts.ts';
import type { PlacesBack } from './places-back.ts';
import { shortText } from './section-bounds.ts';
import { partsAt } from './text-parts.ts';

/** A file's own text, and the same text run back, to find where sections start. */
export interface FileText extends PlacesBack {
  /** The file's own text. */
  text: string;
}

/** How to read one file: its Markdown, the format's separators, and the layouts. */
export interface SectionReading {
  /** The top-level blocks of the file's Markdown. */
  nodes: readonly RootContent[];
  /** The file's line, from 0, where that Markdown starts: the line after its front matter, or 0. */
  firstLine: number;
  /** Whether a block reads as one line: a heading whose line under it no layout or style wrote. */
  isOneLine: (node: RootContent) => boolean;
  /** The texts that the format writes between sections, as `separatorsBack` gives them. */
  separators: readonly string[];
  /** The separators that the compile fills in for the section after them. */
  filled: readonly FilledSeparator[];
  /** Each section type's layout, as `layoutPatterns` gives them. */
  patterns: readonly LayoutPattern[];
  /** The paragraph styles that run back, by their text. */
  openings: readonly Opening[];
}

/**
 * The lines of the file inside a code block, HTML or a heading with a line under it, after the block's
 * first line, counted from 0. The blocks' lines count from `firstLine`, the file's line where their
 * Markdown starts.
 */
function linesInside({ nodes, firstLine, isOneLine }: SectionReading): Set<number> {
  const inside = new Set<number>();
  for (const node of nodes) {
    const { type, position } = node;
    if (type !== 'code' && type !== 'html' && !isOneLine(node)) {
      continue;
    }
    for (let line = position!.start.line; line < position!.end.line; line += 1) {
      inside.add(firstLine + line);
    }
  }
  return inside;
}

/** A place where a section can start. */
export interface SectionStart {
  /** Where it starts in the file's own text. */
  at: number;
  /** The separator before it. */
  separator: string;
  /**
   * The levels that the layouts' openings there give, where one of them starts with a heading's
   * hashes, and none for any level where a layout with no opening can start there too. Otherwise
   * none, for any level.
   */
  levels: (number | undefined)[];
  /**
   * Whether the last of `levels`, none, comes from a layout with no opening. It holds only where
   * such a layout fits the section that starts there, which its end shows.
   */
  openless?: true;
  /**
   * Whether it falls inside a match that a row turned back, so that the match reads as text inside
   * the item before too.
   */
  ambiguous?: true;
  /** Whether the separator before it can be a line of the item before too. */
  isUnsure?: true;
  /** Where the opening of the section there ends its first empty lines, if it starts with any. */
  opensTo?: number;
}

/**
 * The layouts' openings that stand at a place in the text run back, each with the level its
 * hashes give and whether it starts with them. None where none stands.
 */
function openingsAt(patterns: readonly LayoutPattern[], back: string, at: number) {
  return patterns.flatMap(({ forms }) =>
    forms.flatMap(({ opening, headed = false }) => {
      if (opening === undefined) {
        return [];
      }
      const found = partsAt(opening, back, at, () => true);
      return found === undefined ? [] : [{ level: levelOf(found.places), headed }];
    }),
  );
}

/** Where the empty lines from a place in a text end. */
function blankEnd(text: string, at: number): number {
  let end = at;
  while (text[end] === '\n') {
    end += 1;
  }
  return end;
}

/**
 * What the layouts with an opening write before an item's text, where all of it stands at a place in
 * the file's own text: the title there, if one is written. Each is read to the end of a line, and then
 * to any place, since a title can run into the text.
 */
function headsAt(
  file: FileText,
  { at, end = file.text.length }: { at: number; end: number | undefined },
  patterns: readonly LayoutPattern[],
): { title: string | undefined }[] {
  const own = file.own(at, end);
  const text = own.slice(0, own.length);
  const endsLine = (place: number) =>
    place === text.length || text[place] === '\n' || text[place - 1] === '\n';
  const forms = patterns.flatMap((pattern) => pattern.forms.filter(({ opening }) => opening));
  return [endsLine, () => true].flatMap((canEnd) =>
    forms.flatMap(({ before }) => {
      const found = before(text, canEnd);
      const title = found && (found.places[TITLE] ?? found.places[PLACED_TITLE]);
      return found ? [{ title: title && text.slice(title.start, title.end) }] : [];
    }),
  );
}

/** The layouts' openings that stand at a place in the file's own text, run back from there on. */
const ownOpenings = (file: FileText, at: number, patterns: readonly LayoutPattern[]) =>
  openingsAt(patterns, shortText(file.own(at, file.text.length), patterns).text, 0);

/**
 * Whether a heading is a paragraph's in a style in bold or italics, whose marks stand around its
 * text: the line at a place in the text run back. A layout that marks its titles can write the same.
 */
function isStyledHeading(reading: SectionReading, back: string, at: number): boolean {
  if (reading.patterns.some(({ forms }) => forms.some(({ marksTitle }) => marksTitle))) {
    return false;
  }
  const end = back.indexOf('\n', at);
  const line = back.slice(at, end < 0 ? back.length : end);
  return reading.openings.some((opening) => isInMarks(line, opening));
}

/**
 * Each line after `from` where a section can start, with the separator before it. Where the line
 * falls inside a match that a row turned back, the openings stand in the text from there on, run
 * back as the next item's own text, and the start is ambiguous.
 */
function sectionStarts(file: FileText, from: number, reading: SectionReading): SectionStart[] {
  const starts = lineStartsOf(file.text);
  const inside = linesInside(reading);
  const openless = reading.patterns.some(({ forms }) =>
    forms.some(({ opening }) => opening === undefined),
  );
  const reader = new FilledReader(file.text, reading.filled);
  // A layout writes no more lines than these before the item's parts, and one more ends the last.
  const reach = Math.max(0, ...reading.patterns.map(({ lines }) => lines)) + 2;
  const found: SectionStart[] = [];
  for (let line = from + 1; line < starts.length; line += 1) {
    const at = starts[line]!;
    if (inside.has(line)) {
      continue;
    }
    const fixed = reading.separators.find((text) => file.text.endsWith(text, at));
    const heads = () => headsAt(file, { at, end: starts[line + reach] }, reading.patterns);
    const filled = reader.at(at, () => ({
      titles: heads().flatMap(({ title }) => (title ? [title] : [])),
      opens: openingsAt(reading.patterns, file.back, file.backOf(at)).length > 0,
    }));
    const separator = filled?.text ?? fixed;
    if (separator === undefined) {
      continue;
    }
    const split = file.splits(at) ? ownOpenings(file, at, reading.patterns) : [];
    const openings = [...openingsAt(reading.patterns, file.back, file.backOf(at)), ...split];
    const anyLine = showsText(separator);
    const headed = openings.some(({ headed: hashes }) => hashes);
    // A single return before a heading is an empty line, so after a line break stands no heading.
    if (headed && separator === HARD_BREAK) {
      continue;
    }
    if (headed && !anyLine && isStyledHeading(reading, file.back, file.backOf(at))) {
      continue;
    }
    if (anyLine || openings.length > 0) {
      const anyLevel = headed && anyLine && openless;
      const levels = headed
        ? [...openings.map(({ level }) => level), ...(anyLevel ? [undefined] : [])]
        : [undefined];
      const blank = file.text.startsWith('\n', at) ? blankEnd(file.text, at) : at;
      found.push({
        at,
        separator,
        levels,
        ...(anyLevel ? { openless: true } : {}),
        ...(split.length > 0 ? { ambiguous: true } : {}),
        ...(filled?.isUnsure ? { isUnsure: true } : {}),
        ...(blank > at && heads().length > 0 ? { opensTo: blank } : {}),
      });
    }
  }
  return withoutOverlaps(found);
}

/**
 * The starts without those that another one rules out. The empty lines that open a section are its
 * own, so none starts in them. A start inside the separator before the next one is no start: a page
 * break that pads the top of the page ends inside its padding too.
 */
function withoutOverlaps(found: readonly SectionStart[]): SectionStart[] {
  const kept: SectionStart[] = [];
  for (const start of found) {
    const last = kept.at(-1);
    if (last?.opensTo !== undefined && start.at <= last.opensTo) {
      continue;
    }
    if (last !== undefined && last.at > start.at - start.separator.length) {
      kept.pop();
    }
    kept.push(start);
  }
  return kept;
}

/** A part of a file that splits into sections. */
export interface SectionSpan extends BlockPlace {
  /** The places after its start where a section can start, in order. */
  starts: readonly SectionStart[];
}

/**
 * The part of a file that its sections are in, with each place where one can start. The file's front
 * matter is in the first section where a layout's opening stands at the top of the file. Otherwise it
 * is the file's own, and in no section. After it, the compile writes a separator, which takes in the
 * front matter's last line break, so the first section starts after that. The first section takes the
 * front matter in where no layout writes its title, and then no separator that shows text goes there.
 *
 * @param file - The file's own text, and the text run back.
 * @param reading - How to read the file.
 * @param isTitled - Whether a layout writes the title of the first section.
 */
export function sectionSpan(
  file: FileText,
  reading: SectionReading,
  isTitled: boolean,
): SectionSpan {
  const isOwn = reading.firstLine > 0 && openingsAt(reading.patterns, file.back, 0).length === 0;
  const firstLine = isOwn ? reading.firstLine : 0;
  const line = lineStartsOf(file.text)[firstLine]!;
  const separator =
    firstLine > 0
      ? reading.separators.find(
          (text) => file.text.startsWith(text, line - 1) && (isTitled || !showsText(text)),
        )
      : undefined;
  const from = separator === undefined ? line : line - 1 + separator.length;
  const starts = sectionStarts(file, firstLine, reading).filter(
    ({ at, separator: before }) => at > from && at - before.length >= from,
  );
  return { start: from, end: file.text.length, starts };
}
