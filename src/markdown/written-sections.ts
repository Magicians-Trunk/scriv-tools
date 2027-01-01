/** The empty lines between a section's last block and the next section, where the compile writes more or fewer. */
import type { List, RootContent } from 'mdast';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import type { CompileWriting } from './compile-writing.ts';
import { holdsList } from './list-gaps.ts';
import { spanOf } from './typed-places.ts';
import {
  breaksOfSuffix,
  endsInMark,
  isHeldByLines,
  styleAtEnd,
  writtenAfter,
} from './written-ends.ts';
import { isLoose, isTable, linesOfSpace } from './written-gaps.ts';
import type { GapBlock } from './written-gaps.ts';
import { lineAt } from './written-lines.ts';
import type { FormReading } from './written-lines.ts';
import type { FormLines } from './written-marks.ts';

/** The first construct of a block, if it has any. */
export const firstWords = ({ held }: FormReading, node: RootContent) => held.get(node)!.at(0);

/** The last construct of a block, if it has any. */
const lastWords = ({ held }: FormReading, node: RootContent) => held.get(node)!.at(-1);

/** Whether a block is a list whose marks are Markdown's own, and no text of a style. */
export const isOwnList = (
  node: RootContent,
  words: ClassifiedConstruct | undefined,
): node is List =>
  node.type === 'list' && words?.style.by !== 'raw' && words?.textFrom === undefined;

/** A block as the gaps around it need it. None for a footnote that the project holds. */
export function blockAt(file: FormReading, node: RootContent): GapBlock | undefined {
  const [first, last] = [firstWords(file, node), lastWords(file, node)];
  return first && last && { node, first, last, isList: isOwnList(node, first) };
}

/** Whether a block at the end of a section takes the space of its style, and not that of the file. */
function hasSetSpace(block: GapBlock, { spaces }: Pick<CompileWriting, 'spaces'>): boolean {
  const { node, last, isList } = block;
  const isStyled = (node.type === 'code' || node.type === 'blockquote') && last.style.by !== 'raw';
  return isTable(block) || isStyled || (isList && !(spaces && isLoose(block)));
}

/** Whether the project holds the line breaks between the last block of a section and the next section. */
function isHeldEnd(
  read: FileReading,
  node: RootContent,
  last: ClassifiedConstruct,
  { title, place }: ClassifiedSection,
): boolean {
  const between = read.body.slice(spanOf(node).end, place.start - read.from);
  return title === undefined && isHeldByLines(read, last, between.split('\n').length - 2);
}

/** The last block of a section, if it has any. */
const lastNode = (
  { read }: FormReading,
  nodes: readonly RootContent[],
  { text }: ClassifiedSection,
): RootContent | undefined =>
  nodes.findLast((each) => text !== undefined && spanOf(each).start + read.from < text.end);

/** Whether a list with an empty line between its items keeps one after it, for the space of its last item. */
const hasLooseEnd = ({ read }: FormReading, node: RootContent, last: ClassifiedConstruct) =>
  read.reading.writing.spaces && isLoose({ node, isList: isOwnList(node, last) });

/**
 * How many line breaks the compile writes after the last block of a section, where the project keeps
 * the usual space there. Raw markup has none.
 */
function usualBreaks(file: FormReading, node: RootContent, last: ClassifiedConstruct): number {
  const { writing } = file.read.reading;
  if (last.style.by === 'raw') {
    return 0;
  }
  // An inner item is in no style, and takes no space in a list with no empty line. So is each item of a
  // list with a list in it, where a style of a list ends in a break.
  const isUnstyled =
    isOwnList(node, last) &&
    holdsList(node) &&
    (styleAtEnd(last) === undefined || (writing.spaces && writing.endsLists));
  const byStyle = isUnstyled ? 0 : writtenAfter(file.read.reading, last);
  return Math.max(byStyle, Number(hasLooseEnd(file, node, last)));
}

/** Whether the compile writes an empty line for a single return after a block, which is a table. */
const isSetApart = ({ read }: FormReading, last: ClassifiedConstruct): boolean =>
  last.kind === 'table' &&
  last.style.by !== 'raw' &&
  read.reading.writing.markdown.tablesApart === true;

/** Whether a layout writes text after an item's own text in a section. */
const endsInLayout = ({ read }: FormReading, { text, place }: ClassifiedSection): boolean =>
  text !== undefined && /\S/.test(read.body.slice(text.end - read.from, place.end - read.from));

/**
 * Whether a single return alone goes between a section and the next one, after the text of a layout or
 * a text whose white space at its end the compile cuts.
 */
function followsCut(
  file: FormReading,
  section: ClassifiedSection,
  { title }: ClassifiedSection,
): boolean {
  const { singleReturns, trims } = file.read.reading.writing;
  return singleReturns && title === undefined && (trims || endsInLayout(file, section));
}

/**
 * What the compile writes otherwise between two sections that a single return parts, where the project
 * holds no line break at the end of the first. A section that ends in no line break of its style, its
 * space or its layout takes two spaces at its end, and no empty line.
 */
export function returnSections(
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): FormLines {
  const { read } = file;
  const forms: Record<'sections' | 'fewer' | 'hardBreaks', number[]> = {
    sections: [],
    fewer: [],
    hardBreaks: [],
  };
  for (const [at, next] of sections.slice(1).entries()) {
    const section = sections[at]!;
    const node = lastNode(file, nodes, section);
    const last = node && lastWords(file, node);
    if (node === undefined || last === undefined || !followsCut(file, section, next)) {
      continue;
    }
    const before = read.body.slice(0, next.place.start - read.from);
    const gap = before.slice(before.trimEnd().length);
    const inFile = gap.split('\n').length - 1;
    const own = endsInLayout(file, section)
      ? breaksOfSuffix(read, inFile - 1)
      : Math.max(usualBreaks(file, node, last), Number(isSetApart(file, last)));
    const more = own + 1 - inFile;
    if (more !== 0) {
      forms[more > 0 ? 'sections' : 'fewer'].push(lineAt(read, next.place.start));
    }
    if (own === 0 && !gap.startsWith('  \n')) {
      forms.hardBreaks.push(lineAt(read, next.place.start) - inFile);
    }
  }
  return forms;
}

/**
 * The first line of each section that the compile writes an empty line more before: the last block
 * of the section before it keeps the space of its style, and the file has none there to hold.
 */
export const spacedSections = (
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): number[] =>
  sections.slice(0, -1).flatMap(({ text, place }, at) => {
    const { read } = file;
    const node = lastNode(file, nodes, sections[at]!);
    const last = node && lastWords(file, node);
    return node !== undefined &&
      last !== undefined &&
      !followsCut(file, sections[at]!, sections[at + 1]!) &&
      !isHeldEnd(read, node, last, sections[at + 1]!) &&
      text!.end === place.end &&
      (usualBreaks(file, node, last) > 0 ||
        (read.reading.writing.returnsAfterSpace && last.kind === 'table'))
      ? [lineAt(read, sections[at + 1]!.place.start)]
      : [];
  });

/**
 * The first empty line after a quote that ends a section, where the project holds the empty lines there
 * and the compile writes the mark of the quote on them.
 */
export const markedEnds = (
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): number[] =>
  sections.slice(0, -1).flatMap((section, at) => {
    const { read } = file;
    const next = sections[at + 1]!;
    const node = lastNode(file, nodes, section);
    const last = node && lastWords(file, node);
    const isHeld =
      node?.type === 'blockquote' &&
      last !== undefined &&
      endsInMark(read, last) &&
      read.body.slice(spanOf(node).end, section.place.end - read.from).includes('\n') &&
      isHeldEnd(read, node, last, next);
    return isHeld ? [node.position!.end.line + 1] : [];
  });

/**
 * The line of the text that a layout writes after each section, where the compile writes a line break
 * more before it: the last block of the section keeps its usual space, so that a paragraph typed after
 * it stays apart, or the line break of its style.
 */
export const spacedSuffixes = (
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): number[] =>
  sections.flatMap(({ text, place }) => {
    const { read } = file;
    if (text === undefined) {
      return [];
    }
    const next = read.body.slice(text.end - read.from, place.end - read.from).search(/[^\n]/);
    const node = nodes.findLast((each) => spanOf(each).start + read.from < text.end);
    const last = node && lastWords(file, node);
    const isOwn = node !== undefined && spanOf(node).start + read.from >= text.start;
    return next !== -1 && isOwn && last !== undefined && usualBreaks(file, node, last) > 0
      ? [lineAt(read, text.end + next)]
      : [];
  });

/**
 * The first line of each section that the compile writes fewer empty lines before: the section before it
 * ends in a list, a table, code or a quote, which holds no empty line of the file beyond the one of the
 * separator. A list in no style holds them by the space of its last item.
 */
export const shortSections = (
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): number[] =>
  sections.slice(0, -1).flatMap(({ place }, at) => {
    const { read } = file;
    const next = sections[at + 1]!;
    const node = lastNode(file, nodes, sections[at]!);
    const block = node && blockAt(file, node);
    if (
      block === undefined ||
      endsInLayout(file, sections[at]!) ||
      followsCut(file, sections[at]!, next) ||
      !hasSetSpace(block, read.reading.writing)
    ) {
      return [];
    }
    const left =
      read.body.slice(spanOf(block.node).end, place.end - read.from).split('\n').length - 1;
    const isLost =
      left > linesOfSpace(read, block, left) && !isHeldEnd(read, block.node, block.last, next);
    return isLost ? [lineAt(read, next.place.start)] : [];
  });
