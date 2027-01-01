/** The links of a Markdown text, each at the place of its words in a paragraph. */
import type { Nodes } from 'mdast';
import { markdownTree } from './markdown-tree.ts';
import type { WordsPlace } from './words-moved.ts';

/** A link of a Markdown text. */
export interface FoundLink extends WordsPlace {
  url: string;
  /** Its words. */
  words: string;
}

/** A Markdown text as the words of its paragraphs, headings and table cells, with its links. */
export interface LinkedParagraphs {
  texts: string[];
  /** In order. */
  links: FoundLink[];
}

/** The nodes that hold words side by side. */
const LINES = new Set<Nodes['type']>(['paragraph', 'heading', 'tableCell']);

/** The words under a node: an image's are its alt text, and a line break's is a space. */
function wordsIn(node: Nodes): string {
  if ('children' in node) {
    return node.children.map(wordsIn).join('');
  }
  if (node.type === 'break') {
    return ' ';
  }
  return ('alt' in node ? node.alt : 'value' in node && node.value) || '';
}

/** Adds the links under a node of a paragraph, whose words start at `from` in its text. */
function addLinks(node: Nodes, from: number, text: string, found: LinkedParagraphs): void {
  if (node.type === 'link') {
    const words = wordsIn(node);
    const place = { paragraph: found.texts.length, text, start: from, end: from + words.length };
    found.links.push({ ...place, url: node.url, words });
  } else if ('children' in node) {
    let at = from;
    for (const child of node.children) {
      addLinks(child, at, text, found);
      at += wordsIn(child).length;
    }
  }
}

/** Adds the paragraphs under a node. */
function addParagraphs(node: Nodes, found: LinkedParagraphs): void {
  if (LINES.has(node.type)) {
    const text = wordsIn(node);
    addLinks(node, 0, text, found);
    found.texts.push(text);
  } else if ('children' in node) {
    for (const child of node.children) {
      addParagraphs(child, found);
    }
  }
}

/** Reads the paragraphs of a Markdown text, and their links. */
export function linkedParagraphs(markdown: string): LinkedParagraphs {
  const found: LinkedParagraphs = { texts: [], links: [] };
  addParagraphs(markdownTree(markdown), found);
  return found;
}
