/**
 * A document's paragraphs as the compile reads them: its markup resolved, and each document an
 * include link names set in place of the link.
 */
import { backLinkLines } from '../compile/back-links.ts';
import { fenceEnd } from '../compile/code-fences.ts';
import type { FenceEnd, IncludedFences } from '../compile/code-fences.ts';
import type { DocumentText } from './document.ts';
import type { TextInput } from './document-text.ts';
import { fenceLineIn, isFenceLineName } from '../markdown/fence-words.ts';
import { groupParagraphs } from './grouping.ts';
import type { Grouped, GroupedCell } from './grouping.ts';
import { linkedItem } from '../compile/lost-links.ts';
import { spacingOf } from '../compile/sample-spacing.ts';
import { linkedAlone, resolveAcross, resolveMarkup } from './resolve-markup.ts';
import { notesAcross } from './notes-across.ts';
import { gatherSpans, isSpanned } from './spans-across.ts';
import type {
  Includes,
  MarkupPlace,
  ResolvedCell,
  ResolvedNode,
  ResolvedParagraph,
} from './resolve-markup.ts';
import { headingTagOf, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { struckOut } from '../rtf/struck-text.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { partsText, readPlaceholders } from '../compile/placeholder-syntax.ts';
import { includedTitle } from './link-placeholders.ts';
import { includedLines } from './included-files.ts';
import { inlineIncludes } from './inline-includes.ts';
import { spliceIncludes } from './splice-includes.ts';
import { withLastRowPlain } from './markdown-table.ts';
import { withoutTrailingSpace } from './trailing-space.ts';
import type { LeftOut, LookedDocument } from '../compile/left-out.ts';

/**
 * The paragraph style a paragraph's text starts in, and the one open after the paragraph, given
 * the one open before it.
 */
function paragraphStyle(nodes: ResolvedNode[], before: string | undefined) {
  let open = before;
  let start: { style: string | undefined } | undefined;
  for (const node of nodes) {
    if (node.kind !== 'style') {
      start ??= { style: open };
    } else if (node.scope === 'paragraph') {
      open = node.closing ? undefined : node.name;
    }
  }
  return { starts: start?.style, open };
}

/** Whether all the words of a paragraph are in this style of what a code block's fence says. */
function isFenceLine(nodes: readonly ResolvedNode[], fenceLine: string): boolean {
  let style: string | undefined;
  for (const node of nodes) {
    if (node.kind === 'style' && node.scope === 'character') {
      style = node.closing ? undefined : node.name;
    } else if (node.kind === 'text' && node.text.trim() !== '' && style !== fenceLine) {
      return false;
    }
  }
  return true;
}

/** Where a line of a fenced code style is, and the document that an include link brought it in from. */
type FencePlace = Pick<FenceEnd, 'line' | 'style'> & { included: string | undefined };

/**
 * The first line of a code block that goes on its fence, where it breaks the fence, or where it is not
 * in the style of what a fence says.
 */
const fenceLineFault = (
  nodes: readonly ResolvedNode[],
  inner: string,
  { included, ...place }: FencePlace,
): FenceEnd[] =>
  inner.includes('`')
    ? [{ ...place, inner, breaksFence: true, ...(included === undefined ? {} : { included }) }]
    : inner.trim() === '' || isFenceLine(nodes, fenceLineIn(place.style))
      ? []
      : [{ ...place, inner, isUnmarked: true, ...(included === undefined ? {} : { included }) }];

/** The line of an included document that ends its fenced code style's fence early, if it does. */
function includedEnd(text: string, fence: string, { included, ...place }: FencePlace): FenceEnd[] {
  const inner = included === undefined ? undefined : fenceEnd(text, fence);
  return inner === undefined ? [] : [{ ...place, inner, included: included! }];
}

/** The markup of an included document: which one it is, and where what it asks for goes. */
const includedIn = (input: TextInput, included: string | undefined) =>
  included === undefined
    ? { included }
    : { included, ...(input.leftOut ? { leftOut: input.leftOut.in(included) } : {}) };

/** How the compile writes annotations. */
function annotationsOf({ format, settings }: TextInput): 'removed' | 'marked' | 'html' {
  if (settings.text.removeAnnotations) {
    return 'removed';
  }
  return format.htmlAnnotations ? 'html' : 'marked';
}

/** What the compile writes at each part of the comments and linked footnotes across paragraphs. */
const notePartsOf = (
  paragraphs: readonly Grouped<MarkupNode[]>[],
  { format, settings }: TextInput,
): ReturnType<typeof notesAcross> =>
  notesAcross(paragraphs, {
    lists: settings.text.convertLists,
    // Scrivener 3.5.2 repeats a note in each cell where the format converts paragraph spacing.
    cells: settings.text.convertLists && !format.paragraphSpacing,
  });

/** The HTML header level of a paragraph that is a heading. */
function headingOf(content: MarkupNode[]): Pick<ResolvedParagraph, 'heading'> {
  const tag = content.map((node) => headingTagOf(node)).find((each) => each?.closing === false);
  return tag ? { heading: tag.level } : {};
}

/** Whether all that a paragraph holds is in Preserve Formatting, the markers of its styles aside. */
function rawOf(content: MarkupNode[]): Pick<ResolvedParagraph, 'raw'> {
  const held = content.filter(({ kind }) => kind !== 'style' && kind !== 'tag');
  return held.length > 0 && held.every(({ kind }) => kind === 'preserved') ? { raw: true } : {};
}

/**
 * A table's row, resolved for the compile.
 *
 * @param cells - Its cells.
 * @param isOwn - Whether the row is of the document that compiles, and not of one that it includes.
 * @param resolve - Resolves the markup of a cell.
 */
async function resolvedRow(
  cells: readonly GroupedCell<MarkupNode[]>[],
  isOwn: boolean,
  resolve: (nodes: MarkupNode[], place: MarkupPlace) => Promise<ResolvedNode[]>,
): Promise<ResolvedCell[]> {
  const row: ResolvedCell[] = [];
  for (const { paragraphs, ...cell } of cells) {
    const resolved: ResolvedNode[][] = [];
    for (const nodes of paragraphs) {
      resolved.push(inlineIncludes(await resolve(nodes, 'cell'), 'a table cell'));
    }
    row.push({ ...cell, indices: isOwn ? cell.indices : [], paragraphs: resolved });
  }
  return row;
}

/**
 * A document's paragraphs, resolved for the compile, with each included document's paragraphs
 * in place of the link that includes it. Each line of an included document that ends its fenced
 * code style's fence early goes into `fences`. It resolves one paragraph after another, since a
 * paragraph style can stay open from one to the next.
 *
 * @throws Error When the read of an included document fails, which names its file.
 */
export async function resolveDocument(
  document: DocumentText,
  input: TextInput,
  including: string[],
  fences: IncludedFences,
): Promise<ResolvedParagraph[]> {
  const options = input.settings.text;
  const includedAs = including.at(-1);
  const read = options.deleteStruckThrough ? withoutStruck(document) : document;
  input.takeLooks?.(read, lookedAt(input, includedAs));
  const paragraphsRead = groupParagraphs(read, []);
  const markupInput = {
    ...input,
    ...includedIn(input, includedAs),
    noteParts: notePartsOf(paragraphsRead, input),
  };
  const grouped = gatherSpans(paragraphsRead, annotationsOf(input));
  const includes = documentIncludes(markupInput, including, fences);
  const inCells = linkedAlone(includes);
  const resolve = (nodes: MarkupNode[], place?: MarkupPlace) =>
    resolveMarkup(nodes, document, markupInput, place === 'cell' ? inCells : includes, place);
  const resolvePart = (opened: MarkupNode) => (own: MarkupNode[]) =>
    resolveMarkup(own, document, markupInput, opened.kind === 'annotation' ? inCells : includes);
  // The paragraph style open from one paragraph to the next.
  let open: string | undefined;
  const paragraphs: ResolvedParagraph[] = [];
  for (const paragraph of grouped) {
    if (isSpanned(paragraph)) {
      // The paragraphs a footnote or annotation runs across compile as one.
      const { first, before, parts, after } = paragraph;
      const nodes = [
        ...(await resolve(before)),
        ...(await resolveAcross(parts, resolvePart(parts[0]!), markupInput)),
        ...(await resolve(after)),
      ];
      const joined: ResolvedParagraph = {
        nodes,
        spacing: spacingOf(document.paragraphs[first.index!]!),
      };
      open = paragraphStyle(nodes, open).open;
      paragraphs.push(...spliceIncludes(joined, markupInput.leftOut));
      continue;
    }
    if (paragraph.row) {
      const row = await resolvedRow(paragraph.row, including.length === 0, resolve);
      paragraphs.push({ nodes: [], row, ...(paragraph.isLastRow ? { isLastRow: true } : {}) });
      continue;
    }
    const resolved: ResolvedParagraph = {
      nodes: await resolve(paragraph.content, paragraph.list ? 'list' : undefined),
      ...headingOf(paragraph.content),
      ...(options.richText?.preservedRaw ? rawOf(paragraph.content) : {}),
    };
    if (paragraph.index !== undefined) {
      resolved.spacing = spacingOf(document.paragraphs[paragraph.index]!);
    }
    if (paragraph.list) {
      resolved.list = paragraph.list;
    }
    // What another document includes, and text joined to it, is not one paragraph of this one.
    const whole = including.length === 0 && !resolved.nodes.some(({ kind }) => kind === 'include');
    if (whole && paragraph.index !== undefined) {
      resolved.source = paragraph.index;
    }
    const { starts, open: left } = paragraphStyle(resolved.nodes, open);
    const isFirst = open !== starts;
    open = left;
    const fence = starts === undefined ? undefined : fences.styles.get(starts);
    if (fence !== undefined && paragraph.index !== undefined) {
      const text = markupText(document.paragraphs[paragraph.index]!.content);
      const place = { line: paragraph.index + 1, style: starts!, included: includedAs };
      if (isFirst && isFenceLineName(starts!)) {
        fences.ends.push(...fenceLineFault(resolved.nodes, text, place));
      }
      fences.ends.push(...includedEnd(text, fence, place));
    }
    paragraphs.push(...spliceIncludes(resolved, markupInput.leftOut));
  }
  return paragraphs;
}

/** Which text a document is: the item's own field, or the text of a document that it includes. */
const lookedAt = ({ field }: TextInput, included: string | undefined): LookedDocument => ({
  included,
  field: included === undefined ? field : undefined,
});

/** A document without its struck-through text. */
function withoutStruck(document: DocumentText): DocumentText {
  const kept = struckOut(document.paragraphs.map(({ content }) => content));
  const paragraphs = document.paragraphs.map((paragraph, at) => ({
    ...paragraph,
    content: kept[at]!,
  }));
  return { ...document, paragraphs };
}

/**
 * The paragraphs of an included document without the whitespace that ends them, where the project
 * trims its documents. Scrivener 3.5.2 then puts the text after the include right after its last
 * word, also after the last cell of a table that the compile does not convert.
 */
function trimmedInclude(
  paragraphs: ResolvedParagraph[],
  { settings: { text } }: TextInput,
): ResolvedParagraph[] {
  if (!text.removeTrailingWhitespace) {
    return paragraphs;
  }
  return withoutTrailingSpace(text.convertLists ? paragraphs : withLastRowPlain(paragraphs));
}

/** The documents that a document's links include, by ID or by title, each resolved in turn. */
function documentIncludes(input: TextInput, including: string[], fences: IncludedFences): Includes {
  const includes: Includes = {
    byId: async (id) => {
      stopOnItself(id, including);
      const included = await input.documents.promises.text(
        linkedItem(input.index, id, '<$include>').id,
      );
      const paragraphs = trimmedInclude(
        await resolveDocument(included, input, [...including, id], fences),
        input,
      );
      return {
        kind: 'include',
        paragraphs: [...backLinkLines(input, id).map(writtenLine), ...paragraphs],
        source: { item: id },
        of: { item: id },
        ...(input.settings.text.removeTrailingWhitespace ? { joinsLastCell: true } : {}),
      };
    },
    // The first document in the binder that has the title, or else a file.
    byName: async (name) => {
      const named = input.index.byTitle.get(name);
      if (named) {
        return await includes.byId(named.id);
      }
      stopOnItself(name, including);
      const lines = await includedLines(input, name);
      const inside = documentIncludes(input, [...including, name], fences);
      const paragraphs: ResolvedParagraph[] = [];
      for (const line of lines ?? []) {
        paragraphs.push(...(await fileLine(line, inside, input.leftOut)));
      }
      return lines && { kind: 'include', paragraphs, source: { file: name } };
    },
  };
  return includes;
}

/** A line that the compile writes as it stands, as a paragraph. */
const writtenLine = (text: string): ResolvedParagraph => ({
  nodes: text === '' ? [] : [{ kind: 'text', text, written: true }],
});

/** Stops on an include, by an ID or a name, inside what it brings in. */
export function stopOnItself(included: string, including: readonly string[]): void {
  if (including.includes(included)) {
    throw new UnsupportedError(
      'a document that includes itself',
      'Take out the include that names the document itself',
    );
  }
}

/** The paragraphs of a line of a text file, with what the line itself includes. */
async function fileLine(
  line: string,
  includes: Includes,
  leftOut: LeftOut | undefined,
): Promise<ResolvedParagraph[]> {
  const nodes: ResolvedNode[] = [];
  for (const part of readPlaceholders(line)) {
    const name = part.kind === 'text' ? undefined : includedTitle(part);
    const include = name === undefined ? undefined : await includes.byName(name);
    nodes.push(include ?? { kind: 'text', text: partsText([part]) });
  }
  return spliceIncludes({ nodes }, leftOut);
}
