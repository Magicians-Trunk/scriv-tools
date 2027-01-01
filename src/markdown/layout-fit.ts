/** How a section of compiled Markdown fits the layouts, and the parts that a layout writes in it. */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { PLACED_TITLE, TITLE } from './classify-layouts.ts';
import type { LayoutForm, LayoutPattern } from './classify-layouts.ts';
import { HASHES, LABEL_NUMBER, LABEL_START, showsText } from './layout-pieces.ts';
import { lineBreaksEnd, partsAt, startsOf, stepsOf, withBreaksBefore } from './text-parts.ts';
import type { NamedPlaces, PartPlace, Places, Steps, TextPart } from './text-parts.ts';

/** The section types whose layouts a section fits, and the layout of each. */
export interface LayoutFit {
  /** The IDs of the section types, in the project's order. */
  sectionTypes: string[];
  /** The layout of each section type, by the section type's ID. None for one with no layout. */
  layouts: Map<string, string | undefined>;
  /**
   * The level that each way of writing the section that fits gives: the number of its title's
   * hashes where the layout takes them from the level, or none for any level. More than one where
   * the section fits ways that give different levels, which is lossy.
   */
  levels: (number | undefined)[];
}

/** Where a layout's own parts stand in a section, and the item's parts where it writes them. */
interface FormPlaces {
  places: NamedPlaces;
  parts?: PartPlace;
}

/**
 * Where one way of a layout writes a section that ends at one of some places. The item's parts are as
 * short as they can be.
 *
 * @param least - The fewest characters that the item's parts hold.
 */
function placesIn(
  { before, after }: LayoutForm,
  section: string,
  ends: Places,
  least = 0,
): FormPlaces | undefined {
  if (after === undefined) {
    const found = before(section, ends.has);
    return found && { places: found.places };
  }
  const starts = startsOf(after, section, ends);
  const { last = -1 } = starts;
  const found = before(section, (at) => at + least <= last);
  if (found === undefined) {
    return undefined;
  }
  const end = starts.from(found.end + least)!;
  const { places } = partsAt(after, section, end, ends.has)!;
  return { places: { ...found.places, ...places }, parts: { start: found.end, end } };
}

/** Whether one way of a layout writes a section, whatever the item's title and text. */
const isWrittenBy = (form: LayoutForm, { ended }: LayoutPattern, section: string) =>
  placesIn(form, section, ended.toEnd(section)) !== undefined;

/**
 * The level that each way of a section type's layout that fits a section gives, whatever its
 * marks: the number of the title's hashes, or none for any level. None where no way fits.
 */
function levelsOf({ forms, ended }: LayoutPattern, section: string): (number | undefined)[] {
  return forms.flatMap((form) => {
    const found = placesIn(form, section, ended.toEnd(section));
    return found === undefined ? [] : [levelOf(found.places)];
  });
}

/** The number of the title's hashes, where the layout takes them from the item's level. */
export const levelOf = ({ [HASHES]: hashes }: NamedPlaces) => hashes && hashes.end - hashes.start;

/**
 * The section types whose layouts a section fits, whatever the marks of each.
 *
 * @param patterns - Each section type's layout, as `layoutPatterns` gives them.
 * @param section - The section's compiled text, run back.
 * @returns Each section type that fits, the layout of each, and the level of each way that fits.
 *   None fit when each layout leaves a mark that the section lacks.
 */
export function layoutFit(patterns: readonly LayoutPattern[], section: string): LayoutFit {
  const fits = patterns.flatMap((pattern) => {
    const levels = levelsOf(pattern, section);
    return levels.length === 0 ? [] : [{ pattern, levels }];
  });
  return {
    sectionTypes: fits.map(({ pattern }) => pattern.sectionType),
    layouts: new Map(fits.map(({ pattern }) => [pattern.sectionType, pattern.layout])),
    levels: [...new Set(fits.flatMap(({ levels }) => levels))],
  };
}

/** Whether a layout with no opening fits a section's text, run back. */
export const openlessFits = (patterns: readonly LayoutPattern[], section: string): boolean =>
  patterns.some((pattern) =>
    pattern.forms.some((form) => !form.opening && isWrittenBy(form, pattern, section)),
  );

/** Whether a layout writes a section to the character, whatever the item's title and text. */
export const writesExactly = (patterns: readonly LayoutPattern[], section: string): boolean =>
  patterns.some(({ forms, ended }) =>
    forms.some((form) => placesIn(form, section, ended.toLast(section), 1) !== undefined),
  );

/** Whether a section can be a layout's own text alone, with nothing of an item. */
export const isLayoutAlone = (patterns: readonly LayoutPattern[], section: string): boolean =>
  patterns.some((pattern) =>
    pattern.forms.some((form) => form.bare && isWrittenBy(form, pattern, section)),
  );

/**
 * Whether a section holds suffixes that wait for subdocuments alone. The compile separates no section
 * that writes nothing, so it starts none there.
 */
export const isSuffixAlone = (patterns: readonly LayoutPattern[], section: string): boolean =>
  showsText(section) &&
  patterns.some((pattern) =>
    pattern.forms.some((form) => form.isEmpty && isWrittenBy(form, pattern, section)),
  );

/** What a layout writes around an item's own text in a section, and the item's title and level. */
export interface LayoutParts {
  /**
   * The title, as the layout writes it, and `''` where it writes none for this item. None where the
   * layout writes no titles.
   */
  title?: string;
  /** Where the title stands in the section's text run back, where the layout writes one. */
  titlePlace?: BlockPlace;
  /** The number of the title's hashes, where the layout takes them from the item's level. */
  level?: number;
  /** The label of its heading, where only a document link gives it one. */
  label?: string;
  /** The section's text run back, before the item's own text. */
  before: string;
  /** The section's text run back, after the item's own text. */
  after: string;
}

/** Each place where these suffixes stand from there to the end of a section, each once and in order. */
const suffixesBefore = (suffixes: readonly Steps[], section: string): Places =>
  suffixes.reduceRight(
    (ends, suffix) => withBreaksBefore(section, startsOf(suffix, section, ends)),
    lineBreaksEnd(section),
  );

/** The first of a layout's ways that writes a section, with as many of the suffixes as it holds. */
function foundIn(
  { forms, ended }: LayoutPattern,
  section: string,
  suffixes: readonly (readonly TextPart[])[] | undefined,
): FormPlaces | undefined {
  const steps = suffixes?.map(stepsOf) ?? [];
  const counts = suffixes === undefined ? [] : [...steps.keys(), steps.length].toReversed();
  const endings = [
    ...counts.map((count) => () => suffixesBefore(steps.slice(0, count), section)),
    () => ended.toEnd(section),
  ];
  for (const ending of endings) {
    const ends = ending();
    for (const form of forms) {
      const found = placesIn(form, section, ends);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

/**
 * The parts of a section as the first way of a section type's layout that fits it writes them.
 *
 * @param pattern - The section type's layout, as `layoutPatterns` gives it.
 * @param section - The section's compiled text, run back.
 * @param suffixes - The suffixes that the compile writes after the section's own text, as `late` gives
 *   them, the innermost first. With them, only the layouts' own text goes, and an item's text that is
 *   like it stays. None where they are not known.
 * @returns The title, the level, and the layout's text before and after the item's own text. None
 *   where no way of the layout fits. Where the way that fits writes no parts, all of the section
 *   is the layout's.
 */
export function layoutParts(
  pattern: LayoutPattern,
  section: string,
  suffixes?: readonly (readonly TextPart[])[],
): LayoutParts | undefined {
  const found = foundIn(pattern, section, suffixes);
  if (found === undefined) {
    return undefined;
  }
  const { places, parts } = found;
  const { [LABEL_NUMBER]: label } = places;
  const level = levelOf(places);
  // A title line gives the title, or else the first `<$title>` placeholder.
  const placed = places[TITLE] ?? places[PLACED_TITLE];
  // A layout that writes titles writes none for an item that has none.
  const titled = pattern.forms.some((form) => form.titled);
  return {
    ...(titled ? { title: placed ? section.slice(placed.start, placed.end) : '' } : {}),
    ...(placed ? { titlePlace: placed } : {}),
    ...(level === undefined ? {} : { level }),
    ...(label ? { label: `${LABEL_START}${section.slice(label.start, label.end)}` } : {}),
    before: section.slice(0, parts?.start),
    after: parts ? section.slice(parts.end) : '',
  };
}
