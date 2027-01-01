/**
 * An inline annotation that the compile keeps: between the format's markers, or in HTML with
 * Convert annotations to HTML-style text.
 */
import type { CompileFormat } from '../compile/compile-format.ts';
import type { MarkupNode } from '../rtf/markup.ts';

/** An annotation in a paragraph's markup. */
type Annotation = Extract<MarkupNode, { kind: 'annotation' }>;

/** The parts of a colour in an annotation's opening, each from 0 to 1. */
const COLOR_PARTS = [/\\R=([\d.]+)/, /\\G=([\d.]+)/, /\\B=([\d.]+)/];

/** The most that a part of a colour is in HTML. */
const FULL = 255;

/** The base of the numbers in an HTML colour. */
const HEX = 16;

/** The colour of an annotation in HTML, such as `#FF0000`. */
const htmlColor = ({ opening }: Annotation): string =>
  `#${COLOR_PARTS.map((part) =>
    Math.round(Number(part.exec(opening)?.[1] ?? 0) * FULL)
      .toString(HEX)
      .padStart(2, '0'),
  )
    .join('')
    .toUpperCase()}`;

/** Whether a paragraph holds one node, the markers of its styles and headings aside. */
export const isAlone = (content: readonly MarkupNode[]): boolean =>
  content.filter(({ kind }) => kind !== 'style' && kind !== 'tag').length === 1;

/** What the compile writes before and after a whole annotation. */
function markersOf(
  annotation: Annotation,
  { annotationPrefix, annotationSuffix, htmlAnnotations }: AnnotationFormat,
  isBlock: boolean,
): { before: string; after: string } {
  if (!htmlAnnotations) {
    return { before: annotationPrefix, after: annotationSuffix };
  }
  const attributes = `class="annotation" style="color:${htmlColor(annotation)}"`;
  return isBlock
    ? { before: `\n<div ${attributes}>\n\n`, after: '\n\n</div>\n' }
    : { before: `<span ${attributes}>`, after: '</span>' };
}

/** What a format says of the annotations that the compile keeps. */
type AnnotationFormat = Pick<
  CompileFormat,
  'annotationPrefix' | 'annotationSuffix' | 'htmlAnnotations'
>;

/**
 * What the compile writes at the two ends of an annotation that it keeps. One that goes on across
 * paragraphs has the mark before it in its first paragraph, and the mark after it in its last.
 *
 * @param annotation - The annotation, or its part in one paragraph.
 * @param format - The compile's format.
 * @param isBlock - Whether it is all that its paragraph holds, outside a list and a table.
 */
export function annotationEnds(
  annotation: Annotation,
  format: AnnotationFormat,
  isBlock: boolean,
): { before: string; after: string } {
  const { before, after } = markersOf(annotation, format, isBlock);
  return { before: annotation.open ? before : '', after: annotation.close ? after : '' };
}
