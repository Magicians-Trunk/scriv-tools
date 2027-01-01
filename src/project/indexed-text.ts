/** A document's text as Scrivener's search index holds it. */
import type { DocumentText } from '../document/document.ts';
import { MISSING_IMAGE } from '../document/compiled-images.ts';
import { isSpan, textWithImages } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { TableRow } from '../rtf/rich-text.ts';
import { linkedImageAt, LinkedImageLooks } from './linked-image-there.ts';
import type { LinkedFrom } from './linked-image-there.ts';

/** The ends of a table cell, which the layout of the cell's row says how it merges. */
const CELL_ENDS = new Set(['cell', 'row']);

/** A merged cell after the first: it has no line in the index. */
const MERGED_AWAY = new Set(['rest', 'below']);

/** What the index holds for an image. */
const INDEXED_IMAGE = '#';

/**
 * Markup as the index holds it: the text of each footnote, annotation and Preserve Formatting too,
 * and a mark for each image.
 */
const indexedMarkup = (nodes: MarkupNode[], image: (path: string) => string): string =>
  nodes.map((node) => indexedNode(node, image)).join('');

function indexedNode(node: MarkupNode, image: (path: string) => string): string {
  if (isSpan(node) || node.kind === 'link') {
    return indexedMarkup(node.content, image);
  }
  return node.kind === 'picture' ? INDEXED_IMAGE : textWithImages([node], image);
}

/** The comment links of markup, in its order, by the IDs of their comments. */
const commentLinks = (nodes: MarkupNode[]): string[] => nodes.flatMap(commentsUnder);

function commentsUnder(node: MarkupNode): string[] {
  if (isSpan(node)) {
    return commentLinks(node.content);
  }
  if (node.kind !== 'link') {
    return [];
  }
  const { target } = node;
  return target.kind === 'comment' ? [target.id] : commentLinks(node.content);
}

/**
 * The text of a document's linked comments and footnotes as the index holds it, each on a line of
 * its own. A comment whose link goes over table cells is there once for each cell.
 *
 * @param document - The document.
 * @param isLinkThere - Whether the file of a linked image is there, by the path that the link gives.
 * @returns The text. `''` for a document with no comments.
 */
export function commentsAsIndexed(
  { paragraphs, comments }: Pick<DocumentText, 'paragraphs' | 'comments'>,
  isLinkThere: (linked: string) => boolean,
): string {
  const inCells = paragraphs
    .filter(({ end }) => CELL_ENDS.has(end.kind))
    .flatMap(({ content }) => [...new Set(commentLinks(content))]);
  return comments
    .flatMap(({ id, text }) => {
      const cells = inCells.filter((linked) => linked === id).length;
      return Array.from({ length: Math.max(cells, 1) }, () => textAsIndexed(text, isLinkThere));
    })
    .join('\n');
}

/**
 * A document's text as the index holds it: its text with a line break at each paragraph's end,
 * a table cell's too, but no line for a cell merged into the one before it. A list item has its
 * marker. A footnote, annotation or Preserve Formatting has its text where it is. An image is a
 * mark, and a linked image whose file is not there is as the compile writes it. The end of a cell
 * right after a nested table has no line.
 *
 * @param document - The document.
 * @param isLinkThere - Whether the file of a linked image is there, by the path that the link gives.
 * @returns The text.
 */
export function textAsIndexed(
  { paragraphs }: Pick<DocumentText, 'paragraphs'>,
  isLinkThere: (linked: string) => boolean,
): string {
  const image = (linked: string) =>
    isLinkThere(linked) ? INDEXED_IMAGE : `${MISSING_IMAGE}${linked}`;
  let row: TableRow | undefined;
  let cell = 0;
  return paragraphs
    .map(({ content, marker, end, row: starts }, index) => {
      row = starts ?? row;
      const merge = CELL_ENDS.has(end.kind) ? row?.cells[cell]?.merge : undefined;
      cell = end.kind === 'cell' ? cell + 1 : end.kind === 'row' ? 0 : cell;
      if (merge !== undefined && MERGED_AWAY.has(merge)) {
        return '';
      }
      if (content.length === 0 && paragraphs[index - 1]?.end.kind === 'nestrow') {
        return '';
      }
      const before = marker?.map(({ text }) => text).join('') ?? '';
      const after = end.kind === 'document' ? '' : '\n';
      return `${before}${indexedMarkup(content, image)}${after}`;
    })
    .join('');
}

/** A document's text where each linked image is there, and the paths that `linkedImages` gives. */
function textAndImages(document: Pick<DocumentText, 'paragraphs'>) {
  const linked = new Set<string>();
  const text = textAsIndexed(document, (image) => {
    linked.add(image);
    return true;
  });
  return { text, linked };
}

/** The paths of the images that a document links to, each as its link gives it. */
export const linkedImages = (document: Pick<DocumentText, 'paragraphs'>): Set<string> =>
  textAndImages(document).linked;

/**
 * Gives the texts of a project's documents as the search index holds them, for a call that reads many
 * of them. It looks for the file of each linked image once, and reads none. The looks have one limit
 * of time together. An image with no answer by then counts as there.
 */
export class IndexedTexts {
  readonly #from: LinkedFrom;
  readonly #looks: LinkedImageLooks;
  /** Whether each image looked for is there, by its file. */
  readonly #there = new Map<string, boolean>();

  /** The texts that link to no image, which no file but the document's own changes. */
  readonly #kept: WeakMap<Pick<DocumentText, 'paragraphs'>, string>;

  /**
   * @param from - The project, and where its images are.
   * @param kept - The texts that an earlier call gave, by their documents. This one adds to them.
   */
  constructor(
    from: LinkedFrom,
    kept: WeakMap<Pick<DocumentText, 'paragraphs'>, string> = new WeakMap(),
  ) {
    this.#from = from;
    this.#kept = kept;
    this.#looks = new LinkedImageLooks(from);
  }

  /**
   * A document's text.
   *
   * @param document - The document.
   * @returns The text, as the index holds it.
   */
  async of(document: Pick<DocumentText, 'paragraphs'>): Promise<string> {
    const kept = this.#kept.get(document);
    if (kept !== undefined) {
      return kept;
    }
    const { text, linked: links } = textAndImages(document);
    if (links.size === 0) {
      this.#kept.set(document, text);
      return text;
    }
    const fileOf = (linked: string) => linkedImageAt(this.#from, linked);
    const files = new Set([...links].map(fileOf));
    const fresh = [...files].filter((file) => !this.#there.has(file));
    const there = await this.#looks.areThere(fresh);
    for (const [at, file] of fresh.entries()) {
      this.#there.set(file, there[at]!);
    }
    return textAsIndexed(document, (linked) => this.#there.get(fileOf(linked))!);
  }
}
