/**
 * Footnotes and annotations that run across paragraphs, as Scrivener 3.5.2 compiles them: the
 * paragraphs they run across become one.
 */
import type { Grouped } from './grouping.ts';
import type { MarkupPlace } from './resolve-markup.ts';
import { isAlone } from './kept-annotation.ts';
import { isSpan, runsOn } from '../rtf/markup.ts';
import type { MarkupNode, SpanNode } from '../rtf/markup.ts';
import { NO_WAY_PAST, UnsupportedError } from '../project/unsupported.ts';
import { settingStop } from '../compile/register/setting-stop.ts';

/** What a compile stops on when a span runs across paragraphs in a way it cannot write. */
const SPAN_ACROSS = 'a footnote, annotation or Preserve Formatting across paragraphs';

/**
 * The stop on a span that runs across paragraphs in a way the compile cannot write. An
 * annotation's names the setting of annotations.
 *
 * @param kind - The span's kind.
 * @returns The stop, to throw.
 */
export const spanAcross = (kind: SpanNode['kind']): UnsupportedError =>
  kind === 'annotation'
    ? settingStop('text-to-markdown/annotations', SPAN_ACROSS, NO_WAY_PAST)
    : new UnsupportedError(SPAN_ACROSS, NO_WAY_PAST);

/**
 * Whether the compile can write a span's part in one paragraph. Preserve Formatting and a kept
 * annotation keep their paragraphs. `gatherSpans` joins those of the others, so only one in a place
 * that cannot join them has its two ends apart.
 */
export const keepsPart = (
  { kind, open, close }: SpanNode,
  { removeAnnotations }: { removeAnnotations: boolean },
  place: MarkupPlace | undefined,
): boolean =>
  (!!open && !!close) ||
  kind === 'preserved' ||
  (kind === 'annotation' && place !== 'cell' && !removeAnnotations);

/**
 * Paragraphs that one footnote or annotation runs across: the text before it in the first, its
 * part in each, and the text after it in the last.
 */
export interface SpannedParagraphs {
  /** The first paragraph, whose spacing the joined paragraph keeps. */
  first: Grouped<MarkupNode[]>;
  /** The text of the first paragraph before the span. */
  before: MarkupNode[];
  /** The span's part in each paragraph, in order. */
  parts: SpanNode[];
  /** The text of the last paragraph after the span. */
  after: MarkupNode[];
}

/** A paragraph as the compile reads it, or paragraphs that one span joins. */
export type GatheredParagraph = Grouped<MarkupNode[]> | SpannedParagraphs;

/** Whether a node is a footnote or annotation that goes on into the next paragraph. */
const opensAcross = (node: MarkupNode | undefined): node is SpanNode =>
  node !== undefined && isSpan(node) && runsOn(node) && node.kind !== 'preserved';

/**
 * A document's paragraphs, with each run that a footnote or annotation goes on across gathered
 * into one. Preserve Formatting keeps its paragraphs, so each of its parts stays in its own.
 *
 * An annotation that the compile keeps keeps its paragraphs too, but for one in HTML beside other text,
 * whose paragraphs become one.
 *
 * @param paragraphs - The document's paragraphs.
 * @param annotations - How the compile writes annotations: not at all, between markers, or in HTML.
 * @throws {@link UnsupportedError} When a joined span is in a list or a table, when a span has no
 *   end, and when another annotation in HTML goes on from the paragraph where one ends.
 */
export function gatherSpans(
  paragraphs: Grouped<MarkupNode[]>[],
  annotations: 'removed' | 'marked' | 'html',
): GatheredParagraph[] {
  const gathered: GatheredParagraph[] = [];
  for (let index = 0; index < paragraphs.length; index += 1) {
    const first = paragraphs[index]!;
    const opened = first.content.at(-1);
    if (!opensAcross(opened)) {
      gathered.push(first);
      continue;
    }
    const run = [first];
    const parts = [opened];
    while (runsOn(parts.at(-1)!)) {
      // A span the document never closes runs on to its end, which no sample shows.
      const next = paragraphs[(index += 1)];
      if (!next) {
        throw spanAcross(opened.kind);
      }
      // The paragraph after opens with the part that goes on.
      run.push(next);
      parts.push(...next.content.slice(0, 1).filter(isSpan));
    }
    if (run.some((paragraph) => paragraph.row)) {
      throw spanAcross(opened.kind);
    }
    if (opened.kind === 'annotation' && annotations === 'marked') {
      // The last can hold the start of another span after this one, so the loop takes it next.
      gathered.push(...run.slice(0, -1));
      index -= 1;
      continue;
    }
    if (run.some((paragraph) => paragraph.list)) {
      throw spanAcross(opened.kind);
    }
    if (opened.kind === 'annotation' && annotations === 'html') {
      if (run.every(({ content }) => isAlone(content))) {
        gathered.push(...run);
        continue;
      }
      if (opensAcross(run.at(-1)!.content.at(-1))) {
        throw spanAcross(opened.kind);
      }
    }
    gathered.push({
      first,
      before: first.content.slice(0, -1),
      parts,
      after: run.at(-1)!.content.slice(1),
    });
  }
  return gathered;
}

/** Whether a gathered paragraph is one that a span joins. */
export const isSpanned = (paragraph: GatheredParagraph): paragraph is SpannedParagraphs =>
  'parts' in paragraph;
