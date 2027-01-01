/** The blocks of a compiled file, with the placeholders that the compile filled in. */
import { bestPairs } from '../compare/align.ts';
import type { Form } from './block-forms.ts';
import { filledPieces } from './filled-text.ts';

/** A block of the compiled file with the placeholders of the same block as the project has it. */
function filledBlock(block: Form, compiled: string, pair: Form, asWritten: string): Form {
  const text = filledPieces(
    asWritten.slice(pair.start, pair.end),
    compiled.slice(block.start, block.end),
  );
  if (!text) {
    return block;
  }
  const form = filledPieces(pair.form, block.form);
  return { ...block, filled: { text, ...(form ? { form } : {}) } };
}

/**
 * Blocks of the compiled file that one block with a placeholder compiles to, as one block. A value
 * with a line end, such as an untitled item's title, can make more blocks than one.
 */
function joinedBlocks(blocks: readonly Form[], compiled: string, form: string): Form {
  const first = blocks[0]!;
  const end = blocks.at(-1)!.end;
  return {
    ...first,
    end,
    form,
    markdown: compiled.slice(first.start, end),
    texts: blocks.flatMap(({ texts }) => texts),
  };
}

/**
 * The blocks of the compiled file, each with the placeholders that the compile filled in. A
 * placeholder can compile to more blocks than one, so the blocks pair between those that it left.
 * Where several blocks stand in the place of one block with a placeholder, they become one block.
 *
 * @param was - The blocks of the compiled file.
 * @param compiled - The compiled file.
 * @param written - The blocks of the same file, with its placeholders as the project has them. None
 *   where they do not read, and then no block has its placeholders.
 * @param asWritten - That file.
 */
export function withPlaceholders(
  was: readonly Form[],
  compiled: string,
  written: readonly Form[] = [],
  asWritten = compiled,
): Form[] {
  const result: Form[] = [];
  let [i, j] = [0, 0];
  const ends: [number, number][] = [
    ...bestPairs(was.length, written.length, (one, other) =>
      was[one]!.form === written[other]!.form ? 1 : undefined,
    ),
    [was.length, written.length],
  ];
  for (const [i2, j2] of ends) {
    const run = was.slice(i, i2);
    const pairs = written.slice(j, j2);
    const [one] = pairs;
    if (run.length === pairs.length) {
      result.push(...run.map((block, at) => filledBlock(block, compiled, pairs[at]!, asWritten)));
    } else if (pairs.length === 1 && run.length > 1) {
      const joined = joinedBlocks(run, compiled, one!.form);
      const block = filledBlock(joined, compiled, one!, asWritten);
      result.push(...(block === joined ? run : [block]));
    } else {
      result.push(...run);
    }
    if (i2 < was.length) {
      result.push(filledBlock(was[i2]!, compiled, written[j2]!, asWritten));
    }
    [i, j] = [i2 + 1, j2 + 1];
  }
  return result;
}
