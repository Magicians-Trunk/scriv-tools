/**
 * The links in a footnote's definition run back. The words of a link change as the other words do,
 * and the link goes where one in the item's text would.
 */
import type { Nodes } from 'mdast';
import { alignWords } from '../compare/align.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { linkAddress, linkTarget } from '../rtf/link-target.ts';
import type { TextLink } from '../rtf/text-links.ts';
import { printedLinks, sidesWithLinks } from './link-runs.ts';
import type { FileLinks } from './page-links.ts';
import { edited, keptWords, nowAt } from './text-steps-back.ts';

/** The words of a footnote, and the links in them. */
export interface NoteWords {
  /** The words. */
  text: string;
  /** The links, by their places in the words. */
  links: readonly TextLink[];
}

/** The links of a Markdown tree whose words are not their address, in order. */
function linkNodes(node: Nodes): Extract<Nodes, { type: 'link' }>[] {
  if (node.type === 'link') {
    const [first] = node.children;
    const isAddress = first?.type === 'text' && first.value === node.url;
    return first === undefined || isAddress ? [] : [node];
  }
  return 'children' in node ? node.children.flatMap(linkNodes) : [];
}

/** A definition's Markdown with each link as its words, and the links. */
function linkless(markdown: string): NoteWords {
  const links: TextLink[] = [];
  let marks = 0;
  const cuts = linkNodes(markdownTree(markdown)).flatMap(({ url, children, position }) => {
    const start = position!.start.offset!;
    const end = position!.end.offset!;
    const from = children[0]!.position!.start.offset!;
    const to = children.at(-1)!.position!.end.offset!;
    marks += from - start;
    links.push({ start: from - marks, end: to - marks, link: linkTarget(url) });
    marks += end - to;
    return [
      { start, end: from, text: '' },
      { start: to, end, text: '' },
    ];
  });
  return { text: edited(markdown, cuts), links };
}

/** A footnote's words as pieces, one for each link and for the words between two. */
function piecesOf({ text, links }: NoteWords): Inline[] {
  const pieces: Inline[] = [];
  let from = 0;
  for (const { start, end, link } of links) {
    pieces.push({ text: text.slice(from, start) }, { text: text.slice(start, end), link });
    from = end;
  }
  return [...pieces, { text: text.slice(from) }];
}

/** The addresses and words of some links, to compare two lists. */
const written = ({ text, links }: NoteWords) =>
  JSON.stringify(links.map(({ start, end, link }) => [linkAddress(link), text.slice(start, end)]));

/** Links at their places in a text that says the same words in another way. */
function linksIn(text: string, { text: was, links }: NoteWords): TextLink[] {
  const hunks = alignWords(was, text);
  return links.map(({ start, end, link }) => ({
    start: nowAt(hunks, start),
    end: nowAt(hunks, end),
    link,
  }));
}

/**
 * A footnote's words with a change to its definition made, and its links where the change touched
 * one.
 *
 * @param held - The words and links that the project holds.
 * @param was - The definition's text at the last commit.
 * @param now - The definition's text now.
 * @param links - Where the file's links go. None where the compile writes none.
 * @returns The words, and the links, or none for those that it holds.
 * @throws {@link UnsureLinkError} When the item of a link that came can't be told.
 */
export function noteNow(
  held: NoteWords,
  was: string,
  now: string,
  links: FileLinks | undefined,
): { text: string; links?: readonly TextLink[] } {
  if (links === undefined) {
    return { text: keptWords(was, held.text, now) };
  }
  const old = linkless(was);
  const next = linkless(now);
  const text = keptWords(old.text, held.text, next.text);
  if (written(old) === written(next)) {
    return { text };
  }
  const [heldText, oldText] = [[{ text: piecesOf(held) }], [{ text: piecesOf(old) }]];
  const sides = sidesWithLinks(
    { was: oldText, now: [{ text: piecesOf(next) }] },
    heldText,
    [],
    links,
  );
  const targets = sides.now[0]!.text.flatMap(({ link }) => link ?? []);
  const came = next.links.map((each, at) => ({ ...each, link: targets[at]! }));
  // The compile leaves out some links that the project holds, and they stay.
  const printed = new Set(
    printedLinks(heldText, oldText, links).map(({ link }) => linkAddress(link)),
  );
  const unprinted = held.links.filter(({ link }) => !printed.has(linkAddress(link)));
  return {
    text,
    links: [
      ...linksIn(text, { text: next.text, links: came }),
      ...linksIn(text, { text: held.text, links: unprinted }),
    ],
  };
}

/** Links with their places moved by `by`. */
export const movedLinks = (links: readonly TextLink[], by: number): TextLink[] =>
  links.map(({ start, end, link }) => ({ start: start + by, end: end + by, link }));
