/** The marks inside and around the blocks of a file that the compile writes in a form of its own. */
import { movedLines } from './raw-lines.ts';
import { heldPlace } from './split-lists.ts';
import { fenceWords } from './fence-words.ts';
import type {
  Code,
  Emphasis,
  Heading,
  Link,
  Nodes,
  Parents,
  RootContent,
  Strong,
  Table,
  TableRow,
  Text,
} from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { escapeMarks, isEmphasisEscaped, unescapeMarks } from '../rtf/markdown-escapes.ts';
import { namedDefinition } from './link-references.ts';
import { tableLines, tableWords } from './table-style.ts';
import { isAsTyped, insideOf, isCrossed, isIn, meets, piecesOf, spanOf } from './typed-places.ts';
import type { MarkedPlace } from './character-runs.ts';
import type { FileReading } from './classify-constructs.ts';

/** Each form of Markdown that the compile writes otherwise. */
export const FORM_NAMES = [
  'items',
  'unmarked',
  'parted',
  'marked',
  'separators',
  'sections',
  'fewer',
  'more',
  'tightened',
  'spaces',
  'hardBreaks',
  'quotes',
  'bareQuotes',
  'levels',
  'wraps',
  'headings',
  'tables',
  'cellSpaces',
  'code',
  'looks',
  'lostLooks',
  'links',
  'lostLinks',
  'escapes',
  'unended',
  'moved',
  'footnotes',
  'noteSpaces',
  'punctuation',
  'unescaped',
  'layoutTexts',
] as const;

/** A form of Markdown that the compile writes otherwise. */
export type Form = (typeof FORM_NAMES)[number];

/** The lines of a file that have each form. */
export type FormLines = Partial<Record<Form, readonly number[] | undefined>>;

/** The lines that have a form. */
const linesOf = (lines: FormLines, form: Form): readonly number[] => lines[form] ?? [];

/** The lines of each form in more than one part of a file. */
export function joined(parts: readonly FormLines[]): FormLines {
  const all: FormLines = {};
  for (const form of FORM_NAMES) {
    all[form] = parts.flatMap((part) => linesOf(part, form));
  }
  return all;
}

/** The lines of each form in one read of a file that another read of it does not have. */
export function linesOnlyIn(one: FormLines, other: FormLines): FormLines {
  const only: FormLines = {};
  for (const form of FORM_NAMES) {
    const left = [...linesOf(other, form)];
    only[form] = linesOf(one, form).filter((line) => {
      const at = left.indexOf(line);
      return at === -1 || left.splice(at, 1).length === 0;
    });
  }
  return only;
}

/** The label of a footnote that a compile wrote. */
export const COMPILE_LABEL = /^(?:cf|fn)\d+$/;

/** A heading with hashes, a space, and its text on the same line. */
const HASHES = /^#{1,6} \S/;

/** A title with hashes and a space. The project keeps the spaces before its text. */
const TITLE = /^#{1,6} /;

/** The source of a node. */
const sourceOf = ({ body }: FileReading, { position }: Nodes) =>
  body.slice(position!.start.offset, position!.end.offset);

/**
 * The rows of a table that the compile writes with other spaces or dashes, and those with a cell
 * whose text starts with white space, which the compile takes away.
 */
function tableForms(read: FileReading, table: Table): FormLines {
  const first = table.position!.start.line;
  // The compile of rich text cuts the spaces at the ends of code in a cell.
  const isCut = ({ children }: TableRow) =>
    read.reading.escapes &&
    children.some((cell) =>
      cell.children.some((each) => each.type === 'inlineCode' && each.value !== each.value.trim()),
    );
  // The compile writes a cell for each column, also where the row leaves out the last ones.
  const isShort = ({ children }: TableRow) => children.length < table.children[0]!.children.length;
  const cut = table.children
    .filter((row) => isCut(row) || isShort(row))
    .map(({ position }) => position!.start.line);
  const { markdown = {} } = read.reading.model.format;
  const words = tableWords(read.body, table);
  const written = tableLines(words, markdown);
  const moved = sourceOf(read, table)
    .split('\n')
    .flatMap((row, at) => (row === written[at] ? [] : [first + at]));
  const cellSpaces = words.spaced.map((row) => table.children[row]!.position!.start.line);
  const tables = [...new Set([...moved, ...cut])].filter((line) => !cellSpaces.includes(line));
  return { tables, cellSpaces };
}

/** A line that starts with white space. */
const STARTS_SPACED = /^[ \t]/;

/** A line that ends in one space before the next line. */
const ENDS_SPACED = /[^ ] (?=\n)/;

/** The lines of a paragraph whose spaces Markdown leaves out. Those at a joined line's edge go with it. */
function cutSpaces(read: FileReading, node: RootContent, wraps: readonly number[]): number[] {
  const { start, end } = node.position!;
  // The indent of a paragraph in a list item is the item's.
  const text =
    heldPlace(node) === undefined
      ? read.body.slice(read.lineStarts[start.line - 1], end.offset)
      : movedLines(sourceOf(read, node), 1 - start.column);
  return text.split(/(?<=\n)/).flatMap((line, at) => {
    const number = start.line + at;
    const isCut =
      (STARTS_SPACED.test(line) && !wraps.includes(number)) ||
      (ENDS_SPACED.test(line) && !wraps.includes(number + 1));
    return isCut ? [number] : [];
  });
}

/** Whether the compile writes a heading's marks as the file has them. */
const keepsHeading = (read: FileReading, heading: Heading): boolean =>
  HASHES.test(sourceOf(read, heading));

/** The form of a title that the compile writes otherwise. It writes the title's text as it stands. */
const titleLines = (read: FileReading, heading: Heading): FormLines =>
  TITLE.test(sourceOf(read, heading)) ? {} : { headings: [heading.position!.start.line] };

/** Whether the compile writes a code block's fence as the file has it. */
function keepsFence(read: FileReading, code: Code): boolean {
  const { roles, model } = read.reading;
  const { prefix = '', suffix = '' } = model.format.styles.get(roles.code) ?? {};
  const written = `${prefix.replace(/\n$/, () => `${fenceWords(code)}\n`)}${code.value}${suffix}`;
  return written.trimEnd() === movedLines(sourceOf(read, code), 1 - code.position!.start.column);
}

/** The character that the compile writes bold or italic text with, if it writes any. */
function markOf({ model, roles, writing }: FileReading['reading'], type: 'strong' | 'emphasis') {
  const name = type === 'strong' ? roles.strong : roles.emphasis;
  const style = name === undefined ? undefined : model.format.styles.get(name);
  return style?.prefix?.at(0) ?? (writing.scripts ? '*' : undefined);
}

/** Where the own text of a block's paragraphs stands in the body. */
interface OwnText {
  /** Where that of each paragraph starts, after the text of its style. */
  textFroms: readonly number[];
  /** The places of text in styles that keep it as typed, with the text of those styles. */
  typed: readonly BlockPlace[];
  /** The runs of text in a character style that writes text around them. */
  runs: readonly MarkedPlace[];
}

/**
 * Whether text has the escapes that the compile writes. A quote's marks can start its lines, and the
 * text of a style can start its first.
 */
function isEscaped(read: FileReading, text: Text, { textFroms, typed }: OwnText): boolean {
  const { start, end } = spanOf(text);
  const pieces = piecesOf({ start, end }, typed);
  if (pieces.some(({ isTyped }) => isTyped)) {
    return pieces.every((piece) => {
      const source = read.body.slice(piece.start, piece.end);
      return piece.isTyped || escapeMarks(unescapeMarks(source)) === source;
    });
  }
  const from = textFroms.find((each) => each > start && each <= end);
  if (from !== undefined) {
    return escapeMarks(text.value).endsWith(read.body.slice(from, end));
  }
  const lines = sourceOf(read, text).split('\n');
  const written = escapeMarks(text.value).split('\n');
  return lines.every((line, at) => (at === 0 ? line === written[at] : line.endsWith(written[at]!)));
}

/**
 * Whether the definition of a link stands in another item. The text of a style reads by its own item
 * alone, so it holds such a link as the text that the file has.
 */
function isDefinedApart({ definitions, itemAt }: FileReading, link: Link): boolean {
  const at = definitions.get(namedDefinition(link));
  return at !== undefined && itemAt(at) !== itemAt(link.position!.start.offset!);
}

/** Whether text has the escapes of a star and an underscore that the compile writes. */
const hasEmphasisEscapes = ({ body }: FileReading, text: Text, typed: OwnText['typed']): boolean =>
  piecesOf(spanOf(text), typed).every(
    (piece) => piece.isTyped || isEmphasisEscaped(body.slice(piece.start, piece.end)),
  );

/** Whether the marks of a node are some of those that the style of a run writes, as in `***x***`. */
const areRuns = (node: Parents, run: MarkedPlace): boolean =>
  isIn(spanOf(node), run) && isIn(run.own, insideOf(node));

/** Whether a node stands in part of a run, or with part of one, so that its marks part the run. */
const partsRun = (node: Parents, runs: OwnText['runs']): boolean =>
  runs.some(
    (run) => meets(spanOf(node), run) && !isIn(spanOf(node), run.own) && !areRuns(node, run),
  );

/** Whether a link stands in a run, which the compile then writes the text of the style in again. */
const standsInRun = (link: Link, runs: OwnText['runs']): boolean =>
  link.children.length > 0 &&
  runs.some((run) => meets(spanOf(link), run) && !isIn(run, insideOf(link)));

/** Whether a node has bold or italic text in it. */
const holdsLook = (node: Nodes): boolean =>
  'children' in node &&
  node.children.some(
    (each) => each.type === 'strong' || each.type === 'emphasis' || holdsLook(each),
  );

/** Whether bold or italic text has a link in it. The compile writes the marks inside the link. */
const holdsLink = (node: Nodes): boolean =>
  'children' in node && node.children.some((each) => each.type === 'link' || holdsLink(each));

/** Whether all the text of a link is in one look inside it, whose marks the compile writes around it. */
const standsAroundLook = ({ reading }: FileReading, { children }: Link): boolean =>
  reading.model.format.markdown?.looksAroundCode === true &&
  children.length === 1 &&
  (children[0]!.type === 'strong' || children[0]!.type === 'emphasis');

/** Whether all the text in bold or italics is struck-through code, whose tildes the compile writes outside. */
const standsAroundStruckCode = ({ children }: Emphasis | Strong): boolean =>
  children.length === 1 &&
  children[0]!.type === 'delete' &&
  children[0].children.every(({ type }) => type === 'inlineCode');

/** The lines inside a block that the compile writes in another form, for one node and those in it. */
function inlineLines(read: FileReading, node: Nodes, own: OwnText): FormLines[] {
  const { textFroms, typed, runs } = own;
  const { reading, body } = read;
  const { line, offset } = node.position!.start;
  const inner =
    'children' in node ? node.children.flatMap((child) => inlineLines(read, child, own)) : [];
  if (isAsTyped(node, typed)) {
    return [];
  }
  if (isCrossed(node, typed)) {
    return reading.escapes || reading.writing.escapesEmphasis ? [{ escapes: [line] }] : [];
  }
  switch (node.type) {
    case 'strong':
    case 'emphasis': {
      const mark = markOf(reading, node.type);
      // Marks that stand around the own text of a paragraph are its style's.
      const isStyles = textFroms.some(
        (from) => from > offset! && from < node.position!.end.offset!,
      );
      if (isStyles) {
        return inner;
      }
      // Text as typed takes no marks, so they stand around the text beside it, if any.
      const pieces = piecesOf(insideOf(node), typed);
      if (mark !== undefined && pieces.some(({ isTyped }) => isTyped)) {
        const isLost = pieces.every(({ isTyped }) => isTyped);
        return [...inner, isLost ? { lostLooks: [line] } : { looks: [line] }];
      }
      const { settings, format } = reading.model;
      const isParted =
        partsRun(node, runs) ||
        (!format.markdown?.looksAroundCode &&
          ((settings.text.convertLinks && holdsLink(node)) ||
            (node.children.length > 1 && holdsLook(node)))) ||
        (format.markdown?.looksAroundCode === true && standsAroundStruckCode(node));
      if (mark === body[offset!] && !isParted) {
        return inner;
      }
      return [...inner, mark === undefined ? { lostLooks: [line] } : { looks: [line] }];
    }
    case 'link':
      if (textFroms.length > 0 && isDefinedApart(read, node)) {
        // The brackets are text here, whose marks the compile escapes.
        const takesEscapes =
          reading.escapes ||
          (reading.writing.escapesEmphasis && !isEmphasisEscaped(sourceOf(read, node)));
        return takesEscapes ? [{ escapes: [line] }] : [];
      }
      if (!reading.model.settings.text.convertLinks) {
        return [...inner, { lostLinks: [line] }];
      }
      return [
        ...inner,
        ...(standsAroundLook(read, node) ? [{ looks: [line] }] : []),
        ...(sourceOf(read, node).endsWith(`](${node.url})`) && !standsInRun(node, runs)
          ? []
          : [{ links: [line] }]),
      ];
    case 'text':
      return (reading.escapes && !isEscaped(read, node, own)) ||
        (reading.writing.escapesEmphasis && !hasEmphasisEscapes(read, node, typed))
        ? [{ escapes: [line] }]
        : [];
    default:
      return inner;
  }
}

/**
 * The lines of a block whose marks the compile writes in another form, by the form.
 *
 * @param read - The file.
 * @param node - The block.
 * @param options - The title of a section, where the block is one, and its paragraphs' own text, and
 *   the lines that an ingest joins.
 */
export function markLines(
  read: FileReading,
  node: RootContent,
  {
    title,
    textFroms,
    typed,
    runs,
    wraps,
  }: OwnText & { title: string | undefined; wraps: readonly number[] },
): FormLines {
  const { line } = node.position!.start;
  if (title !== undefined) {
    return node.type === 'heading' ? titleLines(read, node) : {};
  }
  const inline = inlineLines(read, node, { textFroms, typed, runs });
  switch (node.type) {
    case 'heading':
      return joined([...inline, keepsHeading(read, node) ? {} : { headings: [line] }]);
    case 'table':
      return joined([...inline, tableForms(read, node)]);
    case 'code':
      return keepsFence(read, node) ? {} : { code: [line] };
    case 'paragraph':
      return joined([...inline, { spaces: cutSpaces(read, node, wraps) }]);
    default:
      return joined(inline);
  }
}
