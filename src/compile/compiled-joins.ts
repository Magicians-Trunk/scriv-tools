/**
 * A compiled Markdown block that the format's own text divides, such as two sections of text
 * alone with a separator between them, as stretches. The compile's marks say where that text is.
 * Where the changed block still holds it, each stretch between pairs with the one that stands
 * there now, so that words put in beside a separator stay with the text that they are in.
 */
import type { RootContent } from 'mdast';
import { ofKind } from '../rtf/bound-marks.ts';
import type { FormatText } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import { blockPlace } from './compiled-changes.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { frontEnd, frontNow } from './front-back.ts';
import { metadataEnd, metadataPlace } from './metadata-place.ts';
import { HARD_BREAK, SINGLE_RETURN } from './section-layout.ts';
import { pointAt } from './block-places.ts';
import { titledPlaces } from '../markdown/filled-separators.ts';
import { compiledBlocks } from './styles-back.ts';
import type { StylesBack } from './styles-back.ts';

/** The top-level blocks of the compiled text, and of the changed file. */
export interface FileBlocks {
  was: RootContent[];
  now: RootContent[];
  /** Where each separator that the compile filled in for the section after it starts, in both. */
  filled: { was: ReadonlySet<number>; now: ReadonlySet<number> };
}

/** A separator as the compile wrote it between two sections. */
interface Separator {
  /** Its text, without the line breaks around it. */
  text: string;
  /** How many line breaks come before it, at the least. */
  breaks: number;
}

/** The spaces around a block in Markdown. */
const SPACES: ReadonlySet<string> = new Set([' ', '\t', '\n']);

/** How many line breaks end a text, with the spaces between them. */
function breaksEnding(text: string): number {
  let breaks = 0;
  for (let at = text.length - 1; at >= 0 && SPACES.has(text[at]!); at -= 1) {
    breaks += text[at] === '\n' ? 1 : 0;
  }
  return breaks;
}

/** The spaces around a block in Markdown, which leave out others, such as an ideographic one. */
const AROUND = /^[ \t\n]+|[ \t\n]+$/g;

/** The line breaks that start a text. */
const LINE_BREAKS = /^\n*/;

/**
 * The separators of a compiled text, each once: those that the format wrote in it, and those that
 * it can write, such as beside a new section where the compile wrote only one. One that the compile
 * filled in is none of them, since its text can be a person's own at another place.
 */
function separatorsIn({ text, marks }: BoundText, { separators }: StylesBack): Separator[] {
  const written = new Map<string, number>();
  const fixed = marks.filter(ofKind('format')).filter((mark) => isSeparator(mark) && !mark.filled);
  for (const { start, end } of fixed) {
    const said = text.slice(start, end);
    const own = said.trim();
    const breaks = breaksEnding(text.slice(0, start + said.indexOf(own)));
    if (own !== '') {
      written.set(own, Math.min(breaks, written.get(own) ?? breaks));
    }
  }
  for (const said of separators) {
    const own = said.trim();
    if (own !== '' && !written.has(own)) {
      written.set(own, LINE_BREAKS.exec(said)![0].length);
    }
  }
  return [...written].map(([own, breaks]) => ({ text: own, breaks }));
}

/** Whether the format's text is a separator. */
const isSeparator = ({ from }: FormatText) => from === 'separator';

/**
 * Where each copy of a separator in a block is: on lines of its own, below as many line breaks as
 * the compile writes before it. With fewer, such as a line right above `----`, Markdown reads
 * something else, and so does this.
 */
function copiesIn(text: string, { start, end }: BlockPlace, separator: Separator): BlockPlace[] {
  return copiesOf(text.slice(start, end), separator.text)
    .map((at) => ({ start: start + at, end: start + at + separator.text.length }))
    .filter((copy) => copy.end === text.length || text[copy.end] === '\n')
    .filter((copy) => {
      const before = text.slice(0, copy.start);
      return before.trim() === '' || breaksEnding(before) >= separator.breaks;
    });
}

/** A separator that the compile filled in for the section after it. */
interface FilledSeparator extends Separator {
  /** Where it is in the compiled text, without the line breaks around it. */
  place: BlockPlace;
  /** The line after it that is not empty. */
  next: string;
  /** The separator as the format has it. */
  typed: string;
}

/** The first line from a place in a text that is not empty. */
function lineFrom(text: string, at: number): string {
  const rest = text.slice(at).trimStart();
  const end = rest.indexOf('\n');
  return end < 0 ? rest : rest.slice(0, end);
}

/** The marks of the separators that the compile filled in, each with the item after it. */
const filledMarks = ({ marks }: BoundText) =>
  marks
    .filter(ofKind('format'))
    .flatMap(({ start, end, filled }) => (filled === undefined ? [] : [{ start, end, ...filled }]));

/** The separators that the compile filled in, in the order of the text. */
const filledIn = (compiled: BoundText): FilledSeparator[] =>
  filledMarks(compiled).map(({ start, end, typed }) => {
    const { text } = compiled;
    const own = text.slice(start, end).trim();
    const from = start + text.slice(start, end).indexOf(own);
    return {
      text: own,
      breaks: breaksEnding(text.slice(0, from)),
      place: { start: from, end: from + own.length },
      next: lineFrom(text, end),
      typed,
    };
  });

/** Whether a block holds its lines as they stand, so that no separator is in it. */
const keepsLines = ({ type }: RootContent) => type === 'code' || type === 'html' || type === 'yaml';

/**
 * Where a separator stands in a changed file with another title: the one that the line after it, which
 * changed too, holds now.
 */
const renamedIn = (markdown: string, { typed, next }: FilledSeparator): BlockPlace[] =>
  titledPlaces(markdown, typed, (title, end) => {
    const line = lineFrom(markdown, end);
    return line !== next && line.includes(title);
  });

/**
 * Where the separators that the compile filled in stand in the changed file. Text of a person can
 * read the same, so with more copies than separators, each is the copy before the line that came
 * after it, and else one of the last. One that a person changed with the title after it stands where
 * the format's separator holds that new title.
 */
function filledNow(
  markdown: string,
  filled: readonly FilledSeparator[],
  blocks: readonly RootContent[],
): BlockPlace[] {
  const kept = blocks.filter(keepsLines).map(blockPlace);
  const isKept = ({ start }: BlockPlace) =>
    kept.some((block) => block.start <= start && start < block.end);
  return [...Map.groupBy(filled, ({ text }) => text)].flatMap(([text, same]) => {
    const breaks = Math.min(...same.map((each) => each.breaks));
    const whole = { start: 0, end: markdown.length };
    const held = copiesIn(markdown, whole, { text, breaks });
    const renamed = same.slice(0, 1).flatMap((first) => renamedIn(markdown, first));
    const copies = (held.length > 0 ? held : renamed).filter((copy) => !isKept(copy));
    const free = new Set(copies);
    const placed = same.flatMap(({ next }) => {
      const copy = [...free].find(({ end }) => lineFrom(markdown, end) === next);
      return copy !== undefined && free.delete(copy) ? [copy] : [];
    });
    const missing = same.length - placed.length;
    return [...placed, ...[...free].slice(Math.max(0, free.size - missing))];
  });
}

/**
 * A compile with each separator that it filled in as the last compile wrote it before the same item,
 * where the changed file still holds that one. The next compile writes the new one.
 *
 * @param last - The last compile's output, with its marks.
 * @param compiled - The compile of the changed project.
 * @param markdown - The compiled file, as it is now.
 */
export function withLastSeparators(
  last: BoundText,
  compiled: BoundText,
  markdown: string,
): BoundText {
  const texts = new Map(
    filledMarks(last).map(({ start, end, before }) => [before, last.text.slice(start, end)]),
  );
  return compiled.edit(
    filledMarks(compiled).flatMap(({ start, end, before }) => {
      const text = texts.get(before);
      return text !== undefined && markdown.includes(text) ? [{ start, end, text }] : [];
    }),
  );
}

/**
 * A block with each separator in it as a block of its own. Markdown reads a separator with no
 * empty line beside it as a line of the paragraph or the list before it. Code keeps its lines.
 */
function dividedAt(
  node: RootContent,
  text: string,
  separators: readonly Separator[],
  filled: readonly BlockPlace[],
): RootContent[] {
  if (keepsLines(node)) {
    return [node];
  }
  const { start, end } = blockPlace(node);
  const lines = [
    ...separators.flatMap((separator) => copiesIn(text, { start, end }, separator)),
    ...filled.filter((place) => place.start >= start && place.end <= end),
  ];
  if (lines.length === 0) {
    return [node];
  }
  const edges = lines.flatMap((line) => [line.start, line.end]).toSorted((a, b) => a - b);
  return [start, ...edges]
    .map((from, at) => ({ from, to: edges[at] ?? end }))
    .flatMap(({ from, to }, at): RootContent[] => {
      const piece = text.slice(from, to);
      const own = piece.replace(AROUND, '');
      const lead = piece.indexOf(own);
      if (own === '') {
        return [];
      }
      const first = from + lead;
      const position = { start: pointAt(text, first), end: pointAt(text, first + own.length) };
      return [at === 0 ? { ...node, position } : { type: 'paragraph', children: [], position }];
    });
}

/** The front matter that starts a text, as a block. */
const frontBlock = (text: string, end: number): RootContent => ({
  type: 'yaml',
  value: text.slice(0, end),
  position: { start: pointAt(text, 0), end: pointAt(text, end) },
});

/** The blocks of a compiled text, from where they were read, and by which styles. */
interface WrittenBlocks {
  styles: StylesBack;
  first: number;
  blocks: RootContent[];
}

/** The blocks of each compiled text that a caller holds. A compiled text never changes. */
const written = new WeakMap<BoundText, WrittenBlocks>();

/** The blocks of a compiled text from `first`, read once for the changed files compared with it. */
function writtenBlocks(
  compiled: BoundText,
  styles: StylesBack,
  first: number,
  read: () => RootContent[],
): RootContent[] {
  const held = written.get(compiled);
  if (held?.styles === styles && held.first === first) {
    return held.blocks;
  }
  const blocks = read();
  written.set(compiled, { styles, first, blocks });
  return blocks;
}

/**
 * The blocks of a compiled file outside its metadata block, as it was and as it is now. A separator
 * that the format wrote between two sections is a block of its own in both. Text that a person put
 * above the metadata block comes first. Front matter that is an item's text is one block.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param markdown - The compiled file, as it is now.
 * @param styles - The format's styles that run back.
 */
export function fileBlocks(compiled: BoundText, markdown: string, styles: StylesBack): FileBlocks {
  const separators = separatorsIn(compiled, styles);
  const filled = filledIn(compiled);
  const wasPlaces = filled.map(({ place }) => place);
  const divided = (text: string, nodes: readonly RootContent[], places: readonly BlockPlace[]) =>
    nodes.flatMap((node) => dividedAt(node, text, separators, places));
  const wasFrom = (first: number) =>
    writtenBlocks(compiled, styles, first, () =>
      divided(compiled.text, compiledBlocks(compiled.text, styles, first), wasPlaces),
    );
  const blocksOf = (was: RootContent[], nodes: readonly RootContent[]): FileBlocks => {
    const places = filledNow(markdown, filled, nodes);
    return {
      was,
      now: divided(markdown, nodes, places),
      filled: { was: startsOf(wasPlaces), now: startsOf(places) },
    };
  };
  const front = frontEnd(compiled);
  const frontNowEnd = frontNow(compiled, markdown);
  if (front > 0 || frontNowEnd > 0) {
    const read = (text: string, end: number, own: RootContent[]) =>
      end === 0 ? own : [frontBlock(text, end), ...own];
    return blocksOf(
      read(compiled.text, front, wasFrom(front)),
      read(markdown, frontNowEnd, compiledBlocks(markdown, styles, frontNowEnd)),
    );
  }
  const place = metadataPlace(compiled, markdown) ?? { start: 0, end: 0 };
  return blocksOf(wasFrom(metadataEnd(compiled)), [
    ...compiledBlocks(markdown.slice(0, place.start), styles),
    ...compiledBlocks(markdown, styles, place.end),
  ]);
}

/** Where some places start. */
const startsOf = (places: readonly BlockPlace[]): ReadonlySet<number> =>
  new Set(places.map(({ start }) => start));

/**
 * Whether a block of a changed file is a separator that the format writes.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param block - The block's text.
 * @param styles - The format's styles that run back, with its separators.
 */
export const saysSeparator = (compiled: BoundText, block: string, styles: StylesBack): boolean =>
  separatorsIn(compiled, styles).some(({ text }) => text === block.trim());

/** A stretch of a block in the compiled text, and what stands there in the changed file. */
export interface PairedStretch {
  /** Where it is in the compiled text. */
  was: BlockPlace;
  /** Where it is in the changed file. */
  now: BlockPlace;
}

/** A single return between two sections, and one before a section that starts with a list. */
const RETURNS: ReadonlySet<string> = new Set([HARD_BREAK, `${HARD_BREAK}${SINGLE_RETURN}`]);

/**
 * Whether the format's text divides a block: it writes a character that shows, or the hard line
 * break of a single return. Empty lines divide blocks, not a block.
 */
export const divides = (text: string) => text.trim() !== '' || RETURNS.has(text);

/** Where each copy of a piece of text starts in a text. */
function copiesOf(text: string, piece: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + piece.length)) {
    found.push(at);
  }
  return found;
}

/**
 * The stretches of a block between the texts that the format wrote in it, each with what stands
 * there now. The whole block is one stretch where the format wrote none in it, or where the
 * changed block holds another number of copies of one of them.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param was - The block in the compiled text.
 * @param markdown - The compiled file, as it is now.
 * @param now - The block in it.
 */
export function stretchesBetween(
  compiled: BoundText,
  was: BlockPlace,
  markdown: string,
  now: BlockPlace,
): PairedStretch[] {
  const old = compiled.text.slice(was.start, was.end);
  const said = markdown.slice(now.start, now.end);
  const stretches: PairedStretch[] = [];
  let from = { was: was.start, now: now.start };
  const joins = marksOf(compiled)
    .of('format')
    .touching(was)
    .map(({ start, end }) => ({ start: Math.max(start, was.start), end: Math.min(end, was.end) }))
    .filter(({ start, end }) => start < end && divides(compiled.text.slice(start, end)))
    .toSorted((a, b) => a.start - b.start);
  for (const { start, end } of joins) {
    const text = compiled.text.slice(start, end);
    const copies = copiesOf(old, text);
    const held = copiesOf(said, text);
    const at = held[copies.indexOf(start - was.start)];
    if (copies.length !== held.length || at === undefined || now.start + at < from.now) {
      return [{ was, now }];
    }
    stretches.push({
      was: { start: from.was, end: start },
      now: { start: from.now, end: now.start + at },
    });
    from = { was: end, now: now.start + at + text.length };
  }
  return [
    ...stretches,
    { was: { start: from.was, end: was.end }, now: { start: from.now, end: now.end } },
  ];
}
