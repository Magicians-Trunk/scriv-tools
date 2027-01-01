/**
 * The linked footnotes that a file has beside the words of another one. The changes to a file give such
 * words the text of the note that is there now. That note is the old one with that text, which goes there
 * with its own ID, and the footnote that was there goes with its own text.
 */
import { commentText } from '../document/document.ts';
import type { Comment, DocumentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import type { Formatted, MarkupNode } from '../rtf/markup.ts';
import { documentLines, withoutLinksAt } from './comment-lines.ts';

/** A text of an item, before a change set or after it. */
interface ItemText {
  item: string;
  document: DocumentText;
}

/** The formatting of the last of some nodes that has any, as the words of a footnote have. */
const formatOf = (nodes: readonly MarkupNode[]): Formatted['format'] =>
  nodes.findLast((node) => 'format' in node)!.format;

/** Nodes with a footnote of the text after their first `at` characters. */
function withNote(nodes: readonly MarkupNode[], at: number, text: string): MarkupNode[] {
  let end = 0;
  const next = nodes.findIndex((node) => {
    end += markupText([node]).length;
    return end >= at;
  });
  const before = nodes.slice(0, next + 1);
  const content: MarkupNode[] = [{ kind: 'text', text, format: formatOf(before) }];
  return [...before, { kind: 'footnote', content }, ...nodes.slice(next + 1)];
}

/** A document where a linked footnote is a footnote of the text, after the words that it was on. */
function unlinked(document: DocumentText, comment: Comment): DocumentText {
  const places = documentLines(document).flatMap(({ links }, line) =>
    links.flatMap(({ start, end, link }) =>
      link.kind === 'comment' && link.id === comment.id ? [{ line, start, end, id: link.id }] : [],
    ),
  );
  const last = places.at(-1);
  const { paragraphs } = withoutLinksAt(document, places);
  return {
    ...document,
    comments: document.comments.filter(({ id }) => id !== comment.id),
    paragraphs: paragraphs.map((each, line) =>
      line === last?.line
        ? { ...each, content: withNote(each.content, last.end, commentText(comment)) }
        : each,
    ),
  };
}

/** The linked footnotes of some texts, each with its item and what it says. */
const footnotesIn = (texts: readonly ItemText[]) =>
  texts.flatMap(({ item, document }) =>
    document.comments
      .filter(({ footnote }) => footnote)
      .map((comment) => ({ item, comment, says: commentText(comment) })),
  );

/**
 * The texts after a change set, where each linked footnote that says what another old one said is a
 * footnote of the text. A note that still says the same in its own item is no other one's.
 *
 * @param before - The texts before the change set.
 * @param after - The texts after it.
 */
export function withNotesApart<Text extends ItemText>(
  before: readonly ItemText[],
  after: readonly Text[],
): Text[] {
  const [old, now] = [footnotesIn(before), footnotesIn(after)];
  const own = new Map(old.map((each) => [JSON.stringify([each.item, each.comment.id]), each.says]));
  const stays = new Set(
    now
      .filter(({ item, comment, says }) => own.get(JSON.stringify([item, comment.id])) === says)
      .map(({ item, comment }) => JSON.stringify([item, comment.id])),
  );
  const left = new Set(
    old
      .filter(({ item, comment }) => !stays.has(JSON.stringify([item, comment.id])))
      .map(({ says }) => says),
  );
  const isOther = (item: string, comment: Comment) => {
    const was = own.get(JSON.stringify([item, comment.id]));
    return was !== undefined && was !== commentText(comment) && left.has(commentText(comment));
  };
  return after.map((each) => ({
    ...each,
    document: each.document.comments
      .filter((comment) => comment.footnote && isOther(each.item, comment))
      .reduce(unlinked, each.document),
  }));
}
