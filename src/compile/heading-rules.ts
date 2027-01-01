/**
 * How the uncompile decides what the compile loses of a new heading: the case of its title, where a
 * layout writes titles in capitals or small letters, and its place in the binder, where the compile
 * writes the same heading from more than one. A setting of the Source step decides, or the person.
 */
import { z } from 'zod';
import type { SourceSettings } from '../steps/source-settings.ts';
import type { DocumentPlace } from './document-places.ts';

/** The cases that a new title can take. */
export type TitleCaseRules = {
  /** The title stays as the heading has it. */
  'as-written': 'as-written';
  /** Each word starts with a capital letter, and the rest of it is in small letters. */
  'title-case': 'title-case';
  /** The title starts with a capital letter, and the rest of it is in small letters. */
  'sentence-case': 'sentence-case';
};

/**
 * The case that a new title takes: as the file has it, with a capital on each word, or with a
 * capital on its first letter alone.
 */
export const titleCaseRuleSchema: z.ZodEnum<TitleCaseRules> = z.enum([
  'as-written',
  'title-case',
  'sentence-case',
]);

/** The case that a new title takes. */
export type TitleCaseRule = z.infer<typeof titleCaseRuleSchema>;

/** The places that a new heading can take, from the item that it follows. */
export type HeadingPlaceRules = {
  /** In the item that it follows. */
  inside: 'inside';
  /** After that item, in the same parent. */
  beside: 'beside';
  /** After the outermost item above the heading that it can follow. */
  top: 'top';
};

/**
 * The place that a new heading takes: in the item that it follows, after that item in the same
 * parent, or after the outermost item above the heading that it can follow.
 */
export const headingPlaceRuleSchema: z.ZodEnum<HeadingPlaceRules> = z.enum([
  'inside',
  'beside',
  'top',
]);

/** The place that a new heading takes. */
type HeadingPlaceRule = z.infer<typeof headingPlaceRuleSchema>;

/** Which new heading of the files it is. */
export interface HeadingKey {
  /** The file's path now. */
  file: string;
  /** The heading's Markdown. */
  heading: string;
  /** How many headings with the same Markdown come before it in the file. */
  nth: number;
}

/** What names the new document of a heading, before it has a binder ID. */
export const documentName = ({ heading, nth }: Omit<HeadingKey, 'file'>) => `${heading} ${nth}`;

/** Two places that can't go together: one of this heading, and one of a heading before it. */
export interface RuledOut {
  /** The heading before it. */
  heading: Omit<HeadingKey, 'file'>;
  /** The place of that heading that this place can't go with. */
  place: Pick<PlaceChoice, 'into' | 'place' | 'title'>;
}

/** A place that a new heading can take. */
export interface PlaceChoice {
  /**
   * The binder ID of the item that holds the new document there, or the name of the new document
   * that does, as `documentName` gives it. It names the place, whatever places the others take.
   */
  into: string;
  /** 0 in the item that the heading follows, 1 after that item, 2 after its parent, and so on. */
  level: number;
  /** Where the new document goes in the binder, for an edit that puts it there. */
  place: DocumentPlace;
  /** The title of the item that the place is in or after. */
  title: string;
  /** The items that must first move into the new document. The place can't be taken before that. */
  moves: string[];
  /** The places of the unsure headings before it that this one can't go with, where there are any. */
  ruledOut?: RuledOut[];
}

/** A title that a new heading can stand for. */
export interface TitleChoice {
  /** The case that gives the title. */
  titleCase: TitleCaseRule;
  /** The title in that case, as the binder would show it. */
  title: string;
}

/** The places that a new heading can take. */
export interface PlacesChoice {
  /** The binder ID of the item that the heading follows. */
  follows: string;
  /** Each place that the heading can take. */
  places: PlaceChoice[];
}

/** What the compile loses of a new heading: its place, or the case of its title. */
export type HeadingChoice =
  | PlacesChoice
  | {
      /** Each title that the heading can stand for. */
      titles: TitleChoice[];
    };

/** A new heading whose place, or the case of whose title, can't be told. */
export type UnsureHeading = HeadingKey & {
  /** The binder ID of the item whose text it came in or after, at the last commit. */
  in: string;
  /** The file's text under it, up to the next heading. */
  under: string;
} & HeadingChoice;

/** What the person says of a new heading. */
export interface HeadingAnswer extends HeadingKey {
  /** What holds the new document at the place that it takes, as `PlaceChoice` gives it. */
  into?: string;
  /** The case that its title takes. */
  titleCase?: TitleCaseRule;
}

/** The headings of one file, for what decides each new one. */
export interface FileHeadings {
  /** The file's path now. */
  file: string;
  /** What the person says of the new headings of the files. */
  answers: readonly HeadingAnswer[];
  /**
   * Where a trial of one heading's place puts each other heading that waits: in this item, or in the
   * first that it can go in. None outside a trial, where such a heading waits.
   */
  trial?: string | undefined;
}

/** What decides a new heading: the answer of the person first, then the Source step's settings. */
export interface HeadingRules {
  into?: string | undefined;
  titleCase?: TitleCaseRule | undefined;
  place?: HeadingPlaceRule | undefined;
  /** Where a trial puts it, as `FileHeadings` gives it. */
  trial?: string | undefined;
}

/** Whether two keys name the same heading. */
const sameHeading = (a: HeadingKey, b: HeadingKey) =>
  a.file === b.file && a.heading === b.heading && a.nth === b.nth;

/** What decides the heading of a key: what the answers say of it, and the settings for the rest. */
export function headingRules(
  key: HeadingKey,
  { answers, trial }: Pick<FileHeadings, 'answers' | 'trial'>,
  source: SourceSettings | undefined,
): HeadingRules {
  const own = answers.filter((answer) => sameHeading(answer, key));
  return {
    into: own.find(({ into }) => into !== undefined)?.into,
    titleCase:
      own.find(({ titleCase }) => titleCase !== undefined)?.titleCase ??
      source?.newTitleCase ??
      (trial === undefined ? undefined : 'as-written'),
    place: source?.newHeadingPlace,
    trial,
  };
}

/** A word of a title, from its first letter or number, with the apostrophes in it. */
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’]*/gu;

/** A word with a capital first letter, and the rest in small letters. */
function capitalized(word: string): string {
  const [first] = word;
  return first!.toUpperCase() + word.slice(first!.length).toLowerCase();
}

/** The first letter of a title, where it starts a word, as in `3 ways` and not in `2nd steps`. */
const FIRST_LETTER = /(?<=^\P{L}*)(?<!\p{N}[\p{M}'’]*)\p{L}/u;

/** What each rule makes of a title. */
const CASED: Record<TitleCaseRule, (title: string) => string> = {
  'as-written': (title) => title,
  'title-case': (title) => title.replaceAll(WORD, capitalized),
  'sentence-case': (title) =>
    title.toLowerCase().replace(FIRST_LETTER, (letter) => letter.toUpperCase()),
};

/** A title in the case that a rule gives it. */
export const ruledTitle = (title: string, rule: TitleCaseRule): string => CASED[rule](title);

/** The titles that a heading can stand for, each once. */
export function titleChoices(title: string): TitleChoice[] {
  const choices = titleCaseRuleSchema.options.map((titleCase) => ({
    titleCase,
    title: ruledTitle(title, titleCase),
  }));
  return choices.filter(
    (choice, at) => choices.findIndex((other) => other.title === choice.title) === at,
  );
}

/** Whether each rule takes a level. */
const TAKES: Record<HeadingPlaceRule, (level: number) => boolean> = {
  inside: (level) => level === 0,
  beside: (level) => level === 1,
  top: (level) => level > 0,
};

/**
 * The place that the answer or the setting picks of those that a heading can take, from the lowest
 * level up, if either does. The setting never picks a place that needs items moved in the binder.
 */
export function pickedPlace<T extends Pick<PlaceChoice, 'level' | 'moves' | 'into'>>(
  places: readonly T[],
  { into, place, trial }: HeadingRules,
): T | undefined {
  if (into !== undefined) {
    return places.find((each) => each.into === into);
  }
  const ruled =
    place === undefined
      ? undefined
      : places.findLast((each) => TAKES[place](each.level) && each.moves.length === 0);
  return trial === undefined
    ? ruled
    : (ruled ?? places.find((each) => each.into === trial) ?? places[0]);
}
