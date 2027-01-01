/**
 * The names that MultiMarkdown 6 finds headings by, and why a link by a name leads elsewhere. It makes
 * a key of each name, and the first heading of a key takes each link to it (`label_from_string` in
 * its `writer.c`).
 */
import type { NamedHeading } from './named-headings.ts';

/** What MultiMarkdown drops from a name for its key: ASCII but letters, digits, `.`, `_`, `-` and `:`. */
const DROPPED = /[^\w.:\-\u{80}-\u{10FFFF}]/gu;

/** The pairs of brackets that end a heading, with nothing between them. */
const LAST_BRACKETS = /(?:\[[^[\]]+\])+$/;

/** One pair of brackets. */
const BRACKETS = /\[[^[\]]+\]/g;

/** The key of a name. Only ASCII letters change to small letters. */
export const keyOf = (name: string): string =>
  name.replaceAll(DROPPED, '').replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase());

/**
 * The key of a heading, by its text as the Markdown has it. Where an odd number of pairs of brackets
 * ends it, the last pair is its label, and the label alone is its key.
 */
export function headingKey(written: string): string {
  const pairs = LAST_BRACKETS.exec(written)?.[0].match(BRACKETS) ?? [];
  return keyOf(pairs.length % 2 === 1 ? pairs.at(-1)! : written);
}

/** What the keys of a file's headings are read from. */
export interface KeyedHeadings {
  /** The headings that Markdown reads in the file, in order. */
  read: readonly NamedHeading[];
  /** The heading of each section's title, by the section's binder ID. */
  titles: ReadonlyMap<string, NamedHeading>;
  /** The first heading in the text of each section with no title, by the section's binder ID. */
  openings: ReadonlyMap<string, NamedHeading>;
  /** The names that the file defines for images and links, which MultiMarkdown finds before any heading. */
  defined: readonly string[];
  /**
   * Where the headings start that hold a document link. The compile writes the link after it reads
   * the headings, so none has the key of its text.
   */
  linking: ReadonlySet<number>;
}

/**
 * The place of the heading that each key leads to, by where it starts in the text. A definition has
 * no place.
 *
 * @param headings - The headings, and the definitions.
 * @param labels - The label that the compile gives the title of a section, by its binder ID.
 */
export function keyPlaces(
  { read, titles, openings, defined, linking }: KeyedHeadings,
  labels: ReadonlyMap<string, string>,
): Map<string, number | undefined> {
  const labelled = new Map(
    [...labels].map(([id, label]) => [(titles.get(id) ?? openings.get(id))?.start, label]),
  );
  const places = new Map<string, number | undefined>(
    defined.map((name) => [keyOf(name), undefined]),
  );
  for (const { start, written } of read) {
    const key = labelled.get(start) ?? headingKey(written);
    if (!places.has(key) && !linking.has(start)) {
      places.set(key, start);
    }
  }
  return places;
}

/** Why a link leads to no heading of its own, and what to change. */
export const STRAY = {
  unread:
    'Markdown does not read the line of the title as a heading. Close the code fence or the HTML before it.',
  escaped:
    'The conversion of rich text puts a backslash before the hashes of the heading, so Markdown reads none there. Give the item a title, or turn off Convert rich text to MultiMarkdown.',
  unnamed:
    "The heading's first line has no letter or number, which a link needs. Put one in the title, and take any line break off the start of the title prefix.",
  labelled:
    'MultiMarkdown reads another name in the heading. Take the brackets off the end of the title.',
  twin: 'Another heading, or the definition of an image or a link, has that name. Give one of the two another name.',
  linking:
    'The heading holds a document link, which MultiMarkdown takes into its name. Take the document link out of the heading.',
} as const;

/** One of the reasons of `STRAY`. */
export type Stray = keyof typeof STRAY;

/**
 * Why a link by a name leads to no heading of its own. Nothing where it leads home.
 *
 * @param name - The name, or the label.
 * @param home - The heading that the link is to. None where Markdown reads none.
 * @param places - The place that each key leads to, as `keyPlaces` gives them.
 */
export function strayByName(
  name: string,
  home: NamedHeading | undefined,
  places: ReadonlyMap<string, number | undefined>,
): Stray | undefined {
  const key = keyOf(name);
  if (home === undefined) {
    return 'unread';
  }
  if (home.isEscaped) {
    return 'escaped';
  }
  if (key === '') {
    return 'unnamed';
  }
  if (places.get(key) === home.start) {
    return undefined;
  }
  if (headingKey(home.written) !== key) {
    return 'labelled';
  }
  return places.has(key) ? 'twin' : 'linking';
}
