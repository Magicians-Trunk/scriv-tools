/**
 * The runs of text in a character style, in text run back through the text steps. A character style
 * writes its prefix and suffix around its run of text, so a run stands between the two.
 */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ClassifiedConstruct, FileReading, FoundConstruct } from './classify-constructs.ts';
import type { Opening } from './classify-steps.ts';
import type { StyleRun } from './styled-text.ts';

/** A run of text in a character style, from where its opening starts in the text run back. */
export interface CharacterRun {
  style: string;
  /** Where the opening starts in the text run back. */
  start: number;
  /** Where the closing ends in the text run back. */
  end: number;
}

/**
 * A bullet list item's mark as Markdown reads it at the start of a line: `*`, `+` or `-`, after
 * spaces or tabs alone, with a space, a tab or the line's end after it. The first group is the
 * indent, and the second the rest of the line.
 */
const BULLET_MARK = /^([ \t]*)[*+-](?:[ \t]|$)(.*)$/;

/** The marks of the lists that an item with no words starts with, up to one of them, as in `* * one`. */
const MARKS_BEFORE = /^(?:[*+-][ \t]+)*$/;

/** A thematic break of stars or underscores as Markdown reads it: three or more alone on a line. */
const RULE = /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;

/** Whether a line of text is a list line, by the rest of it after its bullet mark. */
export type ListLines = (rest: string) => boolean;

/** The rest of a line after its bullet list item's mark, or nothing where it has none. */
function restOf(line: string): string[] {
  const mark = BULLET_MARK.exec(line);
  return mark === null ? [] : [mark[2]!];
}

/** The rest of each line of some text that starts with a bullet list item's mark, in order. */
export const bulletLines = (text: string): string[] => text.split('\n').flatMap(restOf);

/** The line that a place of a text is on, and where it starts. */
function lineAt(text: string, at: number): { start: number; line: string } {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const end = text.indexOf('\n', at);
  return { start, line: text.slice(start, end < 0 ? text.length : end) };
}

/**
 * Whether an opening at `at` is a mark of a list line, which Markdown reads as the list's and
 * no style's, such as the `*` of `* one` where a character style writes `*` before its run.
 */
function marksList(back: string, at: number, opening: Opening, listed: ListLines): boolean {
  const { start, line } = lineAt(back, at);
  const mark = BULLET_MARK.exec(line);
  const own = at - start;
  return (
    mark !== null &&
    opening.text.length === 1 &&
    BULLET_MARK.test(line.slice(own)) &&
    MARKS_BEFORE.test(line.slice(mark[1]!.length, own)) &&
    listed(mark[2]!)
  );
}

/** No line is a list line, so each opening reads as its style's. */
const NO_LIST: ListLines = () => false;

/** Where some text stands first from a place on, not inside an HTML tag or code, whose text is its own. */
function placeOutside(
  back: string,
  text: string,
  from: number,
  tags: readonly BlockPlace[],
): number | undefined {
  let at = back.indexOf(text, from);
  while (at >= 0 && isInside(at, tags)) {
    at = back.indexOf(text, at + 1);
  }
  return at < 0 ? undefined : at;
}

/** Whether a place is inside an HTML tag or code, after its start. */
const isInside = (at: number, tags: readonly BlockPlace[]) =>
  tags.some(({ start, end }) => start < at && at < end);

/** What a read of runs goes by beside the styles. */
interface RunsRead {
  /** The lines whose mark opens no run. */
  listed?: ListLines | undefined;
  /**
   * The places of the HTML tags in the text. No run starts or ends inside a tag. A run can't hold one,
   * since text in a project has one character style. So the marks around a tag stay in the text, and
   * a run between them can still be one.
   */
  tags?: readonly BlockPlace[];
  /** The places of the inline code in the text. No run starts or ends inside code, whose text is its own. */
  code?: readonly BlockPlace[];
  /** The part of the text to read. It is the whole text by default. */
  part?: BlockPlace;
}

/**
 * The runs of text in a character style in text run back: each between the text that a character
 * style writes before its own and the first text after it that the style writes after, the
 * longest opening first. A run starts after the run before it ends.
 */
export function characterRuns(
  characters: readonly Opening[],
  back: string,
  { listed = NO_LIST, tags = [], code = [], part = { start: 0, end: back.length } }: RunsRead = {},
): CharacterRun[] {
  const runs: CharacterRun[] = [];
  let at = part.start;
  while (at < part.end) {
    const found = isInside(at, [...tags, ...code])
      ? undefined
      : characters.find(({ text }) => back.startsWith(text, at));
    const isMarkdown =
      found && (RULE.test(lineAt(back, at).line) || marksList(back, at, found, listed));
    const opening = isMarkdown ? undefined : found;
    const own = at + (opening?.text.length ?? 0);
    // Text such as `<<Alt>>` in a style that writes `<<` holds no tag, though Markdown reads one there.
    const held = tags.filter(({ start }) => start <= at || start >= own);
    // A style can write the backticks of the code that starts here.
    const codeAfter = code.filter(({ start }) => start >= own);
    const close = opening && placeOutside(back, opening.closing, own, [...held, ...codeAfter]);
    if (opening === undefined || close === undefined || close >= part.end) {
      at += 1;
      continue;
    }
    const end = close + opening.closing.length;
    if (held.some((tag) => tag.start >= own && tag.end <= close)) {
      const inside = { start: own, end: close };
      runs.push(...characterRuns(characters, back, { listed, tags, code, part: inside }));
    } else {
      runs.push({ style: opening.style, start: at, end });
    }
    at = end;
  }
  return runs;
}

/** An HTML tag alone, as a style writes one before its text. */
const TAG = /^<[^<>]+>$/;

/**
 * The runs without those side by side in one style that writes HTML tags around its text, such as two
 * keys. They would be one run in a project. With a style for tags, each of their tags is raw markup.
 */
export const withoutKeysBeside = (
  runs: readonly CharacterRun[],
  characters: readonly Opening[],
): CharacterRun[] =>
  runs.filter(
    (run) =>
      !TAG.test(characters.find(({ style }) => style === run.style)!.text) ||
      !runs.some(
        (other) =>
          other.style === run.style && (other.end === run.start || other.start === run.end),
      ),
  );

/** A run in a character style that the format gives, with the place of its own text. */
type MarkedRun = ClassifiedConstruct & {
  style: { by: 'format'; style: string };
  textFrom: number;
  textTo: number;
};

/** Whether a construct is a run in a character style, whose own text has a place. */
const isMarkedRun = (construct: ClassifiedConstruct): construct is MarkedRun =>
  construct.kind === 'text' && construct.style.by === 'format' && construct.textTo !== undefined;

/** A run in a character style that writes text around it, by its places in a file's body. */
export interface MarkedPlace extends BlockPlace {
  /** The place of the run's own text, inside the text that the style writes. */
  own: BlockPlace;
}

/** The places of the runs in a character style that writes text around them, from `from` in the file. */
export const markedPlaces = (
  constructs: readonly ClassifiedConstruct[],
  from: number,
): MarkedPlace[] =>
  constructs.filter(isMarkedRun).map(({ place, textFrom, textTo }) => ({
    start: place.start - from,
    end: place.end - from,
    own: { start: textFrom - from, end: textTo - from },
  }));

/**
 * A piece of Markdown without the text that each character style writes around its run, and the
 * runs, by their places in what is left. `cutBefore` gives how much was cut before a place in the
 * file, so that the other constructs keep their places.
 */
export function withoutMarks(
  piece: string,
  from: number,
  constructs: readonly ClassifiedConstruct[],
) {
  const marks: { start: number; end: number }[] = [];
  const styled: StyleRun[] = [];
  let body = '';
  let at = 0;
  const inPiece = constructs
    .filter(isMarkedRun)
    .filter(({ place }) => place.start >= from && place.end <= from + piece.length);
  for (const run of inPiece) {
    const { place, textFrom, textTo } = run;
    body += piece.slice(at, place.start - from);
    const start = body.length;
    body += piece.slice(textFrom - from, textTo - from);
    styled.push({ style: run.style.style, start, end: body.length });
    marks.push({ start: place.start, end: textFrom }, { start: textTo, end: place.end });
    at = place.end - from;
  }
  const cutBefore = (place: number) =>
    marks.filter(({ end }) => end <= place).reduce((cut, { start, end }) => cut + end - start, 0);
  return { body: body + piece.slice(at), runs: styled, cutBefore };
}

/**
 * Whether a run in a character style that writes text goes over the end of a line. A compile that
 * converts no rich text has each line as a paragraph, and writes the text of the style on each.
 */
export const partsRunsAtLines = (
  { body, from, reading: { writing } }: FileReading,
  placed: readonly FoundConstruct[],
): boolean =>
  !writing.scripts &&
  markedPlaces(
    placed.map(({ construct }) => construct),
    from,
  ).some(({ own }) => body.slice(own.start, own.end).includes('\n'));

/**
 * The run in a character style that starts right where another run in that style ends, if any. A
 * project holds the two as one run, and the compile writes the text of the style once around both.
 */
export const joinedRun = (placed: readonly FoundConstruct[]): MarkedRun | undefined =>
  placed
    .map(({ construct }) => construct)
    .filter(isMarkedRun)
    .find(
      ({ style, place }, at, runs) =>
        runs[at - 1]?.style.style === style.style && runs[at - 1]?.place.end === place.start,
    );

/** A construct with its places in the file moved back by the text cut before each. */
export function cutPlaces(
  construct: ClassifiedConstruct,
  cutBefore: (place: number) => number,
): ClassifiedConstruct {
  const at = (place: number) => place - cutBefore(place);
  const { place, textFrom, textTo, more } = construct;
  return {
    ...construct,
    place: { start: at(place.start), end: at(place.end) },
    ...(textFrom === undefined ? {} : { textFrom: at(textFrom) }),
    ...(textTo === undefined ? {} : { textTo: at(textTo) }),
    ...(more === undefined
      ? {}
      : { more: more.map((line) => ({ ...line, start: at(line.start), end: at(line.end) })) }),
  };
}
