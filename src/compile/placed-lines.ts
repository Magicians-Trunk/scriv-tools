/** The lines of a compiled file, each with the item that it is of, and those of the file now. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace } from './compiled-changes.ts';

/** A line with words, or a gap between two that says where a section ends. */
export interface FileLine extends BlockPlace {
  /** Its words, or the line ends of a gap. */
  words: string;
  /** Whether it is a gap: a line break alone, or more than one empty line. */
  isBreak: boolean;
}

/** A line of a compiled file. */
export interface PlacedLine extends FileLine {
  /** The binder ID of the item whose section holds it. None for text or a gap between two sections. */
  item: string | undefined;
  /** Whether it is the line break of the format between two sections. */
  isBetween: boolean;
  /** Which stretch of lines of one item it is in, from 0, with the line break before the first. */
  section: number;
  /** What the layout or a style writes before the item's own text in it, and after it. */
  before: string;
  after: string;
  /** What the layout alone writes at its start. */
  layout: string;
  /** Whether it holds a part of the item's text, and not the layout's alone. */
  isOwn: boolean;
  /** Whether it is the item's title. */
  isTitle: boolean;
}

/** What goes between two lines of one block of Markdown, and the empty line in its place between two sections. */
const LINE_BREAK = /^(?: {2,}\n|\n \n) *$/;

/** More than one empty line, which a compile writes between two sections and not in one. */
const EMPTY_LINES = /^[ \t]*(?:\n[ \t]*){3,}$/;

/** The line ends of a line break, and those of more than one empty line. */
export const GAPS = { lineBreak: '\n', emptyLines: '\n\n\n' };

const LINE = /[^\n]+/g;

/** The marks of a heading, which say how deep its item is in the binder. */
export const HASHES = /^#+ +/;

/** A number of an item, such as `2.1`, which goes by its place. */
const NUMBER = /\d+(?:\.\d+)*/g;

/** A text with each number in it the same, as the number that a layout writes goes by the item's place. */
export const withoutNumbers = (text: string): string => text.replaceAll(NUMBER, '0');

/** Whether a line starts as a layout starts the lines of its items, whatever number the layout writes. */
export const startsAs = (words: string, layout: string): boolean =>
  withoutNumbers(words).startsWith(withoutNumbers(layout));

/** The lines of a text that have words, with each gap between two of them that says where a section ends. */
export function linesIn(text: string): FileLine[] {
  const lines: FileLine[] = [];
  for (const found of text.matchAll(LINE)) {
    const words = found[0].trim();
    if (words === '') {
      continue;
    }
    const start = found.index + found[0].indexOf(words);
    const end = lines.at(-1)?.end;
    const gap = end === undefined ? '' : text.slice(end, start);
    if (LINE_BREAK.test(gap) || EMPTY_LINES.test(gap)) {
      const ends = LINE_BREAK.test(gap) ? GAPS.lineBreak : GAPS.emptyLines;
      lines.push({ start: end!, end: start, words: ends, isBreak: true });
    }
    lines.push({ start, end: start + words.length, words, isBreak: false });
  }
  return lines;
}

/** Whether two places share a character. */
const touches = (one: BlockPlace, other: BlockPlace) =>
  one.start < other.end && other.start < one.end;

/** The lines of a compiled file, each with its item. */
export function placedLines({ text, marks }: BoundText): PlacedLine[] {
  const sections = marks.filter(ofKind('section')).toSorted((a, b) => a.start - b.start);
  const owns = marks
    .filter(
      (mark) =>
        mark.kind === 'source' ||
        mark.kind === 'field' ||
        mark.kind === 'note' ||
        (mark.kind === 'heading' && mark.part === 'title'),
    )
    .filter(({ start, end }) => start < end)
    .toSorted((a, b) => a.start - b.start);
  const layouts = marks.filter(ofKind('deferred')).filter(({ start, end }) => start < end);
  const lines: PlacedLine[] = [];
  let [section, own, number] = [0, 0, -1];
  const all = linesIn(text);
  const itemOf = (line: FileLine) => sections.find((each) => touches(each, line))?.item;
  for (const [at, line] of all.entries()) {
    while (section < sections.length && sections[section]!.end <= line.start) {
      section += 1;
    }
    while (own < owns.length && owns[own]!.end <= line.start) {
      own += 1;
    }
    const holder = sections[section];
    const inside = holder && touches(holder, line) ? holder.item : undefined;
    const [above, below] = line.isBreak ? [lines.at(-1)?.item, itemOf(all[at + 1]!)] : [];
    const isBetween = above !== undefined && below !== undefined && above !== below;
    const item = isBetween ? undefined : inside;
    const held: BlockPlace[] = [];
    for (let nth = own; nth < owns.length && owns[nth]!.start < line.end; nth += 1) {
      held.push(owns[nth]!);
    }
    const first = owns[own];
    const from = Math.max(line.start, Math.min(line.end, ...held.map(({ start }) => start)));
    const to = Math.min(line.end, Math.max(line.start, ...held.map(({ end }) => end)));
    const isOwn = held.length > 0;
    const last = lines.at(-1);
    number += last === undefined || last.item !== item ? 1 : 0;
    lines.push({
      ...line,
      item,
      isBetween,
      section: number,
      before: isOwn ? text.slice(line.start, from) : line.words,
      after: isOwn ? text.slice(to, line.end) : '',
      layout: line.isBreak
        ? ''
        : text.slice(
            line.start,
            layouts.findLast((each) => each.start <= line.start && each.end > line.start)?.end ??
              line.start,
          ),
      isOwn,
      isTitle: isOwn && first!.kind === 'heading',
    });
  }
  return lines;
}

/** The item's own text in a line, without what the layout or a style writes around it. */
export const ownText = ({ words, before, after }: PlacedLine): string =>
  words.slice(before.length, words.length - after.length);

/** What tells the lines of a section from those of the sections beside it. */
export type Telling = 'heading' | 'layout' | 'nothing';

/** What tells a section, by its first line. */
export function tellingOf(first: PlacedLine): Telling {
  if (first.isTitle || (first.isOwn && HASHES.test(first.words))) {
    return 'heading';
  }
  return first.layout.trim() === '' ? 'nothing' : 'layout';
}
