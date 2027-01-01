/**
 * Where the metadata block is in a compiled text, and in a changed file. A changed file can hold it
 * with other fences, or below text that a person put above it. Only a block that says a line or a
 * key of the one that the compile wrote is that block. Where none does, the file has lost it.
 */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { frontNow, metadataFencedEnd } from './front-back.ts';

/** The line that opens the block in Pandoc's syntax, and that closes it. */
const FENCE = '---';

/** The lines that close a block in Pandoc's syntax. */
const CLOSING_FENCES: readonly string[] = [FENCE, '...'];

/** A line that starts with a key and a colon. A key can be empty. A footnote's marker is none. */
const KEYED = /^(?!\[\^)((?:[^\s:#][^:]*)?):[ \t]*(.*)$/;

/** The spaces that end a line. Others, such as an ideographic one, are text. */
const SPACES_AFTER = /[ \t]+$/;

/** A line of a text, without the spaces that end it. */
export interface TextLine extends BlockPlace {
  text: string;
  /** Whether spaces end it, as they end a row that the compile writes another row after. */
  spaced: boolean;
}

/** The lines of a text, from `start` to `end`. */
export function linesOf(text: string, { start, end }: BlockPlace): TextLine[] {
  let at = start;
  return text
    .slice(start, end)
    .split('\n')
    .map((line) => {
      const said = line.replace(SPACES_AFTER, '');
      const spaced = said.length < line.length;
      const place = { start: at, end: at + said.length, text: said, spaced };
      at += line.length + 1;
      return place;
    });
}

/** Whether the compile wrote the block in Pandoc's syntax, between fences. */
export const isFenced = (compiled: BoundText) => compiled.text.startsWith(`${FENCE}\n`);

/** A key as the block's syntax writes it: Pandoc's in small letters, MultiMarkdown's as it is. */
export const keyAs = (key: string, fenced: boolean) => (fenced ? key.toLowerCase() : key);

/** A line's key and value, or none for a line with no key. */
export function keyedLine(line: string): { key: string; value: string } | undefined {
  const [, key, value] = KEYED.exec(line) ?? [];
  return key === undefined ? undefined : { key, value: value! };
}

/** Just past the end of the metadata block that the compile wrote, or 0 where it wrote none. */
export const metadataEnd = ({ marks }: BoundText): number =>
  marks.find(ofKind('metadata'))?.end ?? 0;

/** The lines between a block's fences, or all of them where it has none. */
export const innerLines = (lines: readonly TextLine[], fenced: boolean) =>
  fenced ? lines.slice(1, -1) : [...lines];

/** What tells the lines of the block that the compile wrote from any others. */
interface Known {
  fenced: boolean;
  lines: Set<string>;
  keys: Set<string>;
  values: Set<string>;
  /** How many runs of lines with an empty line between them the block has. */
  runs: number;
}

/** Reads what tells the block's lines. */
function knownOf(compiled: BoundText): Known {
  const fenced = isFenced(compiled);
  const lines = innerLines(
    linesOf(compiled.text, { start: 0, end: metadataEnd(compiled) }),
    fenced,
  );
  const pairs = lines.flatMap(({ text }) => keyedLine(text) ?? []);
  return {
    fenced,
    lines: new Set(lines.map(({ text }) => text).filter((text) => text !== '')),
    keys: new Set(pairs.map(({ key }) => keyAs(key, fenced))),
    values: new Set(pairs.map(({ value }) => value).filter((value) => value !== '')),
    runs: 1 + lines.filter(({ text }) => text === '').length,
  };
}

/** Whether a line says a line, a key or a value of the block that the compile wrote. */
function isKnown({ text }: TextLine, { fenced, lines, keys, values }: Known): boolean {
  const pair = keyedLine(text);
  return (
    lines.has(text) ||
    (pair !== undefined && (keys.has(keyAs(pair.key, fenced)) || values.has(pair.value)))
  );
}

/** A part of a text that can be the metadata block. */
interface Candidate extends BlockPlace {
  /** Whether it says enough of the block that the compile wrote to be it, where it stands. */
  tells: boolean;
}

/** The parts of a text between fences that can be the block. */
function fencedParts(lines: readonly TextLine[], known: Known): Candidate[] {
  const top = lines.findIndex(({ text }) => text !== '');
  const found: Candidate[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const length = lines.slice(at + 1).findIndex(({ text }) => CLOSING_FENCES.includes(text));
    const inner = lines.slice(at + 1, at + 1 + length);
    const gaps = inner.filter(({ text }) => text === '').length;
    if (lines[at]!.text !== FENCE || length < 0 || gaps >= known.runs) {
      continue;
    }
    const says = inner.some((each) => isKnown(each, known));
    const keyed = inner.every(({ text }) => keyedLine(text) !== undefined);
    if (says || keyed) {
      const start = lines[at]!.start;
      at += 1 + length;
      // At the top of a file, lines that each have a key are a block, whatever they say.
      found.push({ start, end: lines[at]!.end, tells: says || start === lines[top]!.start });
    }
  }
  return found;
}

/** The parts of a text with no fences that can be the block. `body` is the text below it. */
function plainParts(lines: readonly TextLine[], known: Known, body: string): Candidate[] {
  const blocks = new Set(body.split(/\n\s*\n/).map((block) => block.trim()));
  const top = lines.findIndex(({ text }) => text !== '');
  return lines.flatMap((line, at): Candidate[] => {
    if (line.text === '' || (at > 0 && lines[at - 1]!.text !== '')) {
      return [];
    }
    const gaps = lines.flatMap(({ text }, gap) => (gap > at && text === '' ? [gap] : []));
    const end = gaps[known.runs - 1] ?? lines.length;
    const inner = lines.slice(at, end).filter(({ text }) => text !== '');
    const found = inner.filter((each) => isKnown(each, known)).length;
    // Below other text, a paragraph can start with a key by chance, so more of them must tell.
    const enough = at === top && keyedLine(line.text) !== undefined ? 1 : known.lines.size / 2;
    const typed = blocks.has(inner.map(({ text }) => text).join('\n'));
    return found === 0
      ? []
      : [{ start: line.start, end: inner.at(-1)!.end, tells: found >= enough && !typed }];
  });
}

/**
 * Where a metadata block is that came at the top of a changed file, where the compile wrote none:
 * fences around metadata with a key, where the compile wrote no fences there, and no item's text
 * holds them.
 */
function cameAt(compiled: BoundText, markdown: string): BlockPlace | undefined {
  const place = { start: 0, end: metadataFencedEnd(markdown) };
  const keyed = innerLines(linesOf(markdown, place), true).some(
    ({ text }) => keyedLine(text) !== undefined,
  );
  const came = metadataFencedEnd(compiled.text) === 0 && frontNow(compiled, markdown) === 0;
  return place.end > 0 && keyed && came ? place : undefined;
}

/**
 * Where the metadata block is in a changed file. Where the compile wrote none, a block at the top
 * of the file in Pandoc's syntax, which no item's text holds, is one that came. None is the block
 * where the file has lost it, such as without its fences. The text below the block can hold parts that
 * read like one. So where the file holds no more such parts than that text did, none is the block.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param markdown - The compiled file, as it is now.
 */
export function metadataPlace(compiled: BoundText, markdown: string): BlockPlace | undefined {
  const end = metadataEnd(compiled);
  if (end === 0) {
    return cameAt(compiled, markdown);
  }
  if (`${markdown}\n`.startsWith(`${compiled.text.slice(0, end)}\n`)) {
    return { start: 0, end };
  }
  const known = knownOf(compiled);
  const body = compiled.text.slice(end);
  const partsOf = (text: string) => {
    const lines = linesOf(text, { start: 0, end: text.length });
    return known.fenced ? fencedParts(lines, known) : plainParts(lines, known, body);
  };
  const parts = partsOf(markdown);
  const place = parts.find(({ tells }) => tells);
  return place !== undefined && parts.length > partsOf(body).length
    ? { start: place.start, end: place.end }
    : undefined;
}

/** The first line of a text that holds words, from `start` on. */
const firstWords = (text: string, start: number) =>
  linesOf(text, { start, end: text.length }).find((line) => line.text !== '');

/**
 * Whether the metadata block went from a changed file whole: the file starts with the first line
 * that the compile wrote below the block.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param markdown - The compiled file, as it is now.
 */
export function wentWhole(compiled: BoundText, markdown: string): boolean {
  const below = firstWords(compiled.text, metadataEnd(compiled));
  return below !== undefined && firstWords(markdown, 0)?.text === below.text;
}
