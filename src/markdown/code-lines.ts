/**
 * The lines of code that are one paragraph. A fence shows a line break in a paragraph as the end of
 * a line, as it shows the end of the paragraph. So the paragraphs that the Markdown came from say
 * which lines go together.
 */
import { alignParagraphs } from '../compare/align.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { holdsSomething } from './empty-sections.ts';
import type { Placed } from './markdown-held.ts';
import { wordsOf } from './markdown-pieces.ts';
import type { TextBlock } from './markdown-tree.ts';
import { keptBlock, LINE } from './paragraph-blocks.ts';
import type { StyleRoles } from './style-mapping.ts';

/** A line that the Markdown showed: a line of code, or a whole paragraph that is none. */
interface ShownLine {
  /** The place of its paragraph. */
  at: number;
  isCode: boolean;
  words: string;
}

const isCode = ({ shape }: TextBlock) => shape.kind === 'code';

const hasBreak = (block: TextBlock) => isCode(block) && block.atoms.some(({ line }) => line);

/** The lines that the Markdown showed of a paragraph. */
function linesOf(block: TextBlock, at: number): ShownLine[] {
  if (!hasBreak(block)) {
    return [{ at, isCode: isCode(block), words: wordsOf(block) }];
  }
  const lines: ShownLine[] = [{ at, isCode: true, words: '' }];
  for (const { line, value } of block.atoms) {
    if (line) {
      lines.push({ at, isCode: true, words: '' });
    } else {
      lines.at(-1)!.words += value;
    }
  }
  return lines;
}

/** What two lines must share to read the same: their words, and whether they are code. */
const keyOf = (line: { isCode: boolean; words: string }) => `${line.isCode} ${line.words}`;

/**
 * The place of the paragraph that each block was a line of. Between two that line up, as many lines
 * as there were are the same lines, whatever they say now.
 */
function placesOf(was: readonly ShownLine[], now: readonly ShownLine[]): Map<number, number> {
  const places = new Map<number, number>();
  let gone: number[] = [];
  let came: number[] = [];
  const settle = () => {
    if (gone.length === came.length) {
      came.forEach((block, step) => places.set(block, was[gone[step]!]!.at));
    }
    [gone, came] = [[], []];
  };
  const words = (lines: readonly ShownLine[]) => lines.map((line) => line.words);
  const key = { was: was.map(keyOf), now: now.map(keyOf) };
  for (const line of alignParagraphs(words(was), words(now), key)) {
    if (line.now === undefined) {
      gone.push(line.was!);
    } else if (line.was === undefined) {
      came.push(line.now);
    } else {
      settle();
      places.set(line.now, was[line.was]!.at);
    }
  }
  settle();
  return places;
}

/**
 * The blocks with the lines of each code paragraph that held a line break as one block again. A line
 * that came between two of them is in that paragraph too. A line of another fence is not.
 *
 * @param texts - The blocks, one for each line of code.
 * @param before - The paragraphs that the Markdown came from.
 * @param shownAt - The places of those that it showed.
 */
export function linesJoined(
  texts: Placed[],
  before: readonly WrittenParagraph[],
  shownAt: readonly number[],
  roles: StyleRoles,
): Placed[] {
  const shown = shownAt.map((at) => ({ at, block: keptBlock(before[at]!, roles) }));
  if (!shown.some(({ block }) => hasBreak(block))) {
    return texts;
  }
  const places = placesOf(
    shown.flatMap(({ at, block }) => linesOf(block, at)),
    texts.map(({ block }, at) => ({ at, isCode: isCode(block), words: wordsOf(block) })),
  );
  const lastOf = new Map([...places].map(([block, at]) => [at, block]));
  const joining: Placed[] = [];
  let open: number | undefined;
  for (const [at, placed] of texts.entries()) {
    const { block } = placed;
    const isNext = open !== undefined && at <= lastOf.get(open)!;
    if (isNext && isCode(block) && !block.fence) {
      const last = joining.at(-1)!;
      const atoms = [...last.block.atoms, LINE, ...block.atoms].filter(holdsSomething);
      joining[joining.length - 1] = { ...last, block: { ...last.block, atoms } };
    } else {
      joining.push(placed);
    }
    open = places.get(at) ?? open;
  }
  return joining;
}
