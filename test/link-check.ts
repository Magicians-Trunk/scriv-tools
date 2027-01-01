/**
 * Where each link of a compiled file leads, read from the file alone: its headings as CommonMark reads
 * them, with the anchor that GitHub derives, or the label that MultiMarkdown 6 does.
 */
import type { Definition, Heading, Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';

/** A place that a link leads to. */
export interface LinkPlace {
  /** The line of the file that it is on, from 1. */
  line: number;
  /** The heading's text, or the name of the definition that takes the link in a heading's place. */
  text: string;
}

/** Each node of a tree that `is` takes, in order. */
const nodesOf = <N extends Nodes>(node: Nodes, is: (node: Nodes) => node is N): N[] =>
  is(node)
    ? [node]
    : 'children' in node
      ? node.children.flatMap((child) => nodesOf(child, is))
      : [];

const isHeading = (node: Nodes): node is Heading => node.type === 'heading';
const isDefinition = (node: Nodes): node is Definition => node.type === 'definition';

/** A node's text, without the Markdown around it. */
const textOf = (node: Nodes): string =>
  node.type === 'text' || node.type === 'inlineCode'
    ? node.value
    : 'children' in node
      ? node.children.map(textOf).join('')
      : '';

const placeOf = (node: Heading | Definition): LinkPlace => ({
  line: node.position!.start.line,
  text: node.type === 'heading' ? textOf(node) : node.identifier,
});

/** The pairs of brackets that end a heading. */
const LAST_BRACKETS = /(?:\[[^[\]]+\])+$/;

/**
 * A name as MultiMarkdown compares it (`label_from_string` in its `writer.c`): ASCII letters in small
 * letters, digits, `.`, `_`, `-`, `:`, and each character past ASCII as it is.
 */
const labelOf = (name: string) =>
  Array.from(name)
    .filter((char) => /[\w.:-]/.test(char) || char.codePointAt(0)! > 0x7f)
    .map((char) => (/[A-Z]/.test(char) ? char.toLowerCase() : char))
    .join('');

/** The label of a heading: the brackets at its end where their count is odd, or else all its text. */
function headingLabel(written: string): string {
  const pairs = LAST_BRACKETS.exec(written)?.[0].match(/\[[^[\]]+\]/g) ?? [];
  return labelOf(pairs.length % 2 === 1 ? pairs.at(-1)! : written);
}

/** The headings of a file, by the anchor that GitHub gives each. */
function byGitHub(headings: readonly Heading[]): Map<string, LinkPlace> {
  const anchors = new Map<string, LinkPlace>();
  for (const heading of headings) {
    const own = textOf(heading)
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
      .replaceAll(' ', '-');
    let anchor = own;
    for (let count = 1; anchors.has(anchor); count += 1) {
      anchor = `${own}-${count}`;
    }
    anchors.set(anchor, placeOf(heading));
  }
  anchors.delete('');
  return anchors;
}

/** What MultiMarkdown finds by each label: a definition, then a heading, the first of a name. */
function byMultiMarkdown(file: string, tree: Nodes): Map<string, LinkPlace> {
  const labels = new Map<string, LinkPlace>();
  const take = (label: string, node: Heading | Definition) => {
    if (label !== '' && !labels.has(label)) {
      labels.set(label, placeOf(node));
    }
  };
  for (const definition of nodesOf(tree, isDefinition)) {
    take(labelOf(definition.identifier), definition);
  }
  for (const heading of nodesOf(tree, isHeading)) {
    const [first, last] = [heading.children[0], heading.children.at(-1)];
    const written = first
      ? file.slice(first.position!.start.offset, last!.position!.end.offset)
      : '';
    take(headingLabel(written), heading);
  }
  return labels;
}

/** The text in the brackets that open a text, with the pairs of brackets that it holds. */
function inBrackets(text: string): string | undefined {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    depth += text[at] === '[' ? 1 : text[at] === ']' ? -1 : 0;
    if (depth === 0) {
      return at === 0 ? undefined : text.slice(1, at);
    }
  }
  return undefined;
}

/**
 * The place that the link with this text leads to. None where the file has no such link, or the link
 * leads nowhere.
 *
 * @param file - The compiled file.
 * @param words - The text of the link.
 */
export function leadsTo(file: string, words: string): LinkPlace | undefined {
  const text = `[${words}]`;
  const pieces = file.split(text);
  // The label that ends a link, such as `[Bee]` in `[here][Bee]`, is no text of a link.
  const at = pieces.findIndex(
    (piece, index) => !piece.endsWith(']') && /^[[(]/.test(pieces[index + 1] ?? ''),
  );
  const rest = at < 0 ? '' : pieces.slice(at + 1).join(text);
  const tree = fromMarkdown(file);
  const anchor = /^\(#(?<anchor>[^)]*)\)/.exec(rest)?.groups?.anchor;
  if (anchor !== undefined) {
    return byGitHub(nodesOf(tree, isHeading)).get(anchor);
  }
  const name = inBrackets(rest);
  return name === undefined ? undefined : byMultiMarkdown(file, tree).get(labelOf(name || words));
}
