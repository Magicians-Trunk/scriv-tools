/**
 * The inline constructs of a paragraph or heading, for the classification of a folder: the code,
 * bold and italic text, by what its Markdown means, and the runs of text in a character style, by
 * the text that the style writes around its own. Each has its place in the file.
 */
import type { PhrasingContent, RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { rowsBack } from '../compile/text-steps-back.ts';
import { characterRuns, withoutKeysBeside } from './character-runs.ts';
import type { ClassifiedConstruct, FileReading, FoundConstruct } from './classify-constructs.ts';
import type { Opening } from './classify-steps.ts';
import { tagStyleOf } from './inline-tags.ts';
import { tagsIn } from './tag-places.ts';
import { placeAtBack, placesBack } from './places-back.ts';
import type { StyleRoles } from './style-mapping.ts';
import { isWrittenBack } from './styled-text.ts';

/**
 * The kinds of inline constructs, which style text inside a block and give the block none: a
 * `text` construct is a run in a character style.
 */
export const INLINE: ReadonlySet<ClassifiedConstruct['kind']> = new Set([
  'inlineCode',
  'strong',
  'emphasis',
  'text',
]);

/** Where a node is in the file, by character offset, from where the body starts. */
export function placeOf(node: { position?: RootContent['position'] }, from: number): BlockPlace {
  return { start: from + node.position!.start.offset!, end: from + node.position!.end.offset! };
}

/** A node's Markdown, from the start of its first line to its end. */
export function lineOf(read: FileReading, node: { position?: RootContent['position'] }): string {
  const { start, end } = node.position!;
  return read.body.slice(read.lineStarts[start.line - 1], end.offset);
}

/** Where a node's line starts in the file. */
export const lineStart = (read: FileReading, node: { position?: RootContent['position'] }) =>
  read.from + read.lineStarts[node.position!.start.line - 1]!;

/** The styles that inline Markdown means: code, bold and italic. */
function inlineStyle(node: PhrasingContent, roles: StyleRoles): string | undefined {
  switch (node.type) {
    case 'inlineCode':
      return roles.codeSpan;
    case 'strong':
      return roles.strong;
    default:
      return roles.emphasis;
  }
}

/** The inline constructs that mean a style, in reading order, those inside them after. */
export function inlineConstructs(
  read: FileReading,
  nodes: readonly PhrasingContent[],
): FoundConstruct[] {
  return nodes.flatMap((node): FoundConstruct[] => {
    const inner = 'children' in node ? inlineConstructs(read, node.children) : [];
    if (node.type !== 'inlineCode' && node.type !== 'strong' && node.type !== 'emphasis') {
      return inner;
    }
    const { escapes, marked, roles } = read.reading;
    const isChanged = node.type === 'inlineCode' && !isWrittenBack(node, read.body);
    // Text as typed holds such a code span with its backticks, in no style.
    if (isChanged && !escapes) {
      return [];
    }
    const style = inlineStyle(node, roles);
    const construct: ClassifiedConstruct = {
      kind: node.type,
      place: placeOf(node, read.from),
      style: { by: 'markdown', ...(style === undefined ? {} : { style }) },
    };
    const { start, end } = node.position!;
    const line = `Line ${start.line + read.linesBefore}`;
    const written = read.body.slice(start.offset, end.offset);
    const otherwise =
      isChanged && marked.has(roles.codeSpan)
        ? `${line}: the compile writes the code span ${written} with other spaces or backticks.`
        : undefined;
    return [
      { construct, matched: [], ...(otherwise === undefined ? {} : { otherwise }) },
      ...inner,
    ];
  });
}

/** The marks of bold and italic text, which the Markdown reader reads with its own rules. */
const MARKDOWN_MARKS: ReadonlySet<string> = new Set(['*', '_', '**', '__']);

/** Whether a character style writes Markdown's own bold or italic marks around its text. */
const isMarkdownMark = ({ text, closing }: Opening) => text === closing && MARKDOWN_MARKS.has(text);

/** The places of the inline code under nodes, which no other style's text can start or end in. */
const codePlaces = (nodes: readonly PhrasingContent[], from: number): BlockPlace[] =>
  nodes.flatMap((node) => {
    if (node.type === 'inlineCode') {
      return [placeOf(node, from)];
    }
    return 'children' in node ? codePlaces(node.children, from) : [];
  });

/**
 * The runs of text in a character style in a paragraph or heading. Each takes its place in the
 * file from its place run back. A run whose edge falls inside a match that a replacement turned
 * back has no place in the file, and is left out.
 */
export function characterConstructs(
  read: FileReading,
  node: Extract<RootContent, { type: 'paragraph' | 'heading' }>,
): FoundConstruct[] {
  const { reading } = read;
  const line = lineOf(read, node);
  const { back, backOf } = placesBack(line, rowsBack(reading.chain, reading.model));
  const from = lineStart(read, node);
  const characters = reading.characters.filter((opening) => !isMarkdownMark(opening));
  const inCode = codePlaces(node.children, read.from);
  const tags = tagsIn(node.children).map((tag) => {
    const place = placeOf(tag, read.from);
    return { start: backOf(place.start - from), end: backOf(place.end - from) };
  });
  const all = characterRuns(characters, back, { tags });
  const runs =
    tagStyleOf(reading.model.format) === undefined ? all : withoutKeysBeside(all, characters);
  return runs.flatMap(({ style, start, end }) => {
    const { text, closing } = characters.find((opening) => opening.style === style)!;
    const edges = [
      placeAtBack(backOf, line.length, start, 'first'),
      placeAtBack(backOf, line.length, start + text.length, 'first'),
      placeAtBack(backOf, line.length, end - closing.length, 'last'),
      placeAtBack(backOf, line.length, end, 'last'),
    ];
    if (edges.includes(undefined)) {
      return [];
    }
    const [first, own, ownEnd, last] = edges.map((edge) => from + edge!);
    if (inCode.some((code) => first! < code.end && code.start < last!)) {
      return [];
    }
    const construct: ClassifiedConstruct = {
      kind: 'text',
      place: { start: first!, end: last! },
      style: { by: 'format', style },
      textFrom: own!,
      textTo: ownEnd!,
    };
    return [{ construct, matched: [] }];
  });
}
