/** An annotation that the compile keeps, as nodes between the markers of the format. */
import type { MarkupNode, SpanNode } from '../rtf/markup.ts';
import { annotationNodes } from './inline-includes.ts';
import { annotationEnds } from './kept-annotation.ts';
import type { MarkupInput, ResolvedNode } from './resolve-markup.ts';
import { written } from './text-node.ts';

/** A kept annotation, which the markers of the format go around. */
const annotationRemark = (content: ResolvedNode[]): ResolvedNode => ({
  kind: 'remark',
  content,
  setting: 'footnotes-comments/annotation-markers',
});

/** What a person typed in an annotation, with each document that it includes. */
const annotationWords = (typed: ResolvedNode[]): ResolvedNode[] => [
  { kind: 'remark', content: annotationNodes(typed), words: 'annotation' },
];

/** What HTML writes between two paragraphs of an annotation that has other text beside it. */
const HTML_BREAK = '<br/>';

/**
 * A kept annotation in one paragraph.
 *
 * @param before - The marker before it.
 * @param typed - What it resolves to.
 * @param after - The marker after it.
 */
export const annotationBetween = (
  before: string,
  typed: ResolvedNode[],
  after: string,
): ResolvedNode[] => [
  annotationRemark([written(before), ...annotationWords(typed), written(after)]),
];

/**
 * An annotation in HTML that runs across paragraphs beside other text.
 *
 * @param parts - Its part in each paragraph.
 * @param resolve - Resolves the markup of a part.
 * @param format - The compile format.
 */
export async function annotationAcross(
  parts: Extract<SpanNode, { kind: 'annotation' }>[],
  resolve: (nodes: MarkupNode[]) => Promise<ResolvedNode[]>,
  format: MarkupInput['format'],
): Promise<ResolvedNode[]> {
  const content: ResolvedNode[] = [];
  for (const [index, part] of parts.entries()) {
    const { before, after } = annotationEnds(part, format, false);
    if (index > 0) {
      content.push({ kind: 'remark', content: [written(HTML_BREAK)], words: 'break' });
    }
    content.push(written(before), ...annotationWords(await resolve(part.content)), written(after));
  }
  return [annotationRemark(content)];
}
