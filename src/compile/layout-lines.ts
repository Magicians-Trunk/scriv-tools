/** The lines of a layout's prefix or suffix, as the compile writes them: the parts of each line. */
import { documentLines } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { partsText } from './placeholder-syntax.ts';
import type { PlaceholderPart } from './placeholder-syntax.ts';

/** One paragraph of a layout's prefix or suffix: its text and its placeholders, as parts. */
export type LayoutLine = PlaceholderPart[];

/**
 * A layout's prefix or suffix as text, its placeholders as written: the form the replacements run
 * over, before the compile's last pass evaluates the placeholders.
 */
export const layoutText = (lines: readonly LayoutLine[]) =>
  lines.map((line) => partsText(line)).join('\n');

/** A layout's own text, whose placeholders wait for the replacements, with what it binds to. */
export const deferredText = (text: string, marks: readonly Mark[] = []): BoundText =>
  new BoundText(text, [{ kind: 'deferred', start: 0, end: text.length }, ...marks]);

/** Whether a line of a prefix or suffix writes nothing: an empty paragraph. */
export const isEmptyLine = (line: LayoutLine) =>
  line.every((part) => part.kind === 'text' && part.text === '');

/**
 * Whether a prefix or suffix writes nothing: no paragraph, or one empty one. Two empty paragraphs
 * write the line break between them.
 */
export const writesNothing = (lines: readonly LayoutLine[]) =>
  lines.length <= 1 && lines.every(isEmptyLine);

/** The prefix when nothing follows it in the section: without its closing empty paragraphs. */
export function prefixAlone(prefixLines: LayoutLine[]): { text: string; droppedBreaks: number } {
  const lines = [...prefixLines];
  while (lines.length > 0 && isEmptyLine(lines.at(-1)!)) {
    lines.pop();
  }
  return { text: layoutText(lines), droppedBreaks: prefixLines.length - lines.length };
}

/**
 * A suffix after subdocuments, as its leading empty paragraphs (as line breaks) and the rest. A
 * suffix of nothing but empty paragraphs is a line break fewer than it has paragraphs.
 */
export function lateSuffixParts(
  lines: LayoutLine[],
  marks: readonly Mark[] = [],
): { breaks: number; rest: string; marks: Mark[] } {
  const leading = lines.findIndex((line) => !isEmptyLine(line));
  const breaks = leading === -1 ? Math.max(0, lines.length - 1) : leading;
  // Each empty line before the rest is one line break of the text.
  return {
    breaks,
    rest: layoutText(lines.slice(breaks)),
    marks: marks.map((mark) => ({
      ...mark,
      start: mark.start - breaks,
      end: mark.end - breaks,
    })),
  };
}

/** A layout's prefix or suffix, read once from its document: a line of parts for each paragraph. */
export function layoutLines(document: DocumentText): LayoutLine[] {
  return documentLines(document).map((nodes) => nodes.flatMap(layoutParts));
}

/**
 * One node of a prefix or suffix as parts. A line break is the text the compile writes for it. A link
 * is its text, and a picture or the mark of a style is none, until the render writes them.
 */
function layoutParts(node: MarkupNode): PlaceholderPart[] {
  if (node.kind === 'text') {
    return [{ kind: 'text', text: node.text }];
  }
  if (node.kind === 'break') {
    return [{ kind: 'text', text: LINE_BREAK }];
  }
  if (node.kind === 'placeholder') {
    const { format: _format, ...placeholder } = node;
    return [placeholder];
  }
  return node.kind === 'link' ? node.content.flatMap(layoutParts) : [];
}
