/**
 * The sections of a file, for the classification of a folder: each with its section type, and the
 * parts that the layout of that type writes. Those are the item's title and level, and the place of
 * its own text.
 */
import { separatorsIn } from './separator-texts.ts';
import type { RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { rowsBack } from '../compile/text-steps-back.ts';
import type { RowBack } from '../compile/text-steps-back.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { same } from '../rtf/rich-text.ts';
import type { ClassifiedSection, FolderReading } from './classify-folder.ts';
import type { SectionTypeChoice } from './rule-matches.ts';
import { layoutParts } from './layout-fit.ts';
import type { LayoutPattern } from './classify-layouts.ts';
import type { LayoutFit, LayoutParts } from './layout-fit.ts';
import { fileSections } from './classify-sections.ts';
import type { FittedSection } from './classify-sections.ts';
import { lineStartsOf } from './line-starts.ts';
import { nestingLevels } from './section-levels.ts';
import type { LevelledSection } from './section-levels.ts';
import { sectionSpan } from './section-starts.ts';
import type { FileText, SectionReading, SectionSpan, SectionStart } from './section-starts.ts';
import { placeAtBack, placesBack } from './places-back.ts';
import type { PlacesBack } from './places-back.ts';
import { underlinedBack } from './underlined-headings.ts';
import type { AnswerAt, FoundPlace, MadeItem } from './unsure-places.ts';

/**
 * The section type that the format's layouts give a section, or why they give none. Where more than
 * one fits, it is the first that the project gives its texts by their place, or else the first in the
 * project's order.
 */
function sectionTypeByFormat(
  { sectionTypes, layouts }: LayoutFit,
  model: ScrivenerModel,
): SectionTypeChoice {
  const [sectionType, ...others] = sectionTypes;
  if (sectionType === undefined) {
    return { by: 'no-fit' };
  }
  if (others.length > 0) {
    const byPlace = [...placeTypes(model)];
    const taken = byPlace.find((id) => sectionTypes.includes(id)) ?? sectionType;
    const isByPlace = byPlace.every((id) => id === taken);
    return { by: 'layouts-alike', sectionType: taken, isByPlace, sectionTypes };
  }
  const layout = layouts.get(sectionType);
  return { by: 'format', sectionType, ...(layout === undefined ? {} : { layout }) };
}

/**
 * The section types that a text takes from its place in the binder, with none of its own: the ones
 * that the project gives its texts, with items under them or not, at any level.
 */
const placeTypes = ({ project }: ScrivenerModel): ReadonlySet<string> =>
  new Set([...project.sectionTypes.levels.files, ...project.sectionTypes.levels.containers]);

/**
 * The parts of a section as a layout writes them: the layout of its section type where that fits
 * it, else the first that fits. With no section type, it is the layout that its item takes from its
 * place in the binder. Where that does not fit, or the item could take layouts that write the
 * section in different ways, all of the section is the item's own text, and there are none. `closing`
 * gives the suffixes that the compile writes after a section of a layout.
 */
function partsOf(
  { patterns, model }: FolderReading,
  { sectionTypes }: LayoutFit,
  choice: SectionTypeChoice,
  section: string,
  closing?: (pattern: LayoutPattern) => LateSuffix[],
): (LayoutParts & Pick<LayoutPattern, 'late'>) | undefined {
  const partsBy = (id: string) =>
    patterns
      .filter(({ sectionType }) => sectionType === id)
      .map((pattern) => {
        const parts = layoutParts(pattern, section, closing?.(pattern));
        return parts && { ...parts, ...(pattern.late === undefined ? {} : { late: pattern.late }) };
      });
  if ('sectionType' in choice) {
    return [choice.sectionType, ...sectionTypes]
      .flatMap(partsBy)
      .find((parts) => parts !== undefined);
  }
  const [parts, ...others] = [...placeTypes(model)].flatMap(partsBy);
  return others.every((other) => same(other, parts)) ? parts : undefined;
}

/**
 * Where the item's own text stands in a section's place, without its layout's text: the places of
 * the section whose places in the section run back are the edges of the layout's own text. None
 * where a replacement runs across an edge, so that no place falls there.
 */
function ownPlace(
  place: BlockPlace,
  back: PlacesBack,
  parts: LayoutParts | undefined,
): BlockPlace | undefined {
  const length = place.end - place.start;
  const before = parts?.before.length ?? 0;
  const after = back.back.length - (parts?.after.length ?? 0);
  const start = placeAtBack(back.backOf, length, before, 'first');
  const end = placeAtBack(back.backOf, length, after, 'last');
  return start === undefined || end === undefined
    ? undefined
    : { start: place.start + start, end: place.start + end };
}

/**
 * The title that a layout writes in a section: the file's own text where the title stands, so that
 * text that only matches what a replacement writes stays as it is. Where a replacement runs across
 * an edge of the title, it is the title run back.
 */
function titleOf(
  section: string,
  { backOf }: PlacesBack,
  { title, titlePlace }: LayoutParts,
): string | undefined {
  if (titlePlace === undefined) {
    return title;
  }
  const start = placeAtBack(backOf, section.length, titlePlace.start, 'first');
  const end = placeAtBack(backOf, section.length, titlePlace.end, 'last');
  return start === undefined || end === undefined ? title : section.slice(start, end);
}

/** A suffix that waits for its section's subdocuments. */
type LateSuffix = NonNullable<LayoutPattern['late']>;

/** A section whose suffix waits for its subdocuments, or that has none. */
type Waiting = LevelledSection & Pick<LayoutPattern, 'late'>;

/**
 * The suffixes that the compile writes after each section of a file, the innermost first: its own, and
 * those of the sections that it is under and that end with it. A section is under the last one before
 * it that is shallower, as the ingest makes its item, and beside it where either has no level.
 */
function suffixesAfter(
  sections: readonly Waiting[],
): ((late: LayoutPattern['late']) => LateSuffix[])[] {
  const levels = nestingLevels(sections);
  const nesting = sections.map(({ late }, at) => ({ late, level: levels[at] }));
  let above: Waiting[] = [];
  return nesting.map((section, at) => {
    const next = levels[at + 1];
    const isUnder = ({ level }: Waiting) =>
      level !== undefined && next !== undefined && next > level;
    const open = [...above, section];
    const kept = open.findLastIndex(isUnder) + 1;
    const ended = above.slice(kept).toReversed();
    const closes = kept < open.length;
    above = open.slice(0, kept);
    return (late) =>
      closes ? [late, ...ended.map((each) => each.late)].filter((each) => each !== undefined) : [];
  });
}

/** The sections of a file, and each place where one starts that also reads as text. */
export interface PartedFile {
  sections: ClassifiedSection[];
  unsure: FoundPlace[];
}

/** The Markdown of a file, as the classification of its sections reads it. */
interface PartedMarkdown {
  nodes: readonly RootContent[];
  firstLine: number;
  /** The level of each heading, by its place in the file. */
  headings: ReadonlyMap<number, number>;
}

/** What an item takes of its section: its title, and its own text. */
const itemOf = ({
  title,
  text,
}: {
  title?: string | undefined;
  text?: BlockPlace | undefined;
}): MadeItem => ({
  ...(title === undefined ? {} : { title }),
  ...(text === undefined ? {} : { text }),
});

/**
 * The item of the section before with the section at a start as its text. A layout writes a heading
 * there as it writes the text before it, so only what ends the two can differ. Where the place of
 * either text is not known, neither is that of the item.
 */
function itemAcross({ title, text }: ClassifiedSection, section: ClassifiedSection): MadeItem {
  const { text: last } = section;
  return itemOf({ title, text: text && last && { start: text.start, end: last.end } });
}

/** A section of a file with its text, its section type, and what a layout writes of it. */
interface PartRead extends Omit<FittedSection, 'fit'> {
  fit: LayoutFit;
  sectionType: SectionTypeChoice;
  section: string;
  back: PlacesBack;
  parts: ReturnType<typeof partsOf>;
}

/** Reads a section by the layouts: the one of the section type that the rules give it, or the format. */
function partRead(
  reading: FolderReading,
  { text, rows }: { text: string; rows: ReturnType<typeof rowsBack> },
  byRules: SectionTypeChoice | undefined,
  fitted: FittedSection,
): PartRead {
  const { place, fit } = fitted;
  const sectionType = byRules ?? sectionTypeByFormat(fit, reading.model);
  const section = text.slice(place.start, place.end);
  const back = placesBack(section, rows);
  return {
    ...fitted,
    sectionType,
    section,
    back,
    parts: partsOf(reading, fit, sectionType, back.back),
  };
}

/** Whether a section fits the layout that its item takes: that of its section type, or of its place. */
const isFit = (
  { patterns, model }: FolderReading,
  { sectionTypes }: LayoutFit,
  choice: SectionTypeChoice,
): boolean =>
  ('sectionType' in choice ? [choice.sectionType] : [...placeTypes(model)]).every(
    (id) => sectionTypes.includes(id) || patterns.every(({ sectionType }) => sectionType !== id),
  );

/** What the classification gives of a section, whose suffixes the sections after it decide. */
function classifiedPart(
  reading: FolderReading,
  { place, fit, sectionType, section, back, unsure }: PartRead,
  suffixes: ReturnType<typeof suffixesAfter>[number],
): ClassifiedSection {
  const closing = ({ late }: LayoutPattern) => suffixes(late);
  const parts = partsOf(reading, fit, sectionType, back.back, closing);
  const own = ownPlace(place, back, parts);
  const title = parts && titleOf(section, back, parts);
  return {
    place,
    sectionType,
    ...(own === undefined ? {} : { text: own }),
    ...(title === undefined ? {} : { title }),
    ...(parts?.level === undefined ? {} : { level: parts.level }),
    ...(parts?.label === undefined ? {} : { label: parts.label }),
    ...(unsure === undefined ? {} : { ambiguous: true }),
    ...(isFit(reading, fit, sectionType) ? {} : { lacksLayout: true }),
  };
}

/**
 * The part of a file that its sections are in. A separator that shows text goes between the front matter
 * and the first section only where a layout writes the title of that section. Elsewhere it is the
 * section's own text.
 */
function spanOfSections(
  file: FileText,
  reading: SectionReading,
  firstIn: (span: SectionSpan) => PartRead,
): SectionSpan {
  const titled = sectionSpan(file, reading, true);
  const untitled = sectionSpan(file, reading, false);
  if (titled.start === untitled.start) {
    return titled;
  }
  const { section, back, parts } = firstIn(titled);
  return parts && titleOf(section, back, parts) ? titled : untitled;
}

/** A file run back through the rows, and how to find its sections there. */
function runBack(
  reading: FolderReading,
  text: string,
  markdown: PartedMarkdown,
): { rows: RowBack[]; file: FileText; sectioning: SectionReading } {
  const { chain, model, patterns, openings } = reading;
  const body = text.slice(lineStartsOf(text)[markdown.firstLine]);
  const underlined = underlinedBack(reading, markdown.nodes, body);
  const rows = [...underlined.rows, ...rowsBack(chain, model)];
  const file = { text, ...placesBack(text, rows) };
  const separators = separatorsIn(text, reading);
  const sectioning = {
    ...markdown,
    isOneLine: underlined.has,
    separators,
    filled: reading.filled,
    patterns,
    openings,
  };
  return { rows, file, sectioning };
}

/**
 * The sections of a file, each with the section type that the rules give it, or the format, and
 * each place that reads in two ways. A place that a person says is text starts no section.
 *
 * @param answerAt - The reading that a person chose for a place, if any.
 */
export function sectionsOf(
  reading: FolderReading,
  text: string,
  markdown: PartedMarkdown,
  byRules: SectionTypeChoice | undefined,
  answerAt: AnswerAt,
): PartedFile {
  const { headings } = markdown;
  const { rows, file, sectioning } = runBack(reading, text, markdown);
  const partIn = (fitted: FittedSection) => partRead(reading, { text, rows }, byRules, fitted);
  const partsIn = (span: SectionSpan) => fileSections(file, sectioning, span).map(partIn);
  const answerOf = (start: number) => answerAt({ kind: 'start', start });
  const span = spanOfSections(file, sectioning, (whole) => partsIn(whole)[0]!);
  const asText = new Set(span.starts.map(({ at }) => at).filter((at) => answerOf(at) === 'text'));
  const read = partsIn({ ...span, starts: span.starts.filter(({ at }) => !asText.has(at)) });
  const sectionsIn = (parts: readonly PartRead[]) => {
    const headingOf = ({ place, back, parts: own }: PartRead) => {
      const inside = ownPlace(place, back, own);
      return headings.get(place.start) ?? (inside && headings.get(inside.start));
    };
    const suffixes = suffixesAfter(
      parts.map((each) => ({ ...each.parts, heading: headingOf(each) })),
    );
    return (part: PartRead, at: number): ClassifiedSection => {
      const section = classifiedPart(reading, part, suffixes[at]!);
      const heading = section.level === undefined ? headingOf(part) : undefined;
      return heading === undefined ? section : { ...section, heading };
    };
  };
  const sectionOf = sectionsIn(read);
  const sections = read.map(sectionOf);
  /** The place where a section starts, if it reads in two ways too. */
  const placeAt = (
    { unsure: cause, across, place: { start } }: PartRead,
    [before, section]: readonly [ClassifiedSection, ClassifiedSection],
    joinedBy: (part: PartRead) => ClassifiedSection,
  ): FoundPlace[] => {
    if (cause === undefined || across === undefined) {
      return [];
    }
    const joined =
      cause === 'start' ? itemAcross(before, section) : itemOf(joinedBy(partIn(across)));
    return [
      {
        cause,
        start,
        readings: [
          { reading: 'item', items: [itemOf(before), itemOf(section)] },
          { reading: 'text', items: [joined] },
        ],
        taken: 'item',
        ...(answerOf(start) === undefined ? {} : { isAnswered: true }),
      },
    ];
  };
  const unsure = read.flatMap((part, at) =>
    placeAt(part, [sections[at - 1]!, sections[at]!], (joined) => sectionOf(joined, at)),
  );
  const again = [...asText].flatMap((start) => {
    // The place still has both readings, which the section around it gives with no answer for it.
    const around = read.findLastIndex(({ place }) => place.start < start);
    const { place } = read[around]!;
    const isInside = ({ at }: SectionStart) =>
      at > place.start && at < place.end && (at === start || !asText.has(at));
    const inside = partsIn({ ...place, starts: span.starts.filter(isInside) });
    const within = inside.findIndex((each) => each.place.start === start);
    // With the starts around it as text too, the layouts can fit no section there.
    if (within === -1) {
      return [];
    }
    const at = around + within;
    const parts = [...read.slice(0, around), ...inside, ...read.slice(around + 1)];
    const [before, part] = [parts[at - 1]!, parts[at]!];
    const ofParts = sectionsIn(parts);
    const both = [ofParts(before, at - 1), ofParts(part, at)] as const;
    return placeAt(part, both, (joined) => ofParts(joined, at)).map((found): FoundPlace => ({
      ...found,
      taken: 'text',
      isAnswered: true,
    }));
  });
  return { sections, unsure: [...unsure, ...again].toSorted((a, b) => a.start - b.start) };
}
