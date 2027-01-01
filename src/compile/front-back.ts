/**
 * Front matter at the start of a compiled file, where it is one item's own text, such as an item
 * that an ingest made for it. Markdown has no front matter: it reads the last field and the fence
 * below it as an underlined heading. So front matter reads as lines, each a paragraph, as the
 * ingest brings it in.
 */
import { plainText } from '../compare/text-compare.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { isMetadataYaml } from './heading-anchors.ts';

/** Two fences at the start of a text, with what is between them. */
const FENCED = /^---[ \t]*\n(?:[^]*?\n)??---[ \t]*(?=\n|$)/;

/** The marks of what the compile writes before an item's text: its title, the format's text and the metadata block. */
const WRITTEN_BEFORE: ReadonlySet<string> = new Set(['heading', 'format', 'metadata']);

/** Just past the closing fence of the front matter that starts a text, or 0 with none. */
const fencedEnd = (text: string): number => FENCED.exec(text)?.[0].length ?? 0;

/**
 * Just past the closing fence of the metadata block that starts a text, as the compile reads it,
 * or 0 with none. An empty line between the fences ends the metadata, so the fences hold none.
 */
export function metadataFencedEnd(text: string): number {
  const end = fencedEnd(text);
  return end > 0 && isMetadataYaml(text.slice(0, end).split('\n').slice(1, -1)) ? end : 0;
}

/**
 * Just past the closing fence of a compiled text's front matter, where one item's own text holds
 * it all, or 0. Front matter that the format or a layout writes is the format's or the layout's.
 */
export function frontEnd({ text, marks }: BoundText): number {
  const end = metadataFencedEnd(text);
  if (end === 0) {
    return 0;
  }
  const sources = marks.filter(ofKind('source')).filter(({ start }) => start < end);
  const first = sources[0];
  const own =
    first?.start === 0 &&
    sources.every(({ item }) => item === first.item) &&
    sources.some((mark) => mark.end >= end) &&
    !marks.some(({ kind, start }) => (kind === 'heading' || kind === 'format') && start < end);
  return own ? end : 0;
}

/**
 * Just past the closing fence of the front matter that starts a changed text, where it is an item's
 * own text, or 0. Where the compile wrote none, front matter that came is the item's whose text
 * starts the compiled text. Only fences around metadata are front matter there, since Markdown
 * reads others as a rule and an underlined heading.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param text - The changed text, from the same start.
 */
export function frontNow(compiled: BoundText, text: string): number {
  if (frontEnd(compiled) > 0) {
    return fencedEnd(text);
  }
  const { marks } = compiled;
  const own =
    marks.find(ofKind('source'))?.start === 0 &&
    !marks.some(({ kind, start }) => WRITTEN_BEFORE.has(kind) && start === 0);
  return own ? metadataFencedEnd(text) : 0;
}

/** Front matter as paragraphs, one for each line, in the style of the one that started it. */
export const frontLines = (text: string, first: WrittenParagraph | undefined): WrittenParagraph[] =>
  text.split('\n').map((line) => ({
    ...(first?.style === undefined ? {} : { style: first.style }),
    text: line === '' ? [] : [{ text: line }],
  }));

/** How many of an item's paragraphs are the lines of the front matter that starts it. */
export function frontCount(paragraphs: readonly WrittenParagraph[]): number {
  const text = paragraphs.map((paragraph) => plainText(paragraph.text)).join('\n');
  const end = metadataFencedEnd(text);
  return end === 0 ? 0 : text.slice(0, end).split('\n').length;
}
