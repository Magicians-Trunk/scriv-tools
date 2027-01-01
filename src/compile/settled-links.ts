/**
 * The links of the compiled files that the project already has, where the file writes the address in
 * another way than the compile, such as `page.md` for `page.md#title`.
 */
import type { Nodes } from 'mdast';
import type { FileMove } from '../git/file-likeness.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { MarkedFile } from './compile-files.ts';
import { itemsOf, pageOf } from './page-links.ts';
import type { Page } from './page-links.ts';
import { edited } from './text-steps-back.ts';

/** A link in a Markdown text. */
interface TextLink {
  url: string;
  /** Its words, as the text writes them. */
  words: string;
  /** Its place in the text. */
  place: BlockPlace;
  /** Its end, from its words on. */
  address: BlockPlace & { text: string };
}

/** No heading has another anchor than the compile wrote. */
const NO_CHANGED = () => new Map<string, string>();

/** The links under a node of a text, in order. One with a title is none, since no item holds it. */
function linksIn(node: Nodes, text: string): TextLink[] {
  if (!('children' in node)) {
    return [];
  }
  const [first, last] = [node.children.at(0), node.children.at(-1)];
  if (node.type !== 'link' || first === undefined) {
    return node.children.flatMap((child) => linksIn(child, text));
  }
  const words = text.slice(first.position!.start.offset, last!.position!.end.offset);
  const place = { start: node.position!.start.offset!, end: node.position!.end.offset! };
  const from = last!.position!.end.offset!;
  const address = { start: from, end: place.end, text: text.slice(from, place.end) };
  return typeof node.title === 'string' ? [] : [{ url: node.url, words, place, address }];
}

/** The links that one text has and another lacks, each as often as it has more of them. */
function linksBeyond(text: string, other: string): TextLink[] {
  const left = linksIn(markdownTree(other), other);
  return linksIn(markdownTree(text), text).filter(({ url, words }) => {
    const at = left.findIndex((each) => each.url === url && each.words === words);
    return at === -1 || left.splice(at, 1).length === 0;
  });
}

/** What tells which links the project has. */
export interface LinkSides {
  /** The files as the compile at the last commit wrote them, with links. */
  written: readonly MarkedFile[];
  /** The files as the project compiles to them now, with links. */
  ours: readonly MarkedFile[];
  /** The files that git shows as moved. */
  moved: readonly FileMove[];
  /** Whether the format's links go to the anchors of headings. */
  anchored: boolean;
  /** The files as the project compiles to them, where that writes each link as its words. */
  asWords?: readonly MarkedFile[] | undefined;
}

/** Whether a file has a link that the compile of the project does not write. */
export const hasOwnLink = (text: string, compiled: string): boolean =>
  text !== compiled && linksBeyond(text, compiled).length > 0;

/**
 * Gives the text of a file of the compile with each link that came to the file as the project compiles it, where the
 * project has a new link on the same words, with the same address or to an item that the file's
 * address fits too.
 */
export function withOurLinks({
  written,
  ours,
  moved,
  anchored,
  asWords,
}: LinkSides): (file: string, text: string) => string {
  const toNow = new Map(moved.map(({ from, to }) => [from, to]));
  const toWas = new Map(moved.map(({ from, to }) => [to, from]));
  const pageAt = (file: MarkedFile, name: string, now: string): Page =>
    pageOf({ ...file, name }, now, anchored, () => true, NO_CHANGED);
  const own = ours.map((file) => pageAt(file, file.name, file.name));
  const pages = ours.map((file) =>
    pageAt(file, toWas.get(file.name) ?? file.name, toNow.get(file.name) ?? file.name),
  );
  return (file, text) => {
    const at = pages.findIndex(({ now }) => now === file);
    const was = written.find(({ name }) => name === pages[at]!.name)?.marked.text ?? '';
    const left = linksBeyond(ours[at]!.marked.text, was);
    const compiled = (asWords ?? ours)[at]!.marked.text;
    const edits = linksBeyond(text, compiled).flatMap(({ url, words, place, address }) => {
      const items = itemsOf({ pages, anchored }, pages[at]!, url);
      const same = left.find(
        (each) =>
          each.words === words &&
          (each.url === url ||
            itemsOf({ pages: own, anchored }, own[at]!, each.url).some((id) => items.includes(id))),
      );
      if (same === undefined) {
        return [];
      }
      left.splice(left.indexOf(same), 1);
      return [
        asWords === undefined ? { ...address, text: same.address.text } : { ...place, text: words },
      ];
    });
    return edited(text, edits);
  };
}
