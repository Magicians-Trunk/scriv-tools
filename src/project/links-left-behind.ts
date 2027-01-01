/**
 * Links in items copied out of another project to items left behind in it: which items hold them,
 * and a document with each taken out, its words kept.
 */
import * as path from 'pathe';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import { projectDocuments } from '../document/document.ts';
import { mapMarkup, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { CopiedItems } from './copy-items.ts';
import { COPIED_DIR, copiedFiles } from './copied-snapshots.ts';
import { isThere } from './file-reads.ts';
import { flatten } from './project.ts';
import { fielded, mappedDocument } from './relink.ts';

/**
 * What becomes of links in the copies to items left in the other project: `keep` leaves them as
 * links there, as Scrivener does. `remove` takes each out and keeps its words, in their
 * formatting.
 */
export type LinksOut = 'keep' | 'remove';

/** A copied item whose text or notes link to items left in the other project, and how many times. */
export interface LinksLeftBehind {
  /** The item's ID in the other project. */
  id: string;
  /** Its title; `''` when it is untitled. */
  title: string;
  /** How many links in its text, notes and their comments point at items left behind. */
  links: number;
  /** The words of each such link, in order. */
  words: string[];
}

/** Whether a node is a link to an item that is not one of the copies. */
export const leftBehind = (node: MarkupNode, copied: Set<string>) =>
  node.kind === 'link' && node.target.kind === 'document' && !copied.has(node.target.id);

/**
 * The copied items whose text or notes link to items left in the other project, which a copy
 * keeps or takes out, as the call to `pasteItems` asks. It changes nothing.
 *
 * @param copied - The items, from `copyItems` on the other project.
 * @returns Each item that holds such links, in binder order, with how many. None when no item
 *   does.
 */
export async function linksLeftBehind(copied: CopiedItems): Promise<LinksLeftBehind[]> {
  const files = copiedFiles(copied);
  const reading = projectDocuments(COPIED_DIR, files).promises;
  const items = flatten(copied.items);
  const ids = new Set(items.map(({ id }) => id));
  const found: LinksLeftBehind[] = [];
  for (const { id, title } of items) {
    const words: string[] = [];
    const count = (node: MarkupNode) => {
      if (node.kind === 'link' && leftBehind(node, ids)) {
        words.push(markupText(node.content));
      }
      return undefined;
    };
    for (const part of ['content', 'notes'] as DocumentPart[]) {
      if (await isThere(files.promises, path.join(COPIED_DIR, `Files/Data/${id}/${part}.rtf`))) {
        mappedDocument(await reading.text(id, part), count);
      }
    }
    if (words.length > 0) {
      found.push({ id, title: title ?? '', links: words.length, words });
    }
  }
  return found;
}

/** A document with each link to an item left behind taken out, its words kept, each counted. */
export function withoutLinksOut(
  document: DocumentText,
  copied: Set<string>,
  out: () => void,
): DocumentText {
  const unlinked = (nodes: MarkupNode[]): MarkupNode[] =>
    nodes.flatMap((node): MarkupNode[] => {
      if (node.kind === 'link' && leftBehind(node, copied)) {
        out();
        return mapMarkup(unlinked(node.content), (inside) => fielded(inside, undefined));
      }
      return 'content' in node ? [{ ...node, content: unlinked(node.content) }] : [node];
    });
  const inParagraphs = <T extends { content: MarkupNode[] }>(paragraphs: T[]) =>
    paragraphs.map((paragraph) => ({ ...paragraph, content: unlinked(paragraph.content) }));
  return {
    ...document,
    paragraphs: inParagraphs(document.paragraphs),
    comments: document.comments.map((comment) => ({
      ...comment,
      text: { ...comment.text, paragraphs: inParagraphs(comment.text.paragraphs) },
    })),
  };
}
