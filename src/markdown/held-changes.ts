/**
 * What changed in a file that the project compiles, for a second ingest. The compile writes some
 * Markdown in a form of its own, such as a table's rule or the mark of italic text. So each
 * top-level block of the file is compared with the block of the compiled file by what both come in
 * as. A block that comes in the same has not changed, whatever its form. The uncompile then gets the
 * compiled file with only the changed blocks in it.
 */
import { bestPairs } from '../compare/align.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { sectionCuts } from '../compile/file-sections.ts';
import type { SectionCut } from '../compile/file-sections.ts';
import { startsInFile } from '../compile/list-sections.ts';
import { PARTED_BREAK } from '../compile/section-breaks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { formsOf, sameForm, withLooksByLine } from './block-forms.ts';
import { withPlaceholders } from './filled-forms.ts';
import { withEmptyLines } from './html-ends.ts';
import type { HtmlEnd } from './html-ends.ts';
import { compiledForms, endsOf, withHtmlJoined, withQuotesJoined } from './held-lines.ts';
import { compiledWords } from './block-words.ts';
import { withValues } from './filled-text.ts';
import type { Form } from './block-forms.ts';
import type { HeldReading } from './block-words.ts';
import { alignedNotes, marksInFront } from './held-notes.ts';
import { frontMatter } from './front-matter.ts';
import { patched } from './patched-block.ts';
import { besideLayout, closesGap, GAP, isClosed } from './closed-gaps.ts';
import type { Pieces } from './closed-gaps.ts';
import type { PatchedBlock } from './patched-block.ts';

/** What a second ingest takes of a file. */
export interface HeldChange {
  /** The compiled file with the changed blocks of the file in it. The compiled file, with none. */
  text: string;
  /** The file's front matter where it changed, `''` where the file has none now. */
  front?: string;
  /**
   * The marks of the file's footnotes that its front matter adds. Front matter holds no footnote, so
   * it then stays as the project has it.
   */
  frontMarks?: string[];
  /** How many quotes of the file the compile writes in one with the quote before them. */
  quotes?: number;
  /**
   * The first line of a block that the changes put beside text that the project would join it to. The
   * changes then stay out of `text`.
   */
  joined?: string;
  /**
   * Each footnote that the file adds, as the file has it. A footnote can't map back to an item, so
   * the file's changes then stay out of `text`.
   */
  newNotes?: string[];
}

/** The blocks that stay the same, as pairs of places in both lists, in order. */
function unchanged(was: readonly Form[], now: readonly Form[]): [number, number][] {
  const shortest = Math.min(was.length, now.length);
  let start = 0;
  while (start < shortest && sameForm(was[start]!, now[start]!)) {
    start += 1;
  }
  let end = 0;
  while (end < shortest - start && sameForm(was.at(-1 - end)!, now.at(-1 - end)!)) {
    end += 1;
  }
  const between = bestPairs(was.length - start - end, now.length - start - end, (i, j) =>
    sameForm(was[start + i]!, now[start + j]!) ? 1 : undefined,
  );
  return [
    ...Array.from({ length: start }, (_, at): [number, number] => [at, at]),
    ...between.map(([i, j]): [number, number] => [start + i, start + j]),
    ...Array.from({ length: end }, (_, at): [number, number] => [
      was.length - end + at,
      now.length - end + at,
    ]),
  ];
}

/** How many blocks of each text stand before a break between two sections. */
interface BlockCut {
  was: number;
  now: number;
}

/** The blocks that stay the same, where no block of one section is a block of another. */
function unchangedIn(
  was: readonly Form[],
  now: readonly Form[],
  cuts: readonly BlockCut[],
): [number, number][] {
  return [...cuts, { was: was.length, now: now.length }].flatMap((end, at) => {
    const start = cuts[at - 1] ?? { was: 0, now: 0 };
    return unchanged(was.slice(start.was, end.was), now.slice(start.now, end.now)).map(
      ([i, j]): [number, number] => [i + start.was, j + start.now],
    );
  });
}

/** The breaks between sections, each by the blocks before it in both texts. */
const blockCuts = (
  was: readonly Form[],
  now: readonly Form[],
  cuts: readonly SectionCut[],
): BlockCut[] =>
  cuts.map((cut) => ({
    was: was.filter(({ start }) => start < cut.was).length,
    now: now.filter(({ start }) => start < cut.now).length,
  }));

/** The quote's mark alone on a line, which the compile can write at the end of a quote. */
const QUOTE_END = /\n> *$/;

/** The block of the compiled file whose place a changed block takes, where it takes one. */
function tookFrom(
  was: readonly Form[],
  now: readonly Form[],
  pairs: readonly [number, number][],
  at: number,
): Form | undefined {
  const [i, j] = pairs.findLast(([, held]) => held < at) ?? [-1, -1];
  const [next] = pairs.find(([, held]) => held > at) ?? [was.length];
  const place = i + at - j;
  return place < next ? was[place] : undefined;
}

/** Whether a text holds each of the blocks, in order, with a number of others between them. */
function holdsForms(forms: readonly Form[], taken: readonly Form[], others: number): boolean {
  let at = 0;
  for (const form of forms) {
    if (at < taken.length && sameForm(form, taken[at]!)) {
      at += 1;
    }
  }
  return at === taken.length && forms.length === taken.length + others;
}

/** Where a block stands in the file, and whether it is a line of a paragraph. */
type FormPlace = Pick<Form, 'start' | 'end' | 'isLine' | 'indent'>;

/** A text as the compile writes it, and the same with each placeholder as the file has it. */
type BothTexts = PatchedBlock;

/** A block that `withChanges` wrote, and the one that it writes after it. */
interface WrittenPair {
  /** The place in the compiled file of the block above, or that it took, if any. */
  before: number | undefined;
  /** The place in the compiled file of the block below, or that it takes, if any. */
  at: number | undefined;
  /** The place in the compiled file where the block below goes. */
  place: number;
  /** What the file has between the two. */
  between: string;
  /** Whether each is a line of a paragraph. */
  areLines: boolean;
  /** Whether the block above is HTML that ends at the empty line below it, and ended later before. */
  isCut: boolean;
  /** Whether the block above is a list in the place of a block of another kind. */
  isNewList: boolean;
}

/** Whether a list is one of numbers, by its first mark as the compile writes it. None for other text. */
const isNumbered = ({ inMarks }: Form): boolean | undefined =>
  inMarks === undefined ? undefined : /^\s*\d/.test(inMarks);

/** What stands between two blocks that `withChanges` writes. */
function gapOf(
  compiled: string,
  was: readonly Form[],
  { before, at, place, between, areLines, isCut, isNewList }: WrittenPair,
  keepsReturns: boolean,
): string {
  const gapAfter = (index: number) => compiled.slice(was[index]!.end, was[index + 1]?.start);
  const isBeside = /^\s+$/.test(between);
  const isCame = at === undefined || before === undefined;
  // The gap after a list, a quote or code can be one line end, which ends no paragraph.
  const isKept = isCame ? isBeside : at === before + 1;
  const goes = areLines && !isCame && isKept && isClosed(gapAfter(before), between);
  if ((isCut || goes || (isNewList && isKept)) && isBeside) {
    return between;
  }
  if (areLines && !keepsReturns && (isCame || !isKept)) {
    // An empty line stands beside a line only where the compile has one at that place.
    const above = Math.min(Math.max(place - 1, 0), was.length - 2);
    if (was.length < 2 || !gapAfter(above).includes(GAP)) {
      return '\n';
    }
  }
  if (isCame && between.includes(PARTED_BREAK)) {
    return between;
  }
  if (isCame) {
    // Beside a block that came stand the empty lines that the file has there.
    return isBeside ? between : GAP;
  }
  // A block of another kind in the place of a line stands as far apart as the file has it.
  if (isKept && isBeside && !areLines && was[before]!.isLine && was[at]!.isLine) {
    return between;
  }
  if (!isKept && between.includes(PARTED_BREAK)) {
    return between;
  }
  const own = gapAfter(before);
  return isKept || own.includes(GAP) ? own : GAP;
}

/**
 * Whether a block is HTML of the compiled file with its end gone. An empty line that came in the HTML
 * makes the lines after it a block of their own.
 *
 * @param block - The block of the file.
 * @param gone - The blocks of the compiled file that the file does not have as they were.
 */
function isCutHtml(block: Form, gone: readonly Form[]): boolean {
  if (!block.isHtml) {
    return false;
  }
  const lines = block.own.split('\n');
  return gone.some(({ isHtml, own }) => {
    const old = own.split('\n');
    return isHtml && old.at(-1) !== lines.at(-1) && lines.some((line) => old.includes(line));
  });
}

/**
 * The compiled file with the changed blocks of the file in it. Between two blocks stands what the
 * compile wrote there, where it wrote both or where a block takes another's place. Beside a block
 * that came stands what the file has there, and so does it below a list in the place of other text.
 */
function withChanges(
  compiled: string,
  file: string,
  {
    was,
    now,
    pairs,
    cuts,
    patches,
    keepsReturns,
  }: Pieces & {
    cuts: readonly BlockCut[];
    /** Whether a block that takes another's place is written as that one, with its words changed. */
    patches: boolean;
  },
): BothTexts {
  const stays = new Map(pairs);
  // A run of changed blocks ends at a block that stays, or at a break between two sections.
  const ends = [
    ...pairs,
    ...cuts.flatMap((cut) => (stays.get(cut.was) === cut.now ? [] : [[cut.was, cut.now] as const])),
  ].toSorted(([a, b], [c, d]) => a - c || b - d);
  ends.push([was.length, now.length]);
  const top = compiled.slice(0, was[0]?.start ?? compiled.length);
  const text: BothTexts = { compiled: top, written: top };
  let [i, j] = [0, 0];
  /** The place in the compiled file of the block written last, or that it took, if any. */
  let before: number | undefined;
  /** Where the block written last ends in the file, and whether it is a line of a paragraph. */
  let ended = 0;
  let [wasLine, wasCut, wasNewList] = [false, false, false];
  const write = (
    block: BothTexts,
    at: number | undefined,
    { start, end, isLine, indent }: FormPlace,
    place: number,
    isCut = false,
    isNewList = false,
  ) => {
    const between = file.slice(ended, start - indent);
    const areLines = wasLine && isLine;
    const pair = { before, at, place, between, areLines, isCut: wasCut, isNewList: wasNewList };
    const gap = text.compiled === top ? '' : gapOf(compiled, was, pair, keepsReturns);
    text.compiled += gap + block.compiled;
    text.written += gap + block.written;
    before = at;
    ended = end;
    [wasLine, wasCut, wasNewList] = [isLine, isCut, isNewList];
  };
  for (const [i2, j2] of ends) {
    const went = i2 - i;
    const came = now.slice(j, j2);
    const gone = was.slice(i, i2);
    for (const [at, form] of came.entries()) {
      const { own, inMarks = own } = form;
      const took = at < went ? was[i + at]! : undefined;
      const old = took && compiled.slice(took.start, took.end);
      const closes = old && QUOTE_END.exec(old)?.[0];
      const close = closes && own.startsWith('>') ? closes : '';
      const block =
        // The project holds raw markup as the file has it, and not in a form of the compile.
        old !== undefined && patches && took?.apart !== true
          ? patched(old, took?.inMarks === undefined ? own : inMarks, took?.filled?.text)
          : {
              compiled: withValues(own, took?.filled?.text ?? []) + close,
              written: own + close,
            };
      const isNewList =
        took !== undefined && form.inMarks !== undefined && isNumbered(took) !== isNumbered(form);
      write(block, took ? i + at : undefined, form, i + at, isCutHtml(form, gone), isNewList);
    }
    if (stays.get(i2) !== j2) {
      [i, j] = [i2, j2];
      continue;
    }
    const { filled, start, end } = was[i2]!;
    const same = compiled.slice(start, end);
    const place = now[j2]!;
    const written = filled ? file.slice(place.start, place.end) : same;
    write({ compiled: same, written }, i2, place, i2);
    [i, j] = [i2 + 1, j2 + 1];
  }
  const last = was.at(-1);
  const rest = last === undefined ? '' : compiled.slice(last.end);
  return { compiled: text.compiled + rest, written: text.written + rest };
}

/** A text's front matter, with no line end after it. */
export const frontOf = (text: string) => text.slice(0, frontMatter(text).end).trimEnd();

/**
 * The block of the file that the project can't keep apart from the text beside it, or the text of a
 * layout that the file puts right beside an item's.
 */
function joinedIn(
  texts: { compiled: string; file: string },
  pieces: Pieces,
  written: readonly Form[],
  isLayouts: (place: BlockPlace) => boolean,
): Form | undefined {
  const { was, now, pairs } = pieces;
  const same = new Set(pairs.map(([, at]) => at));
  return (
    now.find(
      (block, at) =>
        block.apart && !block.isChecked && !same.has(at) && !tookFrom(was, now, pairs, at)?.apart,
    ) ??
    besideLayout(texts, pieces, isLayouts) ??
    // HTML goes on over the lines right below it, so it can hold that text.
    written.find(
      (block) =>
        isLayouts(block) &&
        now.some(
          ({ isHtml, own }, at) => isHtml && !same.has(at) && own.endsWith(`\n${block.own}`),
        ),
    )
  );
}

/**
 * What a second ingest takes of a file that the project compiles.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param compiled - The text that the project compiles to the file now.
 * @param markdown - The file's text, as `readMarkdown` gives it.
 * @param isLayouts - Whether a part of the compiled file is text of a section layout alone. Such text
 *   that the file does not hold is no change, and stays in `text`.
 * @param asWritten - The compiled file with each placeholder as the project has it.
 * @param ends - Where HTML ends in the compiled file with no empty line, as `htmlEnds` gives it.
 * @param marked - The compiled file with its marks, whose sections can stand apart.
 * @throws Error What stops the read of the file's Markdown, with the file's path.
 */
export function heldChange(
  held: HeldReading,
  file: string,
  compiled: string,
  markdown: string,
  isLayouts: (place: BlockPlace) => boolean = () => false,
  asWritten = compiled,
  ends: readonly HtmlEnd[] = [],
  marked = BoundText.of(compiled),
): HeldChange {
  if (compiled === markdown) {
    return { text: compiled };
  }
  const lined = withLooksByLine(held, file, markdown);
  const places = endsOf(held, file, compiled, lined, ends);
  const parted = withEmptyLines(compiled, places).text;
  const notes = alignedNotes(file, parted, asWritten, lined, (words) =>
    compiledWords(held.reading, words),
  );
  const { text } = notes;
  const read = formsOf(held, file, text, false, startsInFile(marked, text));
  const blocks = compiledForms(held, file, compiled, places);
  const lines = read && blocks && withHtmlJoined(read, blocks);
  const { scripts, spaces } = held.writing;
  // The compile of rich text writes the mark on the empty lines between two quotes.
  const now = lines && (scripts && spaces ? withQuotesJoined(lines, blocks) : lines);
  const frontNow = frontOf(text);
  const isFront = [compiled, asWritten].some((each) => frontOf(each) === frontNow);
  const frontMarks = marksInFront(file, markdown, frontOf(asWritten));
  const front = {
    ...(isFront || frontMarks.length > 0 ? {} : { front: frontNow }),
    ...(frontMarks.length === 0 ? {} : { frontMarks }),
  };
  if (!blocks || !now) {
    const own = compiled.slice(0, frontMatter(compiled).end);
    return { text: own + text.slice(frontMatter(text).end), ...front };
  }
  const quotes = lines.length - now.length;
  const said = { ...front, ...(quotes === 0 ? {} : { quotes }) };
  const written =
    asWritten === compiled
      ? blocks
      : withPlaceholders(blocks, compiled, formsOf(held, file, asWritten, true), asWritten);
  const apart = sectionCuts(marked, text);
  const all = unchangedIn(written, now, blockCuts(written, now, apart));
  const stays = new Set(all.map(([at]) => at));
  const was = written.filter((block, at) => stays.has(at) || !isLayouts(block));
  const cuts = blockCuts(was, now, apart);
  const pairs = unchangedIn(was, now, cuts);
  const same = new Set(pairs.map(([, at]) => at));
  const pieces = { was, now, pairs, cuts, keepsReturns: held.writing.keepsReturns };
  const changed = () => {
    const patch = withChanges(compiled, text, { ...pieces, patches: true });
    const forms = formsOf(held, file, patch.written, false);
    const fits = forms !== undefined && holdsForms(forms, now, written.length - was.length);
    return notes.withNotes(
      (fits ? patch : withChanges(compiled, text, { ...pieces, patches: false })).compiled,
    );
  };
  const newNotes = notes.fresh.map(({ markdown: note }) => note);
  if (newNotes.length > 0) {
    return { text: compiled, ...said, newNotes };
  }
  const joined = joinedIn({ compiled, file: text }, pieces, written, isLayouts);
  if (joined) {
    const [line] = joined.markdown.split('\n');
    const { front: _, ...marks } = said;
    return { text: compiled, ...marks, joined: line! };
  }
  const isSame =
    pairs.length === was.length &&
    now.length === same.size &&
    !closesGap({ compiled, file: text }, pieces);
  return {
    text: isSame ? notes.withNotes(compiled) : changed(),
    ...said,
  };
}
