/**
 * One read of a file's text for the classification: its sections, its constructs and the places that
 * read in two ways, with each such place as an answer or its own evidence says.
 */
import type { RootContent } from 'mdast';
import { textStepsBack } from '../compile/text-steps-back.ts';
import { withoutLayoutDefinitions } from './layout-definitions.ts';
import { lineStartsOf } from './line-starts.ts';
import type { FileReading } from './classify-constructs.ts';
import { standsAboveNotes, withoutEndNotes } from './end-notes.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { constructsOf } from './file-constructs.ts';
import { listPlaces, withConflicts } from './found-places.ts';
import type { SectionTypeChoice } from './rule-matches.ts';
import { sectionsOf } from './section-parts.ts';
import { spanOf } from './typed-places.ts';
import { openingAt } from './style-runs.ts';
import { keyOf } from './unsure-places.ts';
import type { AnswerAt } from './unsure-places.ts';
import { replacementRows, writtenOtherwise } from './written-otherwise.ts';
import type { FolderReading } from './classify-folder.ts';

/** What one file reads from, whatever a person says of its places. */
export interface TextReading {
  reading: FolderReading;
  text: string;
  /** Whether the file is MDX. */
  isMdx: boolean;
  /** Where the Markdown after the front matter starts. */
  from: number;
  /** The same as the file's line, from 0. */
  firstLine: number;
  nodes: readonly RootContent[];
  /** Where the last definition of each link by reference starts after the front matter. */
  definitions: ReadonlyMap<string, number>;
  /** The text and the blocks that the sections are in. */
  own: { text: string; nodes: readonly RootContent[] };
  byRules: SectionTypeChoice | undefined;
  /** Whether a footnote keeps its place in any section. */
  notesAnywhere: boolean;
  landsAt: number | undefined;
}

/** The level of each heading of a file, by its place there. */
const headingsOf = (nodes: readonly RootContent[], from: number): ReadonlyMap<number, number> =>
  new Map(
    nodes.flatMap((node): [number, number][] =>
      node.type === 'heading' ? [[spanOf(node).start + from, node.depth]] : [],
    ),
  );

/** Where each link definition of a file starts, by its name. */
export const definitionsOf = (nodes: readonly RootContent[]): Map<string, number> =>
  new Map(
    nodes.flatMap((node): [string, number][] =>
      node.type === 'definition' ? [[node.identifier, node.position!.start.offset!]] : [],
    ),
  );

/** One read of a file's text, with each place as `answerAt` says. */
export function readText(
  {
    reading,
    text,
    isMdx,
    from,
    firstLine,
    nodes,
    definitions,
    own,
    byRules,
    notesAnywhere,
    landsAt,
  }: TextReading,
  answerAt: AnswerAt,
) {
  const markdown = { nodes: own.nodes, firstLine, headings: headingsOf(own.nodes, from) };
  const { sections: parted, unsure } = sectionsOf(reading, own.text, markdown, byRules, answerAt);
  const itemAt = (place: number) =>
    parted.findLastIndex((section) => section.place.start <= from + place);
  const body = text.slice(from);
  const read: FileReading = {
    reading,
    body,
    isMdx,
    from,
    lineStarts: lineStartsOf(body),
    linesBefore: firstLine,
    landsAt,
    answerAt,
    lists: new Map(),
    sectionAt: (place) => (notesAnywhere ? 0 : itemAt(place)),
    itemAt,
    textAt: (place) => {
      // The empty lines after the front matter are in no section, and the first one is the closest.
      const section = parted[Math.max(itemAt(place), 0)]!;
      const { text: ownText = { start: from, end: text.length } } = section;
      return { start: ownText.start - from, end: ownText.end - from };
    },
    definitions,
  };
  const found = constructsOf(read, nodes);
  const { constructs, sections } = withoutLayoutDefinitions(
    text,
    found.map(({ construct }) => construct),
    parted,
    reading,
  );
  return {
    read,
    found,
    constructs,
    sections,
    places: [...withConflicts(unsure, sections, read), ...listPlaces(read, sections)].toSorted(
      (a, b) => a.start - b.start,
    ),
    written: writtenOtherwise(read, nodes, found, sections, text),
  };
}

/**
 * How to read a file whose footnotes at its end are in no section, or the whole file where they are.
 * They are in none where the caller says so and no raw markup style can hold one, and where a layout
 * writes text above them.
 */
export function endNotesApart(
  whole: TextReading,
  chosenAt: AnswerAt,
  notesApart: boolean,
): { file: TextReading; notes?: BlockPlace } {
  const { reading, text, nodes, from } = whole;
  const isAsked = notesApart && reading.rawStyle === undefined;
  const without = isAsked || reading.writesAfter ? withoutEndNotes(text, nodes, from) : undefined;
  if (without === undefined) {
    return { file: whole };
  }
  const { notes, ...own } = without;
  const file: TextReading = { ...whole, own, notesAnywhere: true };
  if (isAsked) {
    return { file, notes };
  }
  const { sections, constructs } = readText(file, chosenAt);
  return standsAboveNotes(text, sections, constructs, notes) ? { file, notes } : { file: whole };
}

/**
 * One read of a file as one item: each place that can start an item, or be text of the item before it,
 * is text, but for one that a person chose a reading for.
 */
export function readAsOne(file: TextReading, chosenAt: AnswerAt) {
  const asText = new Set<number>();
  const answerAt: AnswerAt = (place) =>
    chosenAt(place) ?? (place.kind === 'start' && asText.has(place.start) ? 'text' : undefined);
  for (;;) {
    const now = readText(file, answerAt);
    const starts = now.places.filter(
      (place) => keyOf(place).kind === 'start' && place.isAnswered !== true,
    );
    if (starts.length === 0) {
      return { answerAt, now };
    }
    for (const { start } of starts) {
      asText.add(start);
    }
  }
}

/** What of the format a start of a section reads by: the style of its line, and the replacements. */
export function startReadsBy(reading: FolderReading, text: string, start: number) {
  const end = text.indexOf('\n', start);
  const line = text.slice(start, end === -1 ? undefined : end);
  const back = textStepsBack(line, reading.chain, reading.model);
  const rows = replacementRows(reading).map((row) => [row.replace, row.with]);
  return [openingAt(reading, back)?.style, rows];
}
