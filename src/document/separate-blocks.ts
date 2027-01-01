/** The empty lines between the lines of a compiled document. */
import type { ParagraphPlace } from '../rtf/bound-marks.ts';
import type { Shaper } from '../rtf/shaper.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { shapedBy } from '../compile/shapers.ts';
import { styleFence } from '../compile/code-fences.ts';
import type { CompileFormat, FormatStyle } from '../compile/compile-format.ts';
import type { Line, TextInput } from './document-text.ts';

/** A line of a document, with its text as the compile writes it. */
export interface WrittenLine {
  line: Line;
  content: BoundText;
}

/** `count` empty lines, each starting with `marker`, with the settings that shaped them. */
export function markedLines(count = 0, marker = '', shapers?: readonly Shaper[]): BoundText[] {
  return Array.from({ length: count }, () => shapedBy(BoundText.of(marker), shapers));
}

/** A place beside a paragraph's text, which stays as the compile fills the text in. */
const placeAt = (at: ParagraphPlace['at']): BoundText =>
  new BoundText('', [{ kind: 'paragraph-place', start: 0, end: 0, at }]);

/** A paragraph's text with the places of its ends. */
const withEnds = (content: BoundText): BoundText =>
  BoundText.join([placeAt('start'), content, placeAt('end')]);

/** The empty line that sets two paragraphs apart, in the mark of a quote where it is in one. */
const gapLine = (marker = ''): BoundText => (marker === '' ? placeAt('gap') : BoundText.of(marker));

/** Whether a style is raw markup that writes nothing of its own: no prefix, and no header level. */
const isBareMarkup = (style: FormatStyle | undefined): boolean =>
  style?.rawMarkup === true && style.prefix === '' && style.headerLevel === undefined;

/** Whether a style is a format's code block: the one that its setting names, or one with a fence. */
function isCodeBlock(name: string, { codeBlockStyle, styles }: CompileFormat): boolean {
  const style = styles.get(name);
  return name === codeBlockStyle || (style !== undefined && styleFence(name, style) !== undefined);
}

/**
 * Whether the conversion of rich text sets two paragraphs apart, as Scrivener 3.5.2 does with every
 * two paragraphs. The lines of a code block, or of raw markup, stay as typed. So does raw markup
 * right under a code block, where its style writes nothing of its own.
 */
export function paragraphsApart(above: Line, line: Line, { format, settings }: TextInput): boolean {
  const { richText } = settings.text;
  const isTable = above.table !== undefined && !above.table.caption;
  if (!richText || above.list || isTable || line.list || line.table) {
    return false;
  }
  if (line.raw && above.raw) {
    return false;
  }
  const { style } = line;
  if (style === undefined || above.style === undefined) {
    return true;
  }
  const own = format.styles.get(style);
  if (style === above.style) {
    return style !== format.codeBlockStyle && own?.rawMarkup !== true;
  }
  return !(isCodeBlock(above.style, format) && isBareMarkup(own));
}

/**
 * Whether an empty line sets a list or a table apart from the line after it. With the conversion of
 * rich text, Scrivener 3.5.2 sets none after a table that starts its document.
 */
const apartAfter = (line: Line, next: Line, isBare: boolean) =>
  line.list ? !next.list : line.table?.blankAfter && !(isBare && !next.table);

/** Whether an empty line sets a list or a table apart from the line before it. */
const startsApart = (line: Line, previous: Line) =>
  line.list ? !previous.list : line.table?.blankBefore;

/** The settings that set two lines apart, in a compile that keeps the shapers. */
function apartShapers(above: Line, line: Line, { keepsShapers }: TextInput): Shaper[] {
  if (!keepsShapers) {
    return [];
  }
  if (above.table || line.table) {
    return [{ settings: ['text-to-markdown/tables'] }];
  }
  return [
    {
      settings: [
        above.list || line.list ? 'text-to-markdown/lists' : 'text-to-markdown/blank-line',
      ],
    },
  ];
}

/**
 * Between two lines go the empty lines of their paragraph spacing, next to an empty line too, as
 * Scrivener writes them. Otherwise an empty line sets lists and tables apart from the text next to
 * them, as MultiMarkdown needs, and with the conversion of rich text each paragraph from the next. A
 * table's caption takes the place of the empty line on its side.
 */
export function separateBlocks(written: WrittenLine[], input: TextInput): BoundText[] {
  const isConverted = input.settings.text.richText !== undefined;
  return written.flatMap(({ line, content: own }, index) => {
    const content = isConverted ? withEnds(own) : own;
    const previous = written[index - 1];
    if (previous === undefined) {
      return [content];
    }
    // Spacing before a line is inside its style's range when the line before is in that style too.
    const inRange = line.style !== undefined && line.style === previous.line.style;
    const marker = inRange ? line.marker : undefined;
    const before = markedLines(line.emptyBefore, marker, line.spacers);
    const { emptyAfter, marker: markerAbove, spacers } = previous.line;
    const spaced = [...markedLines(emptyAfter, markerAbove, spacers), ...before];
    const apartBy = apartShapers(previous.line, line, input);
    // An empty line, or a style suffix that ends in a line break, already leaves the empty line a
    // list needs.
    const apart =
      previous.content.text !== '' &&
      content.text !== '' &&
      (apartAfter(previous.line, line, index === 1 && isConverted) ||
        startsApart(line, previous.line) ||
        paragraphsApart(previous.line, line, input)) &&
      !previous.content.text.endsWith('\n');
    if (spaced.length === 0 && isConverted) {
      // The empty line of the conversion has the mark of a quote with no space after it.
      return [...(apart ? [shapedBy(gapLine(marker?.trimEnd()), apartBy)] : []), content];
    }
    if (spaced.length === 0) {
      return [...(apart ? markedLines(1, marker, apartBy) : []), content];
    }
    // The spacing of a quote has its mark, so it sets no list and no table apart.
    const isMarked = spaced.at(-1)!.text !== '';
    return [
      ...spaced,
      ...(isMarked && startsApart(line, previous.line) ? markedLines(1, '', apartBy) : []),
      content,
    ];
  });
}
