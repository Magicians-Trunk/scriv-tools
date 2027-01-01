/**
 * The Markdown of a file that the compile writes in a form of its own, for the review. Each form
 * gives one message for the file, with how often it comes and its first line.
 */
import { movedSections } from './section-levels.ts';
import type { Blockquote, List, RootContent } from 'mdast';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { linesBetween } from './block-space.ts';
import { listGaps } from './list-gaps.ts';
import { writtenBetween } from './written-gaps.ts';
import { spanOf } from './typed-places.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import {
  indents,
  gapUnderFront,
  lineAt,
  heldIndents,
  listLines,
  quoteLines,
  spacedLines,
  startGap,
  wideGaps,
  wrapLines,
} from './written-lines.ts';
import type { FormReading } from './written-lines.ts';
import {
  blockAt,
  firstWords,
  isOwnList,
  markedEnds,
  returnSections,
  shortSections,
  spacedSections,
  spacedSuffixes,
} from './written-sections.ts';
import { movedLines } from './raw-lines.ts';
import { ownLabels } from './written-labels.ts';
import { joined, markLines } from './written-marks.ts';
import type { Form, FormLines } from './written-marks.ts';
import { endsInMark, styleAtEnd } from './written-ends.ts';
import { isAfterText, isItemText, ownLines, withoutLayoutText } from './layout-own-lines.ts';
import { noteLines } from './written-notes.ts';
import { openGaps, otherSeparators, withoutSeparators } from './written-separators.ts';

/** A count with its noun, such as `2 list lines`. */
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** What to say of each form, by how many lines have it. */
const FORMS: readonly [form: Form, said: (count: number) => string][] = [
  ['items', (count) => `writes the mark or the indent of ${counted(count, 'list line')} otherwise`],
  ['unmarked', (count) => `writes a quote's mark on ${counted(count, 'line')} of quotes`],
  ['parted', (count) => `writes an empty line more before ${counted(count, 'line')} of quotes`],
  ['marked', (count) => `writes a quote's mark on ${counted(count, 'empty line')} after quotes`],
  ['separators', (count) => `writes another separator before ${counted(count, 'section')}`],
  ['sections', (count) => `writes an empty line more before ${counted(count, 'section')}`],
  ['fewer', (count) => `leaves out empty lines before ${counted(count, 'block')}`],
  [
    'tightened',
    (count) => `leaves out the empty lines between the items of ${counted(count, 'list')}`,
  ],
  ['more', (count) => `writes empty lines more before ${counted(count, 'block')}`],
  ['spaces', (count) => `cuts the spaces at the start or the end of ${counted(count, 'line')}`],
  ['hardBreaks', (count) => `writes two spaces at the end of ${counted(count, 'line')}`],
  ['quotes', (count) => `writes one space after ${counted(count, 'quote mark')}`],
  [
    'bareQuotes',
    (count) => `writes no space after ${counted(count, 'quote mark')} on an empty line`,
  ],
  ['levels', (count) => `writes ${counted(count, 'heading')} at another level`],
  ['wraps', (count) => `joins ${counted(count, 'wrapped line')} to the line before`],
  ['headings', (count) => `writes the marks of ${counted(count, 'heading')} otherwise`],
  ['tables', (count) => `writes ${counted(count, 'table row')} with other spaces or dashes`],
  [
    'cellSpaces',
    (count) =>
      `takes away the white space at the start of a cell in ${counted(count, 'table row')}`,
  ],
  ['code', (count) => `writes the fence of ${counted(count, 'code block')} otherwise`],
  ['looks', (count) => `writes other marks for ${counted(count, 'bold or italic text')}`],
  ['lostLooks', (count) => `leaves out the marks of ${counted(count, 'bold or italic text')}`],
  ['links', (count) => `writes ${counted(count, 'link')} in another form`],
  ['lostLinks', (count) => `leaves out the address of ${counted(count, 'link')}`],
  ['escapes', (count) => `writes a backslash before marks in ${counted(count, 'text')}`],
  ['unended', (count) => `writes the text that ends a style after ${counted(count, 'paragraph')}`],
  ['moved', (count) => `moves ${counted(count, 'footnote')} to the end of the text`],
  ['footnotes', (count) => `gives ${counted(count, 'footnote')} a label of its own`],
  ['noteSpaces', (count) => `writes one space after the label of ${counted(count, 'footnote')}`],
  [
    'punctuation',
    (count) =>
      `writes plain characters for the curly quotes, dashes or ellipses of ${counted(count, 'line')}`,
  ],
  [
    'unescaped',
    (count) => `leaves out the backslash before a placeholder on ${counted(count, 'line')}`,
  ],
  [
    'layoutTexts',
    (count) =>
      `writes the text of a section layout around ${counted(count, 'section')} that does not have it`,
  ],
];

/** The forms that the compile writes otherwise, in the order that the review names them. */
export const FORM_NAMES: readonly Form[] = FORMS.map(([form]) => form);

/** The constructs of each top-level block, both in the order of the file. */
function heldBy(
  from: number,
  nodes: readonly RootContent[],
  blocks: readonly ClassifiedConstruct[],
): FormReading['held'] {
  let at = 0;
  const held: FormReading['held'] = new Map();
  for (const node of nodes) {
    const end = spanOf(node).end + from;
    const own: ClassifiedConstruct[] = [];
    for (; at < blocks.length && blocks[at]!.place.start < end; at += 1) {
      own.push(blocks[at]!);
    }
    held.set(node, own);
  }
  return held;
}

/** Where the own text of each paragraph of a block starts in the body, after the text of its style. */
const textFromsOf = ({ held, read }: FormReading, node: RootContent): number[] =>
  held.get(node)!.flatMap(({ textFrom }) => (textFrom === undefined ? [] : [textFrom - read.from]));

/** The lines of one quote that the compile writes otherwise. */
function quoteForms(
  file: FormReading,
  nodes: readonly RootContent[],
  at: number,
  quote: Blockquote,
  sections: readonly ClassifiedSection[],
): FormLines {
  const { read, constructs } = file;
  const { roles, writing } = read.reading;
  // The indent of a quote in a list item is the item's.
  const lines = file.lines.map((line) => movedLines(line, 1 - quote.position!.start.column));
  const { gone, starts, unmarked, spaces, bare } = quoteLines({ ...file, lines }, quote);
  const wraps = new Set(wrapLines(file, quote));
  const last = constructs.get(spanOf(quote.children.at(-1)!).start);
  const isQuotes = last !== undefined && styleAtEnd(last) === roles.quote;
  const next = nodes[at + 1];
  const isNext =
    next !== undefined &&
    isItemText(read, sections, next) &&
    read.itemAt(spanOf(quote).start) === read.itemAt(spanOf(next).start);
  // Empty paragraphs after a quote hold its space, and the compile writes no mark on them.
  const takesSpace = writing.spaces && !writing.spacesStyle(roles.quote);
  const hasMark = isNext && isQuotes && !takesSpace && endsInMark(read, last);
  return {
    unmarked: unmarked.filter((line) => !wraps.has(line)),
    quotes: spaces,
    fewer: isQuotes ? gone : [],
    bareQuotes: bare,
    parted: isQuotes && writing.scripts ? starts : [],
    marked: hasMark ? [quote.position!.end.line + 1] : [],
  };
}

/** The title of the section that a heading is the title of, whose marks the layout writes. */
export const titleOf = (
  sections: readonly ClassifiedSection[],
  node: RootContent,
  { from }: FileReading,
): string | undefined =>
  sections.find(
    ({ place, text, title }) =>
      title !== undefined &&
      text !== undefined &&
      spanOf(node).start + from >= place.start &&
      spanOf(node).end + from <= text.start,
  )?.title;

/**
 * The lines after the empty lines that the compile leaves out between a title that a layout writes
 * and what follows it: the item's own text, or the next section where the item has none.
 */
function titleGaps(read: FileReading, sections: readonly ClassifiedSection[]): number[] {
  const slice = (start: number, end: number) => read.body.slice(start - read.from, end - read.from);
  return sections.flatMap(({ title, text, place }, at) => {
    if (!title || text === undefined) {
      return [];
    }
    const own = slice(text.start, text.end);
    if (own !== '') {
      const lost = own.search(/[^\n]/);
      return lost > 0 ? [lineAt(read, text.start + lost)] : [];
    }
    const next = sections[at + 1];
    return next !== undefined && slice(place.start, place.end).endsWith('\n')
      ? [lineAt(read, next.place.start)]
      : [];
  });
}

/** Whether a layout writes all of a line, before an item's own text, such as an item's ID. */
function isLayoutLine(
  { body, from, lineStarts }: FileReading,
  sections: readonly ClassifiedSection[],
  line: number,
): boolean {
  const start = from + lineStarts[line - 1]!;
  const end = from + (lineStarts[line] ?? body.length);
  return sections.some(
    ({ place, text }) => text !== undefined && place.start <= start && end <= text.start,
  );
}

/** The lines of a file that the compile writes otherwise, by their form. */
function formLines(
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): FormLines {
  const { lines } = file;
  const labelled = ownLabels(nodes, (note) => firstWords(file, note) === undefined);
  return joined(
    nodes.map((node, at): FormLines => {
      const words = firstWords(file, node);
      if (node.type === 'footnoteDefinition' && words === undefined) {
        return noteLines(file, nodes, at, node, { hasOwnLabel: labelled.has(node), sections });
      }
      if (words === undefined || words.style.by === 'raw') {
        return {};
      }
      const wraps = wrapLines(file, node);
      const { links = [], ...others } = markLines(file.read, node, {
        title: titleOf(sections, node, file.read),
        textFroms: textFromsOf(file, node),
        typed: file.typed,
        runs: file.runs,
        wraps,
      });
      const marks = joined([
        { wraps },
        others,
        { links: links.filter((line) => !isLayoutLine(file.read, sections, line)) },
      ]);
      if (isOwnList(node, words)) {
        return joined([
          {
            items: listLines(lines, node, file.read.reading.model.format.markdown).filter(
              (line) => !wraps.includes(line),
            ),
            tightened: listGapLines(file.read, node),
            fewer: file.read.reading.writing.spaces ? wideGaps(node) : [],
          },
          marks,
        ]);
      }
      return node.type === 'blockquote'
        ? joined([quoteForms(file, nodes, at, node, sections), marks])
        : marks;
    }),
  );
}

/**
 * The lines of the headings whose hashes the compile writes from another level: that of the item
 * that the section comes in to.
 */
function movedLevels(read: FileReading, sections: readonly ClassifiedSection[]): number[] {
  const levels = sections.map(({ level }) => level);
  return [...movedSections(levels, read.landsAt)].map((at) =>
    lineAt(read, sections[at]!.place.start),
  );
}

/** The lines of the blocks that the compile writes other empty lines before, in one item. */
function gapLines(
  file: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): FormLines {
  const { read } = file;
  const all: Record<'fewer' | 'more', number[]> = { fewer: [], more: [] };
  for (const [at, node] of nodes.entries()) {
    const before = nodes[at - 1];
    const one = before && blockAt(file, before);
    const next = blockAt(file, node);
    if (
      before === undefined ||
      one === undefined ||
      next === undefined ||
      isAfterText(read, sections, node) ||
      titleOf(sections, before, read) !== undefined ||
      read.itemAt(spanOf(before).start) !== read.itemAt(spanOf(node).start)
    ) {
      continue;
    }
    const above = nodes[at - 2];
    const opens =
      above === undefined
        ? read.from === 0
        : read.itemAt(spanOf(above).start) !== read.itemAt(spanOf(before).start);
    const change = writtenBetween(read, one, next, opens) - linesBetween(before, node);
    if (change !== 0) {
      all[change < 0 ? 'fewer' : 'more'].push(node.position!.start.line);
    }
  }
  return all;
}

/** Whether a place is in what a layout writes before an item's own text, such as its title. */
const isAboveText = (sections: readonly ClassifiedSection[], { start }: BlockPlace): boolean =>
  sections.some(
    ({ place, text }) => text !== undefined && place.start <= start && start < text.start,
  );

/**
 * The lines of the paragraphs that end a run of a style with no text of its end, where the style
 * writes some. The style of a title's prefix writes none there.
 */
const unendedLines = (
  read: FileReading,
  blocks: readonly ClassifiedConstruct[],
  sections: readonly ClassifiedSection[],
): number[] =>
  blocks.flatMap(({ style, place, textFrom, textTo, more }, at) => {
    const opening =
      style.by === 'format' && textFrom !== undefined && !isAboveText(sections, place)
        ? read.reading.openings.find((each) => each.style === style.style)
        : undefined;
    const last = more?.at(-1);
    const isEnded = last ? last.end < place.end : textTo !== undefined;
    return opening === undefined ||
      opening.closing.trim() === '' ||
      isEnded ||
      blocks[at + 1]?.continues === true
      ? []
      : [lineAt(read, place.start)];
  });

/** The lines after an empty line between the items of a list, which a compile with no space cuts. */
const listGapLines = ({ reading: { writing } }: FileReading, list: List): number[] =>
  writing.spaces || !listGaps(list).includes(true) ? [] : [list.position!.start.line];

/** What to say of each form of a file's Markdown that has lines, with its count and its first line. */
export const formWords = (
  forms: FormLines,
  { linesBefore }: Pick<FileReading, 'linesBefore'>,
): string[] =>
  FORMS.flatMap(([form, said]) => {
    const lines = forms[form] ?? [];
    return lines.length === 0
      ? []
      : [
          `The compile ${said(lines.length)}, the first on line ${Math.min(...lines) + linesBefore}.`,
        ];
  });

/**
 * The lines of each form of a file's Markdown that the compile writes otherwise.
 *
 * @param read - The file.
 * @param nodes - Its top-level blocks.
 * @param blocks - The constructs of its blocks, with none inside a line.
 * @param sections - Its sections.
 * @param styled - The places in the body of text in styles that keep it as typed, and of the runs in a
 *   character style that writes text around them.
 */
export function writtenForms(
  read: FileReading,
  nodes: readonly RootContent[],
  blocks: readonly ClassifiedConstruct[],
  sections: readonly ClassifiedSection[],
  styled: Pick<FormReading, 'typed' | 'runs'>,
): FormLines {
  const constructs = new Map(blocks.map((each) => [each.place.start - read.from, each]));
  const held = heldBy(read.from, nodes, blocks);
  const file: FormReading = { read, lines: ownLines(read, sections), constructs, held, ...styled };
  return joined([
    withoutLayoutText(read, sections, formLines(file, nodes, sections)),
    withoutSeparators(read, sections, gapLines(file, nodes, sections)),
    openGaps(file, nodes, sections),
    returnSections(file, nodes, sections),
    {
      fewer: [
        ...startGap(read, nodes),
        ...titleGaps(read, sections),
        ...shortSections(file, nodes, sections),
      ],
      more: [...gapUnderFront(file, nodes, sections), ...spacedSuffixes(file, nodes, sections)],
      items: heldIndents(file, nodes),
      spaces: [...spacedLines(file, nodes), ...indents(file, nodes)],
      sections: spacedSections(file, nodes, sections),
      separators: otherSeparators(read, sections),
      marked: markedEnds(file, nodes, sections),
      levels: movedLevels(read, sections),
      unended: unendedLines(read, blocks, sections),
      layoutTexts: sections.flatMap(({ place, lacksLayout }) =>
        lacksLayout ? [lineAt(read, Math.max(place.start, read.from))] : [],
      ),
    },
  ]);
}
