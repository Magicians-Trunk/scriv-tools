/**
 * Format > Paragraph > Keep with Next: a paragraph that stays on the same page as the one after it.
 * Scrivener writes it as a tag first among the paragraph's opening markers, before its heading and
 * style markers.
 */
import type { MarkupNode } from '../rtf/markup.ts';
import { leadingMarkers } from './edit-markers.ts';
import type { Paragraph } from './edit-markers.ts';

/** The tag Scrivener writes for Keep with Next. */
const KEEP_WITH_NEXT = '<$ScrKeepWithNext>';

/** Whether a piece of markup is the tag for Keep with Next. */
export const isKeep = (node: MarkupNode) => node.kind === 'tag' && node.source === KEEP_WITH_NEXT;

/** Whether a paragraph keeps with the next: the tag is among its opening markers. */
export const keepsWithNext = (paragraph: Paragraph): boolean =>
  paragraph.content.slice(0, leadingMarkers(paragraph)).some(isKeep);

/**
 * Turns Keep with Next on or off for a paragraph. On, the tag goes first among its opening
 * markers, as Scrivener writes it. Off, it goes. Its text and its other markers stay.
 *
 * @param paragraph - The paragraph, changed in place.
 * @param keep - Whether it keeps with the next.
 */
export function setKeepWithNext(paragraph: Paragraph, keep: boolean): void {
  const leading = leadingMarkers(paragraph);
  const content = paragraph.content.filter((node, at) => at >= leading || !isKeep(node));
  if (keep) {
    content.unshift({ kind: 'tag', source: KEEP_WITH_NEXT, format: paragraph.end.format });
  }
  paragraph.content = content;
}
