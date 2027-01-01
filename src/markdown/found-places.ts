/** The places of a classified file that read in two ways, with the conflicts and the lists among them. */
import { same } from '../rtf/rich-text.ts';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { holdsBoth } from './classify-steps.ts';
import { skippingSections } from './section-levels.ts';
import { writtenOnlyIn, writtenWords } from './written-otherwise.ts';
import type { Written } from './written-otherwise.ts';
import { isOpen, keyOf } from './unsure-places.ts';
import type {
  FoundPlace,
  placeIds,
  PlaceReading,
  ReadingName,
  UnsurePlace,
} from './unsure-places.ts';

/** The hashes of a heading, at the start of a line. */
const HEADING = /^#{1,6} /;

/** Whether the compile writes a line of text as it stands: one with no hashes, or with a style's. */
function isKeptAsText({ reading, body, from }: FileReading, start: number): boolean {
  const end = body.indexOf('\n', start - from);
  const line = body.slice(start - from, end === -1 ? undefined : end);
  return !HEADING.test(line) || reading.openings.some((each) => holdsBoth(line, each));
}

/**
 * The places of a file with the conflicts among them. The readings of a heading that skips a level
 * conflict, since the compile writes it at another level as an item's title. Where no style writes the
 * hashes of a heading, only a title keeps them, so its readings do not conflict.
 */
export function withConflicts(
  places: readonly FoundPlace[],
  sections: readonly ClassifiedSection[],
  read: FileReading,
): FoundPlace[] {
  const levels = sections.map(({ level }) => level);
  const skipping = new Set(
    [...skippingSections(levels, read.landsAt)].map((at) => sections[at]!.place.start),
  );
  return places.map((place) => {
    const cause = place.cause === 'start' && skipping.has(place.start) ? 'level' : place.cause;
    return { ...place, cause: isKeptAsText(read, place.start) ? cause : 'start' };
  });
}

/** Each list of a file that can be paragraphs in a style too, with both readings. */
export const listPlaces = (
  { lists, from, itemAt, answerAt }: FileReading,
  sections: readonly ClassifiedSection[],
): FoundPlace[] =>
  [...lists].map(([start, { place, style }]) => {
    const { title } = sections[itemAt(start - from)]!;
    const items = [{ ...(title === undefined ? {} : { title }), text: place }];
    const answer = answerAt({ kind: 'list', start, style });
    return {
      cause: 'list',
      start,
      readings: [
        { reading: 'list', items },
        { reading: 'style', items, style },
      ],
      taken: answer ?? 'list',
      ...(answer === undefined ? {} : { isAnswered: true }),
    };
  });

/** One read of a file by the readings of its places, with what the compile then writes otherwise. */
export interface PlacesRead {
  read: FileReading;
  constructs: readonly ClassifiedConstruct[];
  written: Written;
  places: readonly FoundPlace[];
}

/**
 * The places of a file, each whose readings conflict with what the compile writes otherwise by one of
 * them alone. A list that comes in the same by both readings, such as raw markup, is no such place.
 *
 * @param now - The file with each place as a person says, or as an item or a list.
 * @param readAs - Reads the file again with one more answer.
 */
export function comparedPlaces(
  now: PlacesRead,
  readAs: (place: FoundPlace, reading: ReadingName) => Omit<PlacesRead, 'places'>,
): FoundPlace[] {
  return now.places.flatMap((place): FoundPlace[] => {
    if (!isOpen(place)) {
      return [place];
    }
    const [one, other] = place.readings;
    const then = readAs(place, other.reading);
    if (place.cause === 'list' && same(now.constructs, then.constructs)) {
      return [];
    }
    const withOnly = (reading: PlaceReading, own: Written, rest: Written): PlaceReading => {
      const otherwise = writtenWords(now.read, writtenOnlyIn(own, rest));
      return otherwise.length === 0 ? reading : { ...reading, otherwise };
    };
    const readings: FoundPlace['readings'] = [
      withOnly(one, now.written, then.written),
      withOnly(other, then.written, now.written),
    ];
    return [{ ...place, readings }];
  });
}

/** A place of a file with its ID, its line and the words there. */
export function named(
  text: string,
  place: FoundPlace,
  idOf: ReturnType<typeof placeIds>,
): UnsurePlace {
  const { start } = place;
  const before = text.slice(0, start);
  const end = text.indexOf('\n', start);
  return {
    ...place,
    id: idOf(keyOf(place)),
    line: before.split('\n').length,
    words: text.slice(start, end === -1 ? undefined : end),
  };
}
