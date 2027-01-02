/** The empty line after a table that ends an item's text, which no project holds alone. */
import type { DocumentText } from '../document/document.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { PARTED_BREAK } from './section-breaks.ts';
import { HARD_BREAK, SINGLE_RETURN } from './section-layout.ts';

/** Whether a text ends in a table. */
const endsInTable = ({ paragraphs }: Pick<DocumentText, 'paragraphs'>) =>
  paragraphs.at(-1)?.end.kind === 'row';

/** Whether one empty paragraph follows the table that ends a text. */
function endsPastTable({ paragraphs }: DocumentText): boolean {
  const last = paragraphs.at(-1);
  const isEmptyLine = last?.end.kind === 'document' && last.content.length === 0;
  return isEmptyLine && endsInTable({ paragraphs: paragraphs.slice(0, -1) });
}

/** What to say of a table that changes put last in an item, and that the compile sets apart by one line more. */
export const TABLE_END =
  "The compile writes an empty line more after the table, since the project can't hold one empty line there. So the next section stays out of the table.";

/** How many empty paragraphs set a table at the end of an item apart. */
const APART = 2;

/** Whether a paragraph has no text, and ends no row of a table. */
const isEmpty = ({ content, end }: DocumentText['paragraphs'][number]): boolean =>
  content.length === 0 && end.kind !== 'row';

/** Whether paragraphs end in a table that the empty lines after it set apart. */
const endsApart = (paragraphs: DocumentText['paragraphs']): boolean =>
  paragraphs.slice(-APART).every(isEmpty) &&
  endsInTable({ paragraphs: paragraphs.slice(0, -APART) });

/** Whether changes gave an item the empty lines that set its table apart, which `pastTable` adds. */
export function takesTableEnd({ paragraphs }: DocumentText, committed: DocumentText): boolean {
  return endsApart(paragraphs) && !endsApart(committed.paragraphs);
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
    [SINGLE_RETURN, HARD_BREAK, PARTED_BREAK].includes(text.slice(next.start, next.end))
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
