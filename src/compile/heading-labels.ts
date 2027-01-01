/** Which sections have a heading that links can name, and the labels of headings that share a name. */
import { changesText } from '../document/layout-text-style.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { Edit } from '../rtf/bound-edits.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { headingKey, keyOf, keyPlaces, strayByName } from './heading-keys.ts';
import type { KeyedHeadings } from './heading-keys.ts';
import { namesIn } from './named-headings.ts';
import type { NamedHeading } from './named-headings.ts';
import { mayHoldHeading, typedHeadings } from './typed-headings.ts';
import { joinSections } from './join-sections.ts';
import type { PreparedSection } from './section.ts';
import type { SectionLayout } from './section-layout.ts';

/** A part of a layout's title that takes styles of its own. */
type TitlePart = 'title' | 'titlePrefix' | 'titleSuffix';

/** Whether a part of a layout's title writes something. A title does, whatever the item. */
const isWritten = ({ titles }: SectionLayout, part: TitlePart): boolean =>
  part === 'title' || (part === 'titlePrefix' ? titles.prefix : titles.suffix).length > 0;

/** Whether a part of a layout's title writes something, in a character style that changes its text. */
export const charactersPart = (
  layout: SectionLayout,
  format: CompileFormat,
  part: TitlePart,
): boolean =>
  isWritten(layout, part) && changesText(layout.styles[part]?.character, format, 'character');

/** Whether a part of a layout's title writes something, in a style that changes its text. */
const stylesPart = (layout: SectionLayout, format: CompileFormat, part: TitlePart): boolean =>
  charactersPart(layout, format, part) ||
  (isWritten(layout, part) && changesText(layout.styles[part]?.paragraph, format));

/** Whether a layout's title has a prefix or suffix in a style that changes its text. */
export const stylesAddition = (layout: SectionLayout, format: CompileFormat): boolean =>
  stylesPart(layout, format, 'titlePrefix') || stylesPart(layout, format, 'titleSuffix');

/**
 * Whether the section's layout writes a heading links can name. There is none when it writes no
 * title, or a title Markdown does not read as a heading: one run into the text, or one without
 * hashes. A link to either is plain text, as Scrivener 3.5.2 writes it. A heading whose prefix and
 * suffix are inside its hashes, in no style that writes text, is `known` by its parts. The line of
 * another holds more, so only a `read` of the Markdown gives its name.
 */
export function headingOf(
  layout: SectionLayout,
  title: string | undefined,
  format: CompileFormat,
): 'none' | 'known' | 'read' {
  const { titles } = layout;
  const decorated = titles.prefix.length > 0 || titles.suffix.length > 0;
  if (!(decorated || (layout.includeTitles && title !== undefined))) {
    return 'none';
  }
  if (titles.runIn || titles.hashCount === 0) {
    return 'none';
  }
  const known =
    (titles.prefix.length === 0 || titles.prefixInsideHashes) &&
    (titles.suffix.length === 0 || titles.suffixInsideHashes) &&
    !stylesPart(layout, format, 'title') &&
    !stylesAddition(layout, format);
  return known ? 'known' : 'read';
}

/** The items that the links of some text go to, but for the links that are plain text. */
const linkedIn = ({ marks }: BoundText): string[] =>
  marks
    .filter(ofKind('link'))
    .filter(({ plain }) => !plain)
    .map(({ link }) => link);

/** The label with the first number from `from` that no other label or heading has. */
function freeLabel(from: number, isTaken: (label: string) => boolean): string {
  let number = from;
  while (isTaken(`ref${number}`)) {
    number += 1;
  }
  return `ref${number}`;
}

/** Text that could be the name of a heading or a definition that a label would take. */
const LIKE_LABEL = /ref\d/i;

/** The keys of the headings and definitions of some sections, where one is like a label. */
function likeLabels(sections: PreparedSection[], format: CompileFormat): Set<string> {
  if (!sections.some(({ text }) => LIKE_LABEL.test(text.text))) {
    return new Set();
  }
  const { read, defined } = namesIn(joinSections(sections, format).text);
  return new Set([...read.map(({ written }) => headingKey(written)), ...defined.map(keyOf)]);
}

/** The binder IDs of the sections whose hashes the conversion of rich text escaped. */
export const escapedSections = (sections: readonly PreparedSection[]): Set<string> =>
  new Set(sections.filter(({ escapes }) => escapes === 'all').map(({ item }) => item.id));

/** The headings that are typed in the text of sections, and the place of each other heading. */
interface TypedHeadings {
  /** The first typed heading of each section that writes no title, by its binder ID. */
  typed: ReadonlyMap<string, NamedHeading>;
  /** The headings that the compile writes, in the same text as the typed ones. */
  placed: ReturnType<BoundText['headings']>;
}

/** The typed headings of the sections that write no title. None where no text can hold one. */
function typedIn(sections: PreparedSection[], format: CompileFormat): TypedHeadings {
  const hasTyped = sections.some(
    ({ item, text }) => mayHoldHeading(text) && !text.headings().has(item.id),
  );
  if (!hasTyped) {
    return { typed: new Map(), placed: new Map() };
  }
  const joined = joinSections(sections, format);
  const { read } = namesIn(joined.text);
  return {
    typed: typedHeadings(joined, read, escapedSections(sections)),
    placed: joined.headings(),
  };
}

/**
 * The reference label of each heading that repeats the name of one before it, by its section's
 * binder ID, or by the name of the include that brings it in, as Scrivener 3.5.2 gives them in a
 * single file: `ref1`, `ref2` and so on, counted through the compile. The first heading of a name
 * keeps the name. An item that writes no title has a heading of its own here, the first that is
 * typed in its text. A number that is the name of a heading or a definition is left out.
 *
 * @param sections - The sections, in compile order.
 * @param format - The compile format.
 */
export function duplicateLabels(
  sections: PreparedSection[],
  format: CompileFormat,
): Map<string, string> {
  const seen = new Set<string>();
  const labels = new Map<string, string>();
  const named = likeLabels(sections, format);
  const { typed, placed } = typedIn(sections, format);
  let next = 1;
  for (const { item, title, layout, text } of sections) {
    const written = text.headings();
    const headings = [...written].map(([id, heading]) => {
      const { firstLine, firstLineEnd } = placed.get(id) ?? heading;
      return { id, firstLine, firstLineEnd };
    });
    const opening = typed.get(item.id);
    if (opening) {
      const { written: firstLine, writtenEnd: firstLineEnd } = opening;
      headings.push({ id: item.id, firstLine, firstLineEnd });
    }
    headings.sort((a, b) => a.firstLineEnd - b.firstLineEnd);
    const isKnown =
      opening !== undefined ||
      (layout !== undefined && headingOf(layout, title, format) === 'known');
    for (const [index, { id, firstLine, firstLineEnd }] of headings.entries()) {
      // The line of an included heading in the item's own title is the included one's.
      const isTaken = headings.some(
        (other, at) => at !== index && other.firstLineEnd === firstLineEnd,
      );
      if (id === item.id && (!isKnown || isTaken)) {
        continue;
      }
      if (seen.has(firstLine)) {
        const label = freeLabel(next, (each) => named.has(each));
        labels.set(id, label);
        next = Number(label.slice('ref'.length)) + 1;
      }
      seen.add(firstLine);
    }
  }
  return labels;
}

/** What the labels of the headings that links go to are made from. */
export interface LinkedHeadings {
  /** The sections, in compile order. */
  sections: readonly PreparedSection[];
  /** The compile format. */
  format: CompileFormat;
  /** The texts beside the sections, whose links count too. */
  beside: readonly BoundText[];
  /** Reads the headings and definitions of the sections joined. It runs only where there is a link. */
  headings: () => KeyedHeadings;
}

/**
 * The reference label of each other heading that a link among some sections needs one for, since a
 * heading before it, or a definition, takes each link by its name. The one before it can be typed in a
 * text, or be in other capitals. No sample shows such a label, so a heading that no link goes to has
 * none. Each takes the first number that is free.
 *
 * @param linking - The sections, and the headings of their text.
 * @param labels - The labels of `duplicateLabels`.
 */
export function linkedLabels(
  { sections, format, beside, headings }: LinkedHeadings,
  labels: ReadonlyMap<string, string>,
): Map<string, string> {
  const texts = sections.flatMap(({ text, lateSuffix }) => [text, lateSuffix?.rest ?? []].flat());
  const linked = new Set([...texts, ...beside].flatMap(linkedIn));
  const found = new Map(labels);
  if (linked.size === 0) {
    return found;
  }
  const keyed = headings();
  const { titles } = keyed;
  const places = keyPlaces(keyed, labels);
  const taken = new Set([...places.keys(), ...labels.values()]);
  for (const { item, title, layout } of sections) {
    const home = titles.get(item.id);
    if (!layout || !home || !linked.has(item.id) || found.has(item.id)) {
      continue;
    }
    const isTwin =
      headingOf(layout, title, format) !== 'none' &&
      strayByName(home.written, home, places) === 'twin';
    if (isTwin) {
      const label = freeLabel(1, (each) => taken.has(each));
      taken.add(label);
      found.set(item.id, label);
    }
  }
  return found;
}

/** A heading's label, and its place in the text. */
export interface PlacedLabel {
  /** The label, such as `ref1`. */
  label: string;
  /** The offset where the first line of its heading ends. */
  at: number;
}

/**
 * The place of each heading's label, in the order of the text.
 *
 * @param compiled - The text.
 * @param labels - Each label, by the section's binder ID.
 * @param endOf - Where a heading ends that is typed in a text, or whose line holds more than its
 *   parts, by its section's binder ID. Nothing for any other heading.
 */
export function placedLabels(
  compiled: BoundText,
  labels: ReadonlyMap<string, string>,
  endOf: (id: string) => number | undefined,
): PlacedLabel[] {
  const headings = compiled.headings();
  return [...labels]
    .map(([id, label]) => ({ label, at: endOf(id) ?? headings.get(id)!.firstLineEnd }))
    .toSorted((a, b) => a.at - b.at);
}

/** The edit that writes a label after its heading, with its mark. */
function labelEdit({ label, at }: PlacedLabel): Edit {
  const text = ` [${label}]`;
  return {
    start: at,
    end: at,
    text,
    marks: [{ kind: 'heading-label', start: 0, end: text.length }],
  };
}

/** The text with each heading's label written after its first line, `[ref1]`. */
export const labelHeadings = (compiled: BoundText, labels: readonly PlacedLabel[]): BoundText =>
  compiled.edit(labels.map(labelEdit));

/** The sections whose headings hold more than their parts, by binder ID. */
export const readSections = (
  sections: readonly PreparedSection[],
  format: CompileFormat,
): Set<string> =>
  new Set(
    sections
      .filter(({ layout, title }) => layout && headingOf(layout, title, format) === 'read')
      .map(({ item }) => item.id),
  );
