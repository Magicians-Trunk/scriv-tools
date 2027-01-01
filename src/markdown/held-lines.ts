/**
 * What the lines of a file and of its compile are, in a format that writes each paragraph on its own
 * line. Such a compile has no empty line where Markdown needs one to end HTML, or to tell two
 * paragraphs apart.
 */
import { formOfParts, formsOf } from './block-forms.ts';
import type { Form } from './block-forms.ts';
import type { HeldReading } from './block-words.ts';
import { withEmptyLines } from './html-ends.ts';
import type { HtmlEnd } from './html-ends.ts';

/** Whether some lines are the last ones of a text before a place. */
const endsWithLines = (text: string, end: number, lines: string) =>
  `\n${text.slice(0, end)}`.endsWith(`\n${lines}`);

/** Whether some lines are the first ones of a text after the line end at a place. */
const startsWithLines = (text: string, end: number, lines: string) =>
  `${text.slice(end + 1)}\n`.startsWith(`${lines}\n`);

/** Whether a block of the file goes on past a place, by the line on each side of the place. */
function goesPast(compiled: string, end: number, block: string): boolean {
  const above = compiled.slice(compiled.lastIndexOf('\n', end - 1) + 1, end);
  const [below] = compiled.slice(end + 1).split('\n', 1);
  const lines = block.split('\n');
  return lines.slice(0, -1).includes(above) || lines.slice(1).includes(below!);
}

/**
 * Whether raw markup that ends at a place in the compiled file ends there in the file too. The file
 * can have the lines after it in the same block, as Markdown reads the compiled file.
 */
function endsInFile(
  compiled: string,
  { end, isHtml, isByFile, isStart }: HtmlEnd,
  text: string,
  now: readonly Form[],
): boolean {
  const own = now.filter((form) => form.isHtml === isHtml);
  return (
    own.some((form) => endsWithLines(compiled, end, form.own)) ||
    (isStart && own.some((form) => startsWithLines(compiled, end, form.own))) ||
    (!isByFile && !own.some((form) => goesPast(compiled, end, text.slice(form.start, form.end))))
  );
}

/**
 * Where raw markup ends in the compiled file and in the file, with no empty line in the compiled one.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param compiled - The compiled file.
 * @param text - The file's text.
 * @param ends - Each place where it can end, as `htmlEnds` gives it.
 */
export function endsOf(
  held: HeldReading,
  file: string,
  compiled: string,
  text: string,
  ends: readonly HtmlEnd[],
): number[] {
  const now = ends.length === 0 ? [] : (formsOf(held, file, text, false) ?? []);
  return ends.filter((each) => endsInFile(compiled, each, text, now)).map(({ end }) => end);
}

/**
 * The blocks of the compiled file, where the HTML that ends at `ends` stands apart from the text after
 * it.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param compiled - The compiled file.
 * @param places - Where raw markup ends in it and in the file, with no empty line, as `endsOf` gives.
 */
export function compiledForms(
  held: HeldReading,
  file: string,
  compiled: string,
  places: readonly number[],
): Form[] | undefined {
  if (places.length === 0) {
    return formsOf(held, file, compiled, true);
  }
  const { text, placeOf } = withEmptyLines(compiled, places);
  return formsOf(held, file, text, true)?.map((form) => ({
    ...form,
    start: placeOf(form.start),
    end: placeOf(form.end),
  }));
}

/**
 * The blocks of the file, where HTML with an empty line in it is one block if the compile writes it
 * with none. The compile writes two blocks of HTML beside each other as it writes one.
 */
export function withHtmlJoined(now: readonly Form[], blocks: readonly Form[]): Form[] {
  const html = new Map(blocks.filter(({ isHtml }) => isHtml).map((form) => [form.own, form]));
  const joined: Form[] = [];
  for (let at = 0; at < now.length; at += 1) {
    const first = now[at]!;
    const past = now.findIndex((form, index) => index > at && !form.isHtml);
    const run = first.isHtml ? now.slice(at, past < 0 ? undefined : past) : [first];
    let count = run.length;
    const textOf = () =>
      run
        .slice(0, count)
        .map(({ own }) => own)
        .join('\n');
    while (count > 1 && !html.has(textOf())) {
      count -= 1;
    }
    joined.push(
      count === 1
        ? first
        : { ...html.get(textOf())!, start: first.start, end: run[count - 1]!.end },
    );
    at += count - 1;
  }
  return joined;
}

/**
 * The blocks of the file, where quotes in a row are one block if the compile writes them as one quote.
 * Markdown needs an empty line with no mark to tell two quotes apart, and the compile writes the mark.
 */
export function withQuotesJoined(now: readonly Form[], blocks: readonly Form[]): Form[] {
  const quotes = new Map(blocks.filter(({ isQuote }) => isQuote).map((each) => [each.form, each]));
  const joined: Form[] = [];
  for (let at = 0; at < now.length; at += 1) {
    const first = now[at]!;
    const past = now.findIndex((form, index) => index > at && !form.isQuote);
    const run = first.isQuote ? now.slice(at, past < 0 ? undefined : past) : [first];
    const count = run.findLastIndex(
      (_, last) => last > 0 && quotes.has(formOfRun(run.slice(0, last + 1))),
    );
    joined.push(
      count < 0
        ? first
        : {
            ...quotes.get(formOfRun(run.slice(0, count + 1)))!,
            start: first.start,
            end: run[count]!.end,
          },
    );
    at += Math.max(count, 0);
  }
  return joined;
}

/** The form of blocks in a row as one block. */
const formOfRun = (run: readonly Form[]) => formOfParts(run.flatMap(({ parts }) => parts));

/** Some empty lines of a file, by what they stand beside. */
export interface EmptyLines {
  /** How many stand between two paragraphs. */
  paragraphs: number;
  /** How many stand beside HTML. */
  html: number;
  /** How many stand beside a table, a list or a quote that is raw markup. */
  raw: number;
}

/** The empty lines at one place of a text, by what they stand beside. */
interface EmptyPlace {
  kind: keyof EmptyLines;
  count: number;
  /** The line after them, from 1. */
  line: number;
}

/** The empty lines between the blocks of a text that are each a line, place by place. */
function emptyPlacesIn(
  held: HeldReading,
  file: string,
  text: string,
  isCompiled: boolean,
): EmptyPlace[] {
  const forms = formsOf(held, file, text, isCompiled) ?? [];
  const places: EmptyPlace[] = [];
  for (const [at, { start, isLine, isHtml, isRaw, isQuote }] of forms.entries()) {
    const above = forms[at - 1];
    // The compile writes a paragraph right below a quote too.
    const areLines = (above?.isLine === true || above?.isQuote === true) && isLine;
    if (above !== undefined && (areLines || (above.isRaw && (isRaw || isLine || isQuote)))) {
      const kind = areLines ? 'paragraphs' : 'raw';
      places.push({
        kind: above.isHtml || isHtml ? 'html' : kind,
        count: text.slice(above.end, start).split('\n').length - 2,
        line: text.slice(0, start).split('\n').length,
      });
    }
  }
  return places;
}

/** How many empty lines the places of a text have, by what they stand beside. */
function countOf(places: readonly EmptyPlace[]): EmptyLines {
  const count: EmptyLines = { paragraphs: 0, html: 0, raw: 0 };
  for (const place of places) {
    count[place.kind] += place.count;
  }
  return count;
}

/**
 * The lines of a file that follow the empty lines that `emptyLinesLeft` counts.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param text - The file's text.
 * @param left - The empty lines that the project does not keep.
 */
export const linesAfterEmpty = (
  held: HeldReading,
  file: string,
  text: string,
  left: EmptyLines,
): number[] =>
  Object.values(left).some((count) => count > 0)
    ? emptyPlacesIn(held, file, text, false)
        .filter(({ kind, count }) => count > 0 && left[kind] > 0)
        .map(({ line }) => line)
    : [];

/**
 * How many empty lines a file has that the project does not keep. A format that writes each paragraph
 * on its own line writes none between two, and Markdown needs one to tell them apart.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param taken - The compiled file with the file's changes in it.
 * @param markdown - The file's text.
 */
export function emptyLinesLeft(
  held: HeldReading,
  file: string,
  taken: string,
  markdown: string,
): EmptyLines {
  const { ownLines, rawLines, keepsReturns } = held.writing;
  const isInLines = ownLines(undefined) || rawLines(held.reading.rawStyle);
  if (!isInLines || keepsReturns || taken === markdown) {
    return { paragraphs: 0, html: 0, raw: 0 };
  }
  const now = countOf(emptyPlacesIn(held, file, markdown, false));
  const kept = countOf(emptyPlacesIn(held, file, taken, true));
  return {
    paragraphs: Math.max(now.paragraphs - kept.paragraphs, 0),
    html: Math.max(now.html - kept.html, 0),
    raw: Math.max(now.raw - kept.raw, 0),
  };
}
