/** The lines of a file that are text of an item in the Trash, where they came in the text of another item. */
import type { AlignedFile } from '../compile/file-sections.ts';
import { startsWithMark } from '../compile/mark-runs.ts';
import { startsAs } from '../compile/placed-lines.ts';
import { goneWords, isFrom } from '../compile/gone-words.ts';
import type { HeldReading } from './block-words.ts';
import type { AllTaken } from './left-out-compile.ts';
import { worded } from './left-out-parts.ts';
import type { LeftOutItem } from './left-out-parts.ts';
import { heldBlocks } from './trashed-words.ts';
import type { HeldBlock } from './trashed-words.ts';

/**
 * The lines that came in the text of an item, and whose block an item in the Trash holds, each with that
 * item. A line that moved from another place of the file is none of them.
 */
export function trashedLines(
  held: HeldReading,
  name: string,
  text: string,
  aligned: AlignedFile,
  items: readonly LeftOutItem[],
  placeless: AllTaken['placeless'],
): Map<number, HeldBlock> {
  const inTrash = items.filter(({ inTrash: isIn, texts }) => isIn && texts.length > 0);
  const gone = [...goneWords(aligned).values()];
  const came = aligned.steps.flatMap((step) => {
    const line = step.kind === 'came' ? aligned.now[step.now]! : undefined;
    const isNew = line && !line.isBreak && !gone.some((words) => isFrom(line.words, words));
    return step.kind === 'came' && isNew ? [step.now] : [];
  });
  if (inTrash.length === 0 || came.length === 0) {
    return new Map();
  }
  const ids = new Set(inTrash.map(({ id }) => id));
  const lines = [...aligned.was, ...[...placeless.values()].flat()].filter(
    ({ item, isOwn, isTitle }) => item !== undefined && ids.has(item) && isOwn && !isTitle,
  );
  const blocks = heldBlocks(held, name, text, {
    items: inTrash.map((item) => ({ item, texts: worded(item.texts) })),
    paragraphs: lines.map(({ words }) => words),
    blocks: new Map(
      lines.map(({ words, item }) => [words, inTrash.find(({ id }) => id === item)!]),
    ),
  });
  const layouts = aligned.was.flatMap((line) => (startsWithMark(line) ? [line.layout] : []));
  // A paragraph of Markdown can hold lines of two sections, and then it is no block of one item.
  const isOne = (block: HeldBlock) =>
    aligned.now.every(
      (line, at) =>
        line.isBreak ||
        line.start < block.start ||
        line.start >= block.end ||
        (came.includes(at) && !layouts.some((layout) => startsAs(line.words, layout))),
    );
  const whole = blocks.filter(isOne);
  return new Map(
    came.flatMap((line) => {
      const { start } = aligned.now[line]!;
      const block = whole.find((each) => each.start <= start && start < each.end);
      return block ? [[line, block] as const] : [];
    }),
  );
}
