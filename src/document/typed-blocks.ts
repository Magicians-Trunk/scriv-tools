/** The Markdown blocks that a person typed over several paragraphs: tables, code fences, front matter. */

/** A row of a table that sets the columns' alignment, with at least one bar. */
const DELIMITER_ROW = /^ {0,3}(?=.*\|)\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** The line that opens a code fence. A fence of backticks has none after it on its line. */
const FENCE = /^ {0,3}(?<fence>`{3,}(?!.*`)|~{3,})/;

/** The line that opens and closes front matter. */
const FRONT_MATTER_EDGE = /^---\s*$/;

/** The first field of front matter. */
const FIELD = /^[\w-]+\s*:(?:\s|$)/;

/** Where the table that starts at a line ends, or that line where none does. */
function tableEnd(lines: readonly string[], start: number): number {
  if (!lines[start]!.includes('|') || !DELIMITER_ROW.test(lines[start + 1] ?? '')) {
    return start;
  }
  const after = lines.findIndex((text, at) => at > start + 1 && !text.includes('|'));
  return (after === -1 ? lines.length : after) - 1;
}

/** Where the code fence that starts at a line ends, or that line where none does. */
function codeEnd(lines: readonly string[], start: number): number {
  const fence = FENCE.exec(lines[start]!)?.groups?.fence;
  if (fence === undefined) {
    return start;
  }
  const isEnd = (text: string, at: number) =>
    at > start && text.trimEnd().endsWith(fence) && new Set(text.trim()).size === 1;
  const end = lines.findIndex(isEnd);
  return end === -1 ? lines.length - 1 : end;
}

/** Where the front matter that starts at a line ends, or that line where none does. */
function frontMatterEnd(lines: readonly string[], start: number): number {
  const isFront = start === 0 && FRONT_MATTER_EDGE.test(lines[0]!) && FIELD.test(lines[1] ?? '');
  const end = lines.findIndex((text, at) => at > start && FRONT_MATTER_EDGE.test(text));
  return isFront && end !== -1 ? end : start;
}

/** Each kind of block, as a warning names it, and where one that starts at a line ends. */
const BLOCKS = [
  { kind: 'typed front matter', endOf: frontMatterEnd },
  { kind: 'a typed code fence', endOf: codeEnd },
  { kind: 'a typed table', endOf: tableEnd },
] as const;

/**
 * The typed blocks of Markdown that an empty line splits.
 *
 * @param lines - The typed text of each paragraph of a document, in order.
 * @param isApart - Whether an empty line sets a paragraph, by its index, apart from the one before.
 * @returns What each one is, such as `a typed table`.
 */
export function splitBlocks(
  lines: readonly string[],
  isApart: (line: number) => boolean,
): string[] {
  const split: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const start = at;
    const block = BLOCKS.map(({ kind, endOf }) => ({ kind, end: endOf(lines, start) })).find(
      ({ end }) => end > start,
    );
    if (block) {
      if (lines.some((_, line) => start < line && line <= block.end && isApart(line))) {
        split.push(block.kind);
      }
      at = block.end;
    }
  }
  return split;
}

/**
 * The lines that a typed block of Markdown holds, counted from 0: a table, a code fence, or front
 * matter.
 *
 * @param lines - The lines of a text, in order.
 */
export function blockLines(lines: readonly string[]): Set<number> {
  const inside = new Set<number>();
  for (let at = 0; at < lines.length; at += 1) {
    const start = at;
    at = Math.max(...BLOCKS.map(({ endOf }) => endOf(lines, start)));
    if (at > start) {
      lines.slice(start, at + 1).forEach((_, line) => inside.add(start + line));
    }
  }
  return inside;
}
