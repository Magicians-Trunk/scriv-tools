/** The empty line after a table that ends an item's text, which no project holds alone. */
import type { DocumentText } from '../document/document.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';

/** Whether a text ends in a table. */
const endsInTable = ({ paragraphs }: Pick<DocumentText, 'paragraphs'>) =>
  paragraphs.at(-1)?.end.kind === 'row';

/** Whether one empty paragraph follows the table that ends a text. */
function endsPastTable({ paragraphs }: DocumentText): boolean {
  const last = paragraphs.at(-1);
  const isEmptyLine = last?.end.kind === 'document' && last.content.length === 0;
  return isEmptyLine && endsInTable({ paragraphs: paragraphs.slice(0, -1) });
}

/**
 * Whether the compile writes a line break alone between an item's text and the next section.
 *
 * @param marked - The compile.
 * @param end - Where the item's text ends in it.
 */
export function isBeforeBreak({ text, marks }: BoundText, end: number): boolean {
  const next = marks
    .filter(ofKind('format'))
    .find(({ from, start }) => from === 'separator' && start >= end);
  return (
    next !== undefined &&
    text.slice(end, next.start).trim() === '' &&
    text.slice(next.start, next.end).split('\n').length === 2
  );
}

/**
 * Sets a table that changes put last in an item apart from the next section. Scrivener writes a mark
 * after a table that is no part of the text, so the save of one empty paragraph there loses it. So a
 * text before a line break takes two, as the ingest of a new file gives it. Any other text takes none.
 *
 * @param document - The item's text with the changes.
 * @param committed - The item's text before them.
 * @param isJoined - Whether a line break alone would stand between the table and the next section.
 */
export function pastTable(
  document: DocumentText,
  committed: DocumentText,
  isJoined: boolean,
): void {
  const { paragraphs } = document;
  if (endsPastTable(document)) {
    paragraphs.pop();
  } else if (!endsInTable(document) || endsInTable(committed)) {
    return;
  }
  if (isJoined) {
    // The look of the text goes on past the table, with no space of its own.
    const { format } = paragraphs.at(-1)!.end;
    const emptyLine = (kind: 'paragraph' | 'document') => ({
      format: {},
      content: [],
      end: { kind, format },
    });
    paragraphs.push(emptyLine('paragraph'), emptyLine('document'));
  }
}
