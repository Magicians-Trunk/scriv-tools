/** The pieces of a link in a paragraph, as the paragraph reads them, and new pieces as one link. */
import type { Inline } from './edit-pieces.ts';
import { openAfter, transition } from './edit-markers.ts';
import type { Open } from './edit-markers.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { nodesOff } from './stated-off.ts';
import { formatOf } from './edit-styles.ts';
import { kept } from './text-cuts.ts';
import { same } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/** A link in a paragraph's markup. */
export type LinkNode = Extract<MarkupNode, { kind: 'link' }>;

/** The bold and italics of a part of a link's text. */
type LinkLook = Pick<Inline, 'bold' | 'italic'>;

/** The bold and italics of a node in a link that its paragraph's look does not give. */
function lookIn(node: MarkupNode, look: CharacterFormat): LinkLook {
  const { bold, italic } = 'format' in node ? node.format : {};
  return {
    ...(bold && !look.bold ? { bold: true } : {}),
    ...(italic && !look.italic ? { italic: true } : {}),
  };
}

/**
 * A link's pieces, each with what is open at it. A character style's marker parts them, and so does
 * a change of bold or italics, which count where `look`, the paragraph's own, has none.
 */
export function linkPieces(
  link: LinkNode,
  open: Open,
  look: CharacterFormat,
  piece: (inline: Inline, at: Open) => void,
): void {
  let at = open;
  let part: MarkupNode[] = [];
  let partLook: LinkLook = {};
  const end = () => {
    const text = markupText(part);
    if (text !== '') {
      piece({ text, link: link.target, ...partLook }, at);
    }
    part = [];
  };
  for (const node of link.content) {
    if (node.kind === 'style') {
      end();
      at = openAfter([node], at);
      continue;
    }
    const own = lookIn(node, look);
    if (!same(own, partLook)) {
      end();
      partLook = own;
    }
    part.push(node);
  }
  end();
}

/** Whether a character style ends at one node and starts again at the next. */
const resumes = (end: MarkupNode | undefined, start: MarkupNode | undefined): boolean =>
  end?.kind === 'style' &&
  start?.kind === 'style' &&
  end.scope === 'character' &&
  end.closing &&
  !start.closing &&
  end.index === start.index;

/** Two parts of a link's text as one, in which a style that ends and starts again goes on. */
function oneText(before: readonly MarkupNode[], after: readonly MarkupNode[]): MarkupNode[] {
  const whole = resumes(before.at(-1), after[0])
    ? [...before.slice(0, -1), ...after.slice(1)]
    : [...before, ...after];
  return nodesOff(whole, {}).nodes;
}

/** Nodes with the links side by side that go to one place as one link, as Scrivener writes one. */
export function joinedLinks(nodes: readonly MarkupNode[]): MarkupNode[] {
  const joined: MarkupNode[] = [];
  for (const node of nodes) {
    const last = joined.at(-1);
    if (node.kind === 'link' && last?.kind === 'link' && same(node.target, last.target)) {
      joined[joined.length - 1] = { ...last, content: oneText(last.content, node.content) };
    } else {
      joined.push(node);
    }
  }
  return joined;
}

/** What a cut leaves of a link's text before it or after it, and what is open there. */
interface CutLink {
  /** What is open outside the link, on the side of the part that stays. */
  open: Open;
  /** The place of the cut in the link's text. */
  at: number;
}

/** The part of a link before a place in its text, with each style that is open there ended. */
export function linkBefore(link: LinkNode, { open, at }: CutLink): MarkupNode[] {
  const content: MarkupNode[] = [];
  let left = at;
  for (const node of link.content) {
    if (left === 0) {
      break;
    }
    const text = markupText([node]);
    content.push(...(text.length > left ? kept(node, text.slice(0, left)) : [node]));
    left = Math.max(left - text.length, 0);
  }
  const last = content.at(-1);
  if (last === undefined) {
    return [];
  }
  const ends = transition(openAfter(content, open), open, formatOf(last));
  return [{ ...link, content: [...content, ...ends] }];
}

/** The part of a link after a place in its text, with each style that is open there started. */
export function linkAfter(link: LinkNode, { open, at }: CutLink, before: Open): MarkupNode[] {
  let passed = 0;
  for (const [index, node] of link.content.entries()) {
    const text = markupText([node]);
    if (passed + text.length > at) {
      const there = openAfter(link.content.slice(0, index), before);
      const part = passed < at ? kept(node, text.slice(at - passed)) : [node];
      const starts = transition(open, there, formatOf(node));
      return [{ ...link, content: [...starts, ...part, ...link.content.slice(index + 1)] }];
    }
    passed += text.length;
  }
  return [];
}
