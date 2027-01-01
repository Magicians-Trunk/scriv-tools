/** Included documents where the text has no paragraphs to split, such as a footnote. */
import { NO_WAY_PAST } from '../project/unsupported.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import type { ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';
import type { TextNode } from './text-node.ts';

/** Whether a paragraph holds nothing. A row of a table has its text in its cells. */
const isEmpty = ({ nodes, row }: ResolvedParagraph): boolean =>
  row === undefined && nodes.length === 0;

/**
 * Where there are no paragraphs to split (a footnote, a table cell), a document included there
 * must be one paragraph, whose text goes in place of the link.
 */
export function inlineIncludes(
  nodes: ResolvedNode[],
  where: string,
  paragraphBreak?: string,
): ResolvedNode[] {
  return nodes.flatMap((node) => {
    if (node.kind !== 'include') {
      return [node];
    }
    const paragraphs = [...node.paragraphs];
    while (paragraphs.length > 1 && isEmpty(paragraphs.at(-1)!)) {
      paragraphs.pop();
    }
    const several = paragraphs.length > 1 && paragraphBreak === undefined;
    if (several || paragraphs.some((paragraph) => paragraph.row)) {
      throw settingStop(
        'placeholders-pages/include-linked',
        `${where} that includes more than one paragraph`,
        NO_WAY_PAST,
      );
    }
    const content = paragraphs.flatMap((paragraph, index) => [
      ...(index > 0 ? [{ kind: 'text' as const, text: paragraphBreak! }] : []),
      ...paragraph.nodes,
    ]);
    return [{ kind: 'included', content, ...(node.of ? { of: node.of } : {}) }];
  });
}

/** Text that the compile writes as it is. */
const written = (text: string): TextNode => ({ kind: 'text', text, written: true });

/** Whether text is struck through, for the text that takes its place. */
const struckOf = ({ struck }: Pick<TextNode, 'struck'>): Pick<TextNode, 'struck'> =>
  struck ? { struck } : {};

/**
 * A node of an annotation, or of a document that it includes, whose text goes with no look. Markup in
 * an annotation is text already, so only that of an included document stops here.
 */
function annotationNode(node: ResolvedNode): ResolvedNode {
  if (node.kind === 'included') {
    return { ...node, content: node.content.map(annotationNode) };
  }
  if (node.kind === 'text') {
    return node.image || node.imageFile || node.imageAddress
      ? node
      : { ...written(node.text), ...struckOf(node) };
  }
  if (node.kind === 'bound' || node.kind === 'edge') {
    return node;
  }
  throw settingStop(
    'placeholders-pages/include-linked',
    'an annotation that includes a document with a footnote or a style',
    'Take the include out of the annotation',
  );
}

/** Nodes with each run of plain text in one node. */
function joinedText(nodes: readonly ResolvedNode[]): ResolvedNode[] {
  const joined: ResolvedNode[] = [];
  for (const node of nodes) {
    const last = joined.at(-1);
    if (isPlain(node) && last && isPlain(last) && node.struck === last.struck) {
      joined[joined.length - 1] = { ...last, text: last.text + node.text };
    } else {
      joined.push(node);
    }
  }
  return joined;
}

/** Whether a node is text with no image. */
const isPlain = (node: ResolvedNode): node is TextNode =>
  node.kind === 'text' && !node.image && !node.imageFile && !node.imageAddress;

/**
 * What the compile writes for the words of an annotation that it keeps, with each document that it
 * includes.
 *
 * @param nodes - What the annotation holds, resolved.
 */
export const annotationNodes = (nodes: ResolvedNode[]): ResolvedNode[] =>
  joinedText(inlineIncludes(nodes, 'an annotation').map(annotationNode));
