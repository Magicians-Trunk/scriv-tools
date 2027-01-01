/**
 * The counts of the compiled words and characters, for `<$wc>`, `<$cc>` and their rounded forms, as
 * the format's Statistics pane chooses what they take in.
 */
import { z } from 'zod';
import { ofKind } from '../rtf/bound-marks.ts';
import type { Mark, Range } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { joinsUnseen, wordsIn } from './count-words.ts';
import { countedText, fieldCounts, holdsCaption } from './counted-text.ts';
import type { MatterKind } from './compile-contents.ts';
import type { Statistics } from './output-settings.ts';

/** The schema of what the word and character counts take in: the choices of the Statistics pane. */
export const countSettingsSchema = z.object({
  /** Exclude front matter: the counts leave out the front matter. */
  excludeFrontMatter: z.boolean(),
  /** Exclude back matter: the counts leave out the back matter. */
  excludeBackMatter: z.boolean(),
  /** Include all text: every word that a section compiles counts, its title too. */
  allText: z.boolean(),
  /** Only include, Main text: with Include all text off, the main text of each document counts. */
  mainText: z.boolean(),
  /** Only include, Notes: with Include all text off, the notes that a layout writes count. */
  notes: z.boolean(),
  /** Only include, Synopses: with Include all text off, the synopses that a layout writes count. */
  synopses: z.boolean(),
  /** Count footnotes: the text of the footnotes counts. */
  footnotes: z.boolean(),
  /** Count comments and annotations: the comments and annotations that the compile keeps count. */
  annotations: z.boolean(),
  /** Do not count spaces in character counts. */
  noSpaces: z.boolean(),
});

/** What the word and character counts take in. See `countSettingsSchema`. */
export type CountSettings = z.infer<typeof countSettingsSchema>;

/**
 * What the counts take in, from a format's Statistics settings, where a missing one is off.
 *
 * @param statistics - The settings, as the format's file holds them.
 * @returns The choices of the pane.
 */
export const countSettings = (statistics: Statistics): CountSettings => ({
  excludeFrontMatter: statistics.excludeFrontMatter,
  excludeBackMatter: statistics.excludeBackMatter,
  allText: statistics.countAllText === true,
  mainText: statistics.countMainText,
  notes: statistics.countNotes === true,
  synopses: statistics.countSynopses === true,
  footnotes: statistics.includeFootnotes === true,
  annotations: statistics.includeAnnotations === true,
  noSpaces: statistics.spacesExcludeWhitespace === true,
});

/** The counts of a compile, before `<$wc100>` and the like round them. */
export interface Counts {
  /** The words. */
  words: number;
  /** The characters, as a person reads them. */
  characters: number;
}

/** The counts that a compile finds, and whether a sample from Scrivener 3.5.2 settles each. */
export interface FoundCounts extends Counts {
  /** Whether a sample shows what each one takes in, for the text that it counted. */
  settled: Record<keyof Counts, boolean>;
}

/** The text of one section, and what the counts read of its item. */
export interface CountedText {
  text: BoundText;
  /** Which matter folder the item is in, if one. */
  matter?: MatterKind | undefined;
  /** The footnotes of its item, by their markers. */
  notes: ReadonlyMap<string, CountedNote>;
}

/** The text of a footnote. */
export interface CountedNote {
  text: BoundText;
  /** Whether it is a linked footnote. */
  linked: boolean;
}

/** The counts of a compile that counts nothing. */
export const NO_COUNTS: Counts = { words: 0, characters: 0 };

const SPACES = /^\s+$/;

/** A list line with a number, which no sample counts. */
const NUMBERED_LINE = /^\s*\d/;

/** The parts of a layout whose characters no sample counts beside a text, where all text counts. */
const LAYOUT_PARTS: ReadonlySet<Mark['kind']> = new Set(['heading', 'deferred', 'subtitle']);

/** Whether a section's part of a kind counts and no sample shows it. */
function isUnsettled({ text, notes }: CountedText, settings: CountSettings): boolean {
  const fields = text.marks.filter(ofKind('field')).filter((field) => fieldCounts(field, settings));
  const inFields = ({ start, end }: Range) =>
    fields.some((field) => field.start < end && start < field.end);
  const inText = settings.allText || settings.mainText;
  return text.marks.some((mark) => {
    const written = text.text.slice(mark.start, mark.end);
    if (mark.kind === 'note') {
      const isLinked = notes.get(written)?.linked === true;
      return inFields(mark) || (inText && settings.footnotes && isLinked);
    }
    if (mark.kind === 'list') {
      return inFields(mark) || (inText && NUMBERED_LINE.test(written));
    }
    return (
      (mark.kind === 'remark' || mark.kind === 'image' || mark.kind === 'cell') && inFields(mark)
    );
  });
}

/** Whether a mark is on something that counts beside a text, whose characters no sample counts. */
const isBesideText = (mark: Mark, settings: CountSettings): boolean =>
  mark.kind === 'include' ||
  (mark.kind === 'field' && mark.start < mark.end && fieldCounts(mark, settings)) ||
  (settings.allText && LAYOUT_PARTS.has(mark.kind));

/** The words that count of a section, with those of each footnote at its marker. */
function wordsOf({ text, notes }: CountedText, settings: CountSettings): string {
  const inText = settings.allText || settings.mainText;
  // Main text says nothing of a footnote, which has a choice of its own.
  const ofNotes = { ...settings, mainText: true };
  const noteText = (marker: string): string => {
    const note = settings.footnotes && inText ? notes.get(marker) : undefined;
    return note ? countedText(note.text, ofNotes).trim() : '';
  };
  return countedText(text, settings, noteText);
}

/** The counts of a text, with a line break as one character. */
function countsIn(text: string, language: string, noSpaces: boolean): Counts {
  const characters = new Intl.Segmenter(language, { granularity: 'grapheme' });
  let counted = 0;
  for (const { segment } of characters.segment(text)) {
    counted += noSpaces && SPACES.test(segment) ? 0 : 1;
  }
  return { words: wordsIn(text, language), characters: counted };
}

/**
 * The counts of a compile's words and characters. Scrivener 3.5.2 counts each section by itself, and
 * writes the placeholders of the counts as the text has them. With Include all text on, it counts the
 * sections of the compile group with every other placeholder filled in. With it off, it counts the
 * manuscript from its start to the end of the group, before it fills in any placeholder.
 *
 * @param sections - Each section that counts.
 * @param settings - What counts.
 * @param language - The language whose rules part the words of a script with no spaces.
 * @returns The counts, and whether a sample settles each.
 */
export function countsOf(
  sections: readonly CountedText[],
  settings: CountSettings,
  language: string,
): FoundCounts {
  const counted = sections.filter(
    ({ matter }) =>
      !(matter === 'front' && settings.excludeFrontMatter) &&
      !(matter === 'back' && settings.excludeBackMatter),
  );
  const counts = { ...NO_COUNTS };
  let joins = false;
  for (const section of counted) {
    const text = wordsOf(section, settings);
    joins ||= joinsUnseen(text);
    const own = countsIn(text, language, settings.noSpaces);
    counts.words += own.words;
    counts.characters += own.characters;
  }
  const isShown = !counted.some((section) => isUnsettled(section, settings));
  const inText = settings.allText || settings.mainText;
  // No sample shows what counts between two sections where all text does.
  const isTextAlone =
    !(settings.allText && counted.length > 1) &&
    counted.every(
      ({ text }) => !holdsCaption(text) && !text.marks.some((mark) => isBesideText(mark, settings)),
    );
  // The samples of notes or synopses alone hold one paragraph of each.
  const characters = isShown && !settings.noSpaces && (!inText || isTextAlone);
  return { ...counts, settled: { words: isShown && !joins, characters } };
}

/** The placeholder of a count: the words or the characters, and the number it rounds to. */
const COUNT = /^(wc|cc)([1-9]\d*)?$/;

/** A count as a placeholder writes it. */
export interface CountPlaceholder {
  /** What it counts. */
  counts: keyof Counts;
  /** The number that it rounds to, such as 100. 1 for a whole count. */
  nearest: number;
}

/** What a placeholder counts, or nothing for a name that is no count. */
export function countPlaceholder(name: string): CountPlaceholder | undefined {
  const [, kind, nearest = '1'] = COUNT.exec(name) ?? [];
  return kind === undefined
    ? undefined
    : { counts: kind === 'wc' ? 'words' : 'characters', nearest: Number(nearest) };
}

/**
 * A count as Scrivener 3.5.2 writes it, with its thousands apart: `4,422`.
 *
 * @param count - The count.
 * @param language - The language and region to write it in.
 */
export const writtenCount = (count: number, language: string): string =>
  new Intl.NumberFormat(language).format(count);

/**
 * A count, rounded to the nearest number that the placeholder gives. Scrivener 3.5.2 writes the count
 * as it is where that number is 0.
 */
export const roundedCount = (
  counts: Counts,
  { counts: which, nearest }: CountPlaceholder,
  language: string,
): string => writtenCount(Math.round(counts[which] / nearest) * nearest || counts[which], language);
