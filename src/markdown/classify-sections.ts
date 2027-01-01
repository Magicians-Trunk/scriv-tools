/**
 * The sections of one compiled file, by the compile's own separators, layouts and levels. The
 * compile joins the items that share a file with the separators, so a section can start after a
 * separator. After a separator that writes text, such as a page break or a custom one, any line can
 * start one. After a separator of line breaks, only a line where a layout's opening stands can, up
 * to the layout's first mark. A line inside a code block or HTML starts none, since the compile
 * writes an item's code there. A section starts at such a place where the compile could have
 * started one: the section before it fits a layout, and a heading there is at most one level
 * deeper than that section's.
 *
 * The compile writes the separators after the text steps run, so they stand in the file's own
 * text. The layouts' openings go through the text steps, so they stand in the file's text run back.
 * The rows run on each item before the separators go in, so no match of the compile's crosses one.
 * The text runs back whole, though, and a match there can take in a separator. A line inside such
 * a match also reads as the start of the next item's own text.
 *
 * Where the text across a start also fits one section, the compile writes the same text both
 * ways: what starts the section can be text inside the item before. That place is lossy, and the
 * section says so.
 */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import {
  isLayoutAlone,
  isSuffixAlone,
  layoutFit,
  openlessFits,
  writesExactly,
} from './layout-fit.ts';
import type { LayoutPattern } from './classify-layouts.ts';
import type { LayoutFit } from './layout-fit.ts';
import type { UnsureCause } from './unsure-places.ts';
import { reachIn, shortText } from './section-bounds.ts';
import type { FileText, SectionReading, SectionSpan, SectionStart } from './section-starts.ts';

/** One section of a file: its place, and the section types whose layouts it fits. */
export interface FittedSection {
  /** Its place in the file, without the separator after it. */
  place: BlockPlace;
  /** The section types whose layouts it fits. */
  fit: LayoutFit;
  /** Why its start could be text inside the section before, which compiles the same, if it could. */
  unsure?: Exclude<UnsureCause, 'list'>;
  /** The section before with this one as its text, where a layout fits that too. */
  across?: Omit<FittedSection, 'unsure' | 'across'>;
}

/** Whether a heading of a level can follow a section of a level. None is any level. */
const follows = (level: number | undefined, before: number | undefined) =>
  level === undefined || before === undefined || level <= before + 1;

/**
 * Whether the compile could have started a section of one of these levels after a section that
 * gives each of `before`: in every reading of the two, in some of them, which is lossy, or in none.
 */
function levelsFollow(
  levels: readonly (number | undefined)[],
  before: readonly (number | undefined)[],
): 'every' | 'some' | 'none' {
  const readings = levels.flatMap((level) => before.map((each) => follows(level, each)));
  if (readings.every(Boolean)) {
    return 'every';
  }
  return readings.some(Boolean) ? 'some' : 'none';
}

/** A start that a layout with no opening let follow, with what to go back to without it. */
interface Pending {
  /** The start. */
  start: SectionStart;
  /** The levels of the section before it. */
  before: LayoutFit['levels'];
  /** Where the section before it starts. */
  from: number;
  /** Why the section before it was lossy, if it was. */
  lossy: FittedSection['unsure'];
  /** The last place where its section could end that a layout with no opening fits. None for none. */
  reach?: number;
}

/**
 * The sections of one part of a compiled file. A section starts at each place where the compile could have
 * started one, and runs to the next. The text steps run back over each section's text before it
 * fits the layouts. Where only some readings of the section before and of the start let a heading
 * of this level follow, or the start falls inside a match that a row turned back, the start is
 * ambiguous. A start that a layout with no opening lets follow stands only where such a layout fits
 * the section from there to a place where it could end.
 *
 * @param file - The file's own text, and the text run back.
 * @param reading - The file's Markdown, the format's separators, the layouts, and the text steps.
 * @param span - The part, as `sectionSpan` gives the whole of a file.
 * @returns Each section, in the file's order, with at least one for each part.
 */
export function fileSections(
  file: FileText,
  reading: SectionReading,
  span: SectionSpan,
): FittedSection[] {
  const textIn = ({ start, end }: BlockPlace) =>
    shortText(file.own(start, end), reading.patterns).text;
  const fitIn = (place: BlockPlace) => layoutFit(reading.patterns, textIn(place));
  const sections: FittedSection[] = [];
  const { starts } = span;
  let from = span.start;
  let lossy: FittedSection['unsure'];
  // The last start where a layout with no opening gave any level, with what came before it.
  let pending: Pending | undefined;
  const flagged = (section: FittedSection): FittedSection =>
    lossy ? { ...section, unsure: lossy } : section;
  // Each place where a section can end: before each start's separator, and at the end of the part.
  const ends = [...starts.map(({ at, separator }) => at - separator.length), span.end];
  // Every start without an opening asks it, and no other does.
  const reachOf = starts.some(({ openless }) => openless)
    ? reachIn(file, { start: span.start, ends }, reading.patterns)
    : undefined;
  // Reads the pending start again, now that its section could end at `end`. It stood only by a
  // layout with no opening. Where such a layout fits the section to `end`, or the openings' own
  // levels let it follow, it stays: those levels read as the levels with none did, since any level
  // adds only readings that follow. Where such a layout fits the section only to a later place, the
  // item's own text holds a line that reads as a start, and the section passes over it. Where none
  // fits, the start is taken back.
  const readAgain = (open: Pending, end: number): 'stays' | 'passes' | 'taken' => {
    const { start, reach = -1 } = open;
    const fits = () =>
      end === reach ||
      (end < reach && openlessFits(reading.patterns, textIn({ start: start.at, end })));
    if (levelsFollow(start.levels.slice(0, -1), open.before) !== 'none' || fits()) {
      return 'stays';
    }
    return reach > end ? 'passes' : 'taken';
  };
  // Takes the pending start back, to read the section from the one before it.
  const takeBack = (open: Pending) => {
    pending = undefined;
    sections.pop();
    ({ from, lossy } = open);
  };
  const consider = (start: SectionStart): void => {
    const place = { start: from, end: start.at - start.separator.length };
    const read = pending && readAgain(pending, place.end);
    if (read === 'passes') {
      return;
    }
    const fit = fitIn(place);
    const follow = levelsFollow(start.levels, fit.levels);
    if (fit.sectionTypes.length === 0 || follow === 'none') {
      return;
    }
    if (read === 'taken') {
      takeBack(pending!);
      consider(start);
      return;
    }
    pending = undefined;
    if (start.openless) {
      const reach = reachOf!(start.at);
      pending = {
        start,
        before: fit.levels,
        from,
        lossy,
        ...(reach === undefined ? {} : { reach }),
      };
    }
    sections.push(flagged({ place, fit }));
    from = start.at;
    const unlevelled = follow === 'some' ? 'start' : undefined;
    const unsure = start.isUnsure ? 'separator' : unlevelled;
    lossy = start.ambiguous ? 'replacement' : unsure;
  };
  for (const start of starts) {
    consider(start);
  }
  if (pending !== undefined && readAgain(pending, span.end) === 'taken') {
    takeBack(pending);
  }
  const last = { start: from, end: span.end };
  sections.push(flagged({ place: last, fit: fitIn(last) }));
  return readAcross(sections, fitIn, reading.patterns, textIn);
}

/**
 * Whether a section is an item's own text that is like its layout's: the layout's text alone, but not
 * as the compile writes it for an item, where the text across it and the section before is.
 */
function isStrayLayout(
  patterns: readonly LayoutPattern[],
  textIn: (place: BlockPlace) => string,
  { section, across }: { section: BlockPlace; across: BlockPlace },
): boolean {
  const alone = textIn(section);
  return (
    isLayoutAlone(patterns, alone) &&
    (isSuffixAlone(patterns, alone) || !writesExactly(patterns, alone)) &&
    writesExactly(patterns, textIn(across))
  );
}

/**
 * The sections, each read across its start with the section before. Where a section fits no layout
 * and the text across both fits one, no section starts there, since the compile writes no section
 * that no layout fits. Where each fits and the text across both fits too, the compile writes the
 * same text both ways, so the start is ambiguous. But where the section holds no text of an item, and
 * only the text across both is what the compile writes to the character, the item before holds text
 * that is like the layout's, and no section starts there.
 */
function readAcross(
  sections: readonly FittedSection[],
  fitIn: (place: BlockPlace) => LayoutFit,
  patterns: readonly LayoutPattern[],
  textIn: (place: BlockPlace) => string,
): FittedSection[] {
  const read: FittedSection[] = [];
  for (const section of sections) {
    const before = read.at(-1);
    const place = before && { start: before.place.start, end: section.place.end };
    const across = place && fitIn(place);
    if (!across || across.sectionTypes.length === 0) {
      read.push(section);
    } else if (
      section.fit.sectionTypes.length === 0 ||
      isStrayLayout(patterns, textIn, { section: section.place, across: place })
    ) {
      read[read.length - 1] = { ...before, place, fit: across };
    } else {
      const cause =
        section.unsure ?? (isLayoutAlone(patterns, textIn(section.place)) ? 'layout' : 'start');
      read.push({ ...section, unsure: cause, across: { place, fit: across } });
    }
  }
  return read;
}
