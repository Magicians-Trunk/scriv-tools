/**
 * Remove trailing whitespace from documents: the empty lines at the end of a document's text go,
 * with the spaces that end its last line.
 */
import type { TextInput, TextLayout } from './document-text.ts';
import { picturesAlone } from './markup-images.ts';
import type { ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';

/** The start or the end of a style. */
type StyleMarker = Extract<ResolvedNode, { kind: 'style' }>;

/** Nodes without the whitespace that ends them. */
interface TrimmedNodes {
  nodes: ResolvedNode[];
  /** Whether other text or an image is left. */
  holdsText: boolean;
  /** The markers of styles in the whitespace, in order, those of an included document too. */
  markers: StyleMarker[];
}

/** A node without the whitespace that ends it. None is left of one that holds only whitespace. */
function trimmedNode(node: ResolvedNode): TrimmedNodes {
  if (node.kind === 'style') {
    return { nodes: [node], holdsText: false, markers: [node] };
  }
  if (node.kind === 'included') {
    const { nodes, ...trimmed } = trimmedNodes(node.content);
    return { nodes: [{ ...node, content: nodes }], ...trimmed };
  }
  if (node.kind !== 'text' || node.written || node.image !== undefined) {
    return { nodes: [node], holdsText: true, markers: [] };
  }
  const text = node.text.trimEnd();
  const holdsText = text !== '';
  return { nodes: holdsText ? [{ ...node, text }] : [], holdsText, markers: [] };
}

/** Nodes without the whitespace that ends them. The markers of styles in it stay. */
function trimmedNodes(nodes: readonly ResolvedNode[]): TrimmedNodes {
  const after: ResolvedNode[] = [];
  const markers: StyleMarker[] = [];
  for (let at = nodes.length - 1; at >= 0; at -= 1) {
    const trimmed = trimmedNode(nodes[at]!);
    after.unshift(...trimmed.nodes);
    markers.unshift(...trimmed.markers);
    if (trimmed.holdsText) {
      return { nodes: [...nodes.slice(0, at), ...after], holdsText: true, markers };
    }
  }
  return { nodes: after, holdsText: false, markers };
}

/** The markers of the styles that start in the whitespace, so that they hold no text. */
function overNoText(markers: readonly StyleMarker[]): Set<ResolvedNode> {
  const open = { paragraph: 0, character: 0 };
  const gone = new Set<ResolvedNode>();
  for (const marker of markers) {
    if (!marker.closing) {
      open[marker.scope] += 1;
      gone.add(marker);
    } else if (open[marker.scope] > 0) {
      open[marker.scope] -= 1;
      gone.add(marker);
    }
  }
  return gone;
}

/** Nodes without some markers, in an included document too. */
const without = (nodes: readonly ResolvedNode[], gone: Set<ResolvedNode>): ResolvedNode[] =>
  nodes
    .filter((node) => !gone.has(node))
    .map((node) =>
      node.kind === 'included' ? { ...node, content: without(node.content, gone) } : node,
    );

/**
 * A document's paragraphs without the whitespace that ends them. An item of a list and a row of a
 * table are no empty lines, so they stay. A style that starts before the whitespace ends with the
 * last text, and one that starts in it goes with it.
 *
 * @param paragraphs - The paragraphs.
 * @returns The paragraphs up to the last one with text, with no whitespace at its end.
 */
export function withoutTrailingSpace(
  paragraphs: readonly ResolvedParagraph[],
): ResolvedParagraph[] {
  const kept = [...paragraphs];
  let removed: ResolvedNode[] = [];
  let markers: StyleMarker[] = [];
  for (let last = kept.pop(); last !== undefined; last = kept.pop()) {
    const trimmed = trimmedNodes(last.nodes);
    if (last.row || (last.list && !trimmed.holdsText)) {
      const nodes = last.row ? last.nodes : trimmed.nodes;
      return [...kept, { ...last, nodes: [...nodes, ...without(removed, overNoText(markers))] }];
    }
    removed = [...trimmed.nodes, ...removed];
    markers = [...trimmed.markers, ...markers];
    if (trimmed.holdsText) {
      return [...kept, { ...last, nodes: without(removed, overNoText(markers)) }];
    }
  }
  return [];
}

/**
 * A document's paragraphs without the whitespace that ends them, where the project trims it, and with
 * a reference for each picture that is alone in one.
 */
export function endTrimmed(
  paragraphs: ResolvedParagraph[],
  { settings }: TextInput,
  { endsDocument, textFollows }: TextLayout,
): ResolvedParagraph[] {
  if (!endsDocument) {
    return paragraphs;
  }
  const trimmed = settings.text.removeTrailingWhitespace
    ? withoutTrailingSpace(paragraphs)
    : paragraphs;
  return picturesAlone(trimmed, textFollows);
}
