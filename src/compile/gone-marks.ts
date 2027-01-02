/**
 * The text that the format writes around the items, and that a file has no more: text of a section layout,
 * or a separator. No item holds it, so the next compile writes it again.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { CompiledPart } from './compiled-changes.ts';
import type { AlignedFile } from './file-sections.ts';
import { isMark } from './mark-runs.ts';
import type { PlacedLine } from './placed-lines.ts';

/** Text of the format that a file has no more. */
export interface GoneMark {
  /** The text, as the compile writes it. */
  words: string;
  /** The items beside it, by their binder IDs. */
  items: string[];
  /** What writes it. */
  part: Extract<CompiledPart, { kind: 'layout' }>;
}

/** A line in the section of an item. */
type ItemLine = PlacedLine & { item: string };

const isItem = (line: PlacedLine): line is ItemLine => line.item !== undefined;

/** What the layout writes after an item's own text in a line, without the marks of a style there. */
function layoutAfter(compiled: BoundText, { after, end }: PlacedLine): string {
  const from = end - after.length;
  const [mark] = marksOf(compiled).of('deferred').touching({ start: from, end });
  return mark === undefined ? '' : compiled.text.slice(Math.max(from, mark.start), end);
}

/** A file with text of its layouts again, and that text. */
interface WithEnds {
  text: string;
  gone: GoneMark[];
}

/**
 * A file with what a layout writes after the text of an item on the same line again, where that alone went
 * from the line.
 *
 * @param compiled - The compile, with its marks.
 * @param text - The file.
 * @param aligned - The lines of the two.
 */
export function withLayoutEnds(
  compiled: BoundText,
  text: string,
  { was, now, steps }: AlignedFile,
): WithEnds {
  const gone: GoneMark[] = [];
  let [written, from] = ['', 0];
  const lines = steps.flatMap((step) =>
    step.kind === 'gone' && was[step.was]!.isOwn ? [was[step.was]!] : [],
  );
  for (const step of steps) {
    const line = step.kind === 'came' ? now[step.now]! : undefined;
    const at = lines.findIndex((each) => {
      const after = layoutAfter(compiled, each);
      return after.trim() !== '' && each.words.slice(0, -after.length) === line?.words;
    });
    if (line !== undefined && at >= 0) {
      const [own] = lines.splice(at, 1);
      const after = layoutAfter(compiled, own!);
      const item = own!.item!;
      written += text.slice(from, line.end) + after;
      from = line.end;
      gone.push({ words: after.trim(), items: [item], part: { kind: 'layout', item } });
    }
  }
  return { text: written + text.slice(from), gone };
}

/**
 * The text of the format that a file has no more, in order. Text beside an item that went goes with the item.
 *
 * @param compiled - The compile, with its marks.
 * @param aligned - The lines of the compile and of the file.
 */
export function goneMarks(compiled: BoundText, { was, steps }: AlignedFile): GoneMark[] {
  const there = new Set(
    steps.flatMap((step) =>
      (step.kind === 'same' || step.kind === 'changed') && !was[step.was]!.isBreak
        ? [was[step.was]!.section]
        : [],
    ),
  );
  /** The sections that a line of the compile stands in or between, where the file has each of them. */
  const besideOf = (at: number): ItemLine[] => {
    const line = was[at]!;
    const sections = isItem(line)
      ? [line]
      : [was.slice(0, at).findLast(isItem), was.slice(at).find(isItem)];
    const beside = sections.filter((each) => each !== undefined);
    return beside.every(({ section }) => there.has(section)) ? beside : [];
  };
  return steps.flatMap((step): GoneMark[] => {
    if (step.kind !== 'gone' || !isMark(compiled, was[step.was]!)) {
      return [];
    }
    const line = was[step.was]!;
    const items = [...new Set(besideOf(step.was).map(({ item }) => item))];
    const [written] = marksOf(compiled).of('format').touching(line);
    const by = line.item === undefined && written ? { from: written.from } : {};
    return items.length === 0
      ? []
      : [{ words: line.words, items, part: { kind: 'layout', ...by } }];
  });
}
