import type { Shaper } from '../rtf/shaper.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { shapedBy } from '../compile/shapers.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { CompileSettings } from '../compile/compile-settings.ts';
import type { DocumentReads, DocumentText } from './document.ts';
import { runsIn } from '../rtf/markup.ts';
import { fencedStyles } from '../compile/code-fences.ts';
import type { FenceEnd, IncludedFences } from '../compile/code-fences.ts';
import { fenceEndsIn } from './fence-ends.ts';
import type { BinderIndex, Project } from '../project/project.ts';
import type { MissingImage } from './compiled-images.ts';
import { resolveDocument } from './resolve-document.ts';
import type {
  MarkupInput,
  MarkupOptions,
  ResolvedNode,
  ResolvedParagraph,
} from './resolve-markup.ts';
import {
  countAfter,
  isBlank,
  markup,
  NO_NOTES,
  serialize,
  uppercaseWords,
} from '../compile/output.ts';
import type { Footnote, NoteCount, OutputNode } from '../compile/output.ts';
import { emptyUnder, spacingLines } from './paragraph-spacing.ts';
import { withHeldEnd } from './held-end.ts';
import { spacingOf } from '../compile/sample-spacing.ts';
import { noteHyphenHeading } from './hyphen-headings.ts';
import { markedLines, separateBlocks } from './separate-blocks.ts';
import { buildParagraph } from './paragraph.ts';
import { formatLookStyles } from './unwritten-looks.ts';
import { paragraphLook } from '../edit/edit-pieces.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { headingHashes, paragraphLine } from './text-line.ts';
import { separateInStyle, withSeparator } from './blank-lines.ts';
import type { LookedDocument } from '../compile/left-out.ts';
import { documentLeftOut } from './text-left-out.ts';
import type { TypedLine } from './unwritten-text.ts';
import { inLayoutStyles } from './layout-text-style.ts';
import type { LayoutStyle } from './layout-text-style.ts';
import { endMarkup, lineMarker, namedStyle } from './paragraph-styles.ts';
import type { NamedStyle, OpenStyles, StyleEnvironment } from './paragraph-styles.ts';
import { ListCounts, writtenItem } from './list-counts.ts';
import { heldColumns } from './held-indent.ts';
import { renderTable, unconvertedTables } from './markdown-table.ts';
import { endTrimmed } from './trailing-space.ts';
import type { TableLine } from './markdown-table.ts';
import { withCaptions } from './image-captions.ts';
import { StyleEnds } from './table-cells.ts';
import { captionTest, pushLine, pushTable, tableRows } from './table-lines.ts';

/** The project's compile options that change a document's text. */
export interface TextOptions extends MarkupOptions {
  /** Whether the compile writes tables and lists as MultiMarkdown. */
  convertLists: boolean;
  /** Whether the whitespace at the end of a document's text goes. */
  removeTrailingWhitespace?: boolean;
}

/** What the render of a document reads from the compile. */
export interface TextInput extends MarkupInput {
  project: Pick<Project, 'dir' | 'files' | 'styles'>;
  format: CompileFormat;
  settings: { text: TextOptions } & Pick<CompileSettings, 'backLinks'>;
  /** Where it reads the documents that others include. */
  documents: { promises: Pick<DocumentReads, 'text'> };
  index: Pick<BinderIndex, 'byId' | 'byTitle'>;
  /** The field of the item that the document is, where it is not the item's text. */
  field?: 'notes';
  /** Takes the looks that the compile leaves out of a document, without the text that it deletes. */
  takeLooks?: (document: DocumentText, place: LookedDocument) => void;
  /** Marks each range of the text with the settings that shaped it. */
  keepsShapers?: true;
  /** Hears that a line of hyphens in the text makes a heading of the text above it. */
  takeHyphenHeading?: () => void;
}

/** What a section layout sets for the text it holds. */
export interface TextLayout {
  /** Replaces each empty line. */
  blankLineSeparator?: string;
  /** An empty line in a paragraph style stays empty, as one the writer meant. */
  ignoreStyledBlankLines?: boolean;
  /** The format styles that the layout puts the text in. */
  styles?: LayoutStyle;
  /** The text is a document's own, whose trailing whitespace the project's option takes out. */
  endsDocument?: true;
  /** Other text can follow the document's own on its last line. */
  textFollows?: true;
  /** How many of the text's first words it sets in capitals. */
  uppercasedWords?: number;
  /** The first paragraph's spacing, when a layout prefix runs into it: the prefix's own. */
  leadSpacing?: ResolvedParagraph['spacing'];
  /** The line of the section that the text goes under: a subtitle, or the ID of the item. */
  under?: 'subtitle' | 'identifier' | undefined;
  /** The spacing the layout's overridden formatting gives text in no style. */
  textSpacing?: ResolvedParagraph['spacing'];
  /** The ID of the layout, which its settings go by in a compile that keeps the shapers. */
  shapedAs?: string;
}

/**
 * Compiled text: nothing when there was nothing to compile, its footnotes in order, and the
 * Scrivener markup that it writes out as it is, as Scrivener does.
 */
export interface Rendered {
  text: BoundText | undefined;
  notes: Footnote[];
  leftAsWritten: string[];
  /** Each linked image whose file is not there, which the text writes as missing. */
  missingImages: MissingImage[];
  /**
   * The lines in a fenced code style of the format that end its fence early: the item's own, then
   * those of each document an include link brings in, which say which document. A paragraph that
   * includes another document's text is not one of the item's own lines.
   */
  fenceEnds: FenceEnd[];
}

/** A line of the compiled text: a paragraph, or a table with any caption. */
export interface Line extends TypedLine {
  nodes: OutputNode[];
  list: boolean;
  /** Its place in its list, where it is an item. */
  item?: { level: number; isNumbered: boolean };
  /** Set for a table. `nodes` then follow the table and its caption. */
  table?: TableLine;
  /** Which of the document's paragraphs it is, when it is one and only one. */
  source?: number;
  /** Whether all of it is raw markup, by its Preserve Formatting. */
  raw?: true;
  /** Its HTML header level, which makes it a heading. */
  heading?: number;
  /** Whether a paragraph style starts in it. */
  opens?: true;
  /** Whether its paragraph style goes on after it. */
  goesOn?: true;
  /** The empty lines its paragraph spacing comes to, when the format converts that. */
  emptyBefore?: number;
  emptyAfter?: number;
  /**
   * The line marker of its style, which starts each empty line of its spacing inside the style's
   * range. A style's markup goes on each line of its range.
   */
  marker?: string;
  /** The settings that shaped the whole of it, in a compile that keeps them. */
  shapers?: Shaper[];
  /** The settings that its empty lines come from, in such a compile. */
  spacers?: Shaper[];
}

/**
 * The text of the document's lines, with their footnotes numbered after `notesBefore`, and where
 * its fenced code ends. Given the binder ID of the `item` it is the text of, each paragraph's
 * compiled form says so.
 */
function writeLines(
  lines: Line[],
  layout: TextLayout,
  notesBefore: NoteCount,
  item: string | undefined,
  document: DocumentText,
  included: IncludedFences,
  input: TextInput,
): Omit<Rendered, 'leftAsWritten' | 'missingImages'> {
  let wordsLeft = layout.uppercasedWords ?? 0;
  for (const line of lines) {
    const words = wordsLeft;
    wordsLeft = uppercaseWords(line.nodes, wordsLeft);
    if (layout.shapedAs !== undefined && wordsLeft < words) {
      const settings = ['section-layouts/uppercase-words' as const];
      // Only a paragraph has words here, and its line has shapers wherever the layout has its ID.
      line.shapers!.push({ layout: layout.shapedAs, settings });
    }
  }
  // In order, so that the footnotes number in the order that they appear.
  const notes: Footnote[] = [];
  const rawLines = lines.filter(
    ({ raw, style = '' }) => raw || input.format.styles.get(style)?.rawMarkup === true,
  );
  const rawSources = new Set(rawLines.map(({ source }) => source));
  const sourced = (content: BoundText, source: number | undefined) =>
    item !== undefined && source !== undefined
      ? BoundText.source(content, item, source, {
          ...(document.paragraphs[source]!.content.some(runsIn) && { runsIn: true }),
          ...(rawSources.has(source) && { isRaw: true }),
        })
      : content;
  const write = (nodes: OutputNode[]) => {
    const written = serialize(nodes, countAfter(notesBefore, notes), sourced);
    notes.push(...written.notes);
    return written.text;
  };
  const written = withCaptions(lines, input).map((line) => {
    if (!line.table) {
      const nodes = write(line.nodes);
      const content = line.list ? BoundText.listLine(nodes) : nodes;
      return { line, content: shapedBy(sourced(content, line.source), line.shapers, true) };
    }
    // A caption goes under the table, wherever it was. One above goes out first, as it was.
    const { caption } = line.table;
    const captionOf = ({ nodes, source }: NonNullable<TableLine['caption']>) =>
      sourced(write(nodes), source);
    const above = caption?.above ? captionOf(caption) : undefined;
    const table = renderTable(line.table.rows, write, sourced, input.format.markdown);
    const captionText = above ?? (caption && captionOf(caption));
    const under = captionText ? ['\n[', captionText, ']'] : [];
    const content = BoundText.join([
      wholeTable(BoundText.join([table, ...under]), input),
      write(line.nodes),
    ]);
    const shapers = input.keepsShapers && tableShapers(caption !== undefined);
    return { line, content: shapedBy(content, shapers || undefined, true) };
  });
  noteHyphenHeading(written, rawSources, input);
  // The last paragraph's spacing after it goes out too, after the text, and so out of its style.
  const last = withHeldEnd(written, layout, input);
  const spacedEnd = last?.content.text
    ? BoundText.join(
        markedLines(last.line.emptyAfter, '', last.line.spacers).map((empty) =>
          BoundText.join(['\n', empty]),
        ),
      )
    : '';
  const [first] = written;
  const spacedStart = first?.content.text ? '\n'.repeat(emptyUnder(first.line, layout.under)) : '';
  const text =
    lines.length === 0
      ? undefined
      : BoundText.join([
          spacedStart,
          BoundText.join(separateBlocks(written, input), '\n'),
          spacedEnd,
        ]);
  const fenceEnds = fenceEndsIn(lines, document, included);
  return { text, notes, fenceEnds: [...fenceEnds, ...included.ends] };
}

/** A document's paragraphs, with its tables as plain paragraphs where the compile converts none. */
async function textParagraphs(
  document: DocumentText,
  input: TextInput,
  included: IncludedFences,
): Promise<ResolvedParagraph[]> {
  const resolved = await resolveDocument(document, input, [], included);
  if (input.settings.text.convertLists) {
    return resolved;
  }
  return unconvertedTables(resolved, (index) => spacingOf(document.paragraphs[index]!));
}

/** The empty lines of the spacing after a cell's paragraph, each with the mark of its style. */
function cellSpacing(
  { nodes, style }: BuiltParagraph,
  editor: ResolvedParagraph['spacing'],
  format: CompileFormat,
  layout: TextLayout,
): OutputNode[] {
  if (!format.paragraphSpacing || isBlank(nodes)) {
    return [];
  }
  const { after } = spacingLines(format, layout, style, editor);
  const marker = style === undefined ? '' : lineMarker(style, format);
  return Array.from({ length: after }, () => markup(`\n${marker}`));
}

/**
 * A document's text as the compile emits it, before placeholders and transformations. It is
 * nothing when it has no paragraphs. A paragraph whose text a character style deletes is still
 * there. The numbers of its footnotes start after the compile's `notesBefore`. Given the binder
 * ID of the `item` it is the text of, each paragraph's compiled form says so.
 *
 * @throws Error When the read of a document that it includes fails, which names its file.
 */
export async function renderText(
  document: DocumentText,
  input: TextInput,
  layout: TextLayout = {},
  notesBefore: NoteCount = NO_NOTES,
  item?: string,
): Promise<Rendered> {
  const { format } = input;
  const kept: Pick<Rendered, 'leftAsWritten' | 'missingImages'> = {
    leftAsWritten: [],
    missingImages: [],
  };
  const counts = new ListCounts(format.markdown);
  const styleOf: StyleEnvironment['styleOf'] = (name, scope) =>
    heldColumns(namedStyle(name, input, scope), counts.levels, format.markdown);
  const lines: Line[] = [];
  const ends = new StyleEnds(lines);
  const included: IncludedFences = {
    styles: item === undefined ? new Map<string, string>() : fencedStyles(format),
    ends: [],
  };
  const read = { ...input, missingImages: kept.missingImages };
  const { paragraphs, textStyle } = inLayoutStyles(
    endTrimmed(await textParagraphs(document, read, included), input, layout),
    layout.styles,
    input,
  );
  const { environment, typed } = environmentsOf(input, styleOf, textStyle, layout);
  // The styles open from one paragraph to the next.
  let open: OpenStyles = { paragraph: environment.textStyle, character: undefined };
  const render = ({ nodes, raw, list }: Omit<ResolvedParagraph, 'row'>, isLine: boolean) => {
    const kind = { isLine, isItem: list !== undefined };
    const built = buildParagraph(nodes, open, raw ? typed : environment, kind);
    open = built.open;
    for (const suffix of built.suffixesBefore) {
      ends.end(suffix);
    }
    ends.takeLine(isLine);
    kept.leftAsWritten.push(...built.leftAsWritten);
    return built;
  };
  const renderCell = (nodes: ResolvedNode[], source: number | undefined) => {
    ends.check(nodes, styleOf);
    const built = render({ nodes }, false);
    ends.takeCell(nodes, built.nodes);
    const spacing = source === undefined ? undefined : spacingOf(document.paragraphs[source]!);
    built.nodes.push(...cellSpacing(built, spacing, format, layout));
    return built.nodes;
  };

  const isCaption = captionTest(format);
  let tableBelow: TableLine | undefined;
  const inStyle: Line[] = [];

  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index]!;
    if (paragraph.row) {
      const rows = tableRows(paragraphs, index);
      index += rows.length - 1;
      counts.end();
      ends.startTable(open.paragraph !== undefined);
      tableBelow = pushTable(rows, lines, input, renderCell);
      continue;
    }
    const run = render(paragraph, !paragraph.fromCell);
    if (run.deleted && isBlank(run.nodes)) {
      continue;
    }
    const line = paragraphLine(paragraph, run, input, layout, index === 0);
    if (line.list) {
      const listed = writtenItem(paragraph.list!, run, input);
      line.nodes = counts.item(listed, run, lines.at(-1)?.list === true);
    } else {
      counts.block(run.style, isRawIn(format, run.style) || isBlank(run.nodes));
      line.nodes = withSeparator(layout, line, run.style, paragraph, inStyle);
      line.nodes.unshift(...headingHashes(line, input));
    }
    const isAboveTable = paragraphs[index + 1]?.row !== undefined;
    pushLine(line, lines, isCaption(line) ? tableBelow : undefined, isAboveTable);
    tableBelow = undefined;
  }
  if (open.paragraph && !staysOpen(open.paragraph, layout)) {
    ends.end(endMarkup('suffix', open.paragraph, environment));
  }
  separateInStyle(lines, inStyle, layout);
  documentLeftOut(lines, input);
  return { ...writeLines(lines, layout, notesBefore, item, document, included, input), ...kept };
}

/** Whether a style of the format treats its text as raw markup. */
const isRawIn = ({ styles }: Pick<CompileFormat, 'styles'>, style = ''): boolean =>
  styles.get(style)?.rawMarkup === true;

/** Whether a text ends without the suffix of its paragraph style, as its layout has it. */
const staysOpen = ({ name }: NamedStyle, { styles }: TextLayout): boolean =>
  styles?.leavesOpen === true && name === styles.paragraph;

/** The setting that puts a layout's text in its styles, in a compile that keeps the shapers. */
const layoutShaper = ({ shapedAs, styles }: TextLayout): Shaper | undefined =>
  shapedAs !== undefined && styles ? { layout: shapedAs, settings: [styles.setting] } : undefined;

/** A table with its caption, with a mark where the compile sets it apart from the next section. */
const wholeTable = (table: BoundText, { format }: TextInput): BoundText =>
  format.markdown?.tablesApart ? BoundText.marked(table, { kind: 'table' }) : table;

/** The settings that write a table, with its caption where it has one. */
const tableShapers = (hasCaption: boolean): Shaper[] => [
  { settings: ['text-to-markdown/tables'] },
  ...(hasCaption ? [{ settings: ['markdown-options/table-caption-style' as const] }] : []),
];

/**
 * What the build of paragraphs reads, and the same for raw markup: that stays as typed, and so does
 * what the styles in it write.
 */
function environmentsOf(
  input: TextInput,
  styleOf: StyleEnvironment['styleOf'],
  textStyle: StyleEnvironment['textStyle'],
  layout: TextLayout,
): { environment: StyleEnvironment; typed: StyleEnvironment } {
  const { project, format, leftOut, settings, keepsShapers } = input;
  const by = layoutShaper(layout);
  const environment: StyleEnvironment = {
    format,
    styleOf,
    textStyle: textStyle && by ? { ...textStyle, by } : textStyle,
    leftOut,
    ...(keepsShapers ? { keepsShapers } : {}),
    ...(by ? { layoutShaper: by } : {}),
    ...(format.markdown?.looksAroundCode
      ? {
          aroundCode: {
            styles: formatLookStyles({ project, format, settings }),
            lookOf: (style) => paragraphLook(project, style),
          },
        }
      : {}),
  };
  const { richText } = settings.text;
  return richText
    ? {
        environment: { ...environment, richText },
        typed: { ...environment, richText: { ...richText, escape: false, isRaw: true } },
      }
    : { environment, typed: environment };
}
