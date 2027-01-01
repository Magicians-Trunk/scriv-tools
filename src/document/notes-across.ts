/**
 * Comments and linked footnotes whose link runs across paragraphs, as Scrivener 3.5.2 compiles
 * them. Across ordinary paragraphs the compile writes one note, around or after all of its text.
 * Across list items and table cells that it converts, only the last holds the note.
 */
import type { LinkTarget } from '../rtf/link-target.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { Grouped } from './grouping.ts';

/** A link to a comment or a linked footnote. */
type NoteLink = Extract<MarkupNode, { kind: 'link' }> & {
  target: Extract<LinkTarget, { kind: 'comment' }>;
};

/**
 * What the compile writes at one part of a link that runs across paragraphs: where the note
 * `opens`, where it `closes`, or its text alone.
 */
export interface NotePart {
  /** The note starts in this part. */
  opens: boolean;
  /** The note ends in this part. */
  closes: boolean;
}

/** The text of one place, and whether the compile converts the list item or the table it is in. */
interface Place {
  content: readonly MarkupNode[];
  /** The list item or the table cell takes a note of its own. */
  isBlock: boolean;
}

/** Whether a node is a link to a comment or a linked footnote. */
const isNote = (node: MarkupNode | undefined): node is NoteLink =>
  node?.kind === 'link' && node.target.kind === 'comment';

/** Whether a node writes anything: all but the markers of styles and headings do. */
const isShown = ({ kind }: MarkupNode): boolean => kind !== 'style' && kind !== 'tag';

/**
 * Each part of the links that run from one paragraph into the next.
 *
 * @param paragraphs - The document's paragraphs.
 * @param converts - Whether the compile converts lists, and tables.
 * @returns What the compile writes at each part, by its node. A link in one paragraph has none.
 */
export function notesAcross(
  paragraphs: readonly Grouped<MarkupNode[]>[],
  converts: { lists: boolean; cells: boolean },
): ReadonlyMap<MarkupNode, NotePart> {
  const parts = new Map<MarkupNode, NotePart>();
  const places = paragraphs.flatMap(({ content, row, list }): Place[] => {
    if (!row) {
      return [{ content, isBlock: converts.lists && list !== undefined }];
    }
    // The end of a cell is outside the link, so its cells run on only in a table that converts.
    return converts.cells
      ? row.flatMap((cell) => cell.paragraphs.map((each) => ({ content: each, isBlock: true })))
      : [{ content: [], isBlock: true }];
  });
  for (const [at, { content, isBlock }] of places.entries()) {
    const next = places[at + 1];
    const from = content.findLast(isShown);
    const to = next?.content.find(isShown);
    if (!next || !isNote(from) || !isNote(to) || from.target.id !== to.target.id) {
      continue;
    }
    const isSplit = isBlock || next.isBlock;
    parts.set(from, { opens: !isSplit && (parts.get(from)?.opens ?? true), closes: false });
    parts.set(to, { opens: isSplit, closes: true });
  }
  return parts;
}
