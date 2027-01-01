/** The runs of a paragraph's output as it builds, and where the output goes. */
import type { ResolvedNode } from './resolve-markup.ts';
import type { OutputNode } from '../compile/output.ts';
import type { NamedStyle, OpenStyles } from './paragraph-styles.ts';

export type RunNode = Extract<OutputNode, { kind: 'run' }>;
type TextOutput = Extract<OutputNode, { kind: 'text' }>;

/**
 * The bold or italic run that went out last, while nothing but the whitespace at its end follows
 * it, which MultiMarkdown needs outside its markers. Text in the same look
 * straight after runs on in it.
 */
export interface LookRun {
  marker: string;
  run: RunNode;
  trail?: TextOutput;
}

/** Where output goes as a paragraph builds: the paragraph, a footnote, or a style's run. */
export type Frame =
  | { kind: 'paragraph' | 'footnote'; children: OutputNode[] }
  | { kind: 'run'; children: OutputNode[]; run: RunNode; style: NamedStyle };

/**
 * The character style run that ended last, while nothing follows it. Scrivener writes a style's
 * prefix and suffix around the longest range in the style, and they take the style themselves. It
 * deletes text as it goes. A style that starts again straight after runs on, and one that starts
 * again after deleted text takes in the run before, prefix and suffix and all.
 */
export interface EndedRun {
  run: RunNode;
  style: NamedStyle;
  /** Where the run is. */
  frame: Frame;
  /** Deleted text came since the run ended. */
  deleted: boolean;
}

/** What a paragraph is, beside its text. */
export interface ParagraphKind {
  /** Whether it is a line of its own. A cell's paragraph is none, so it has no line marker. */
  isLine?: boolean;
  /** Whether it is a list item, whose mark is text in the style that is open at its start. */
  isItem?: boolean;
}

/** A paragraph's output, before any list marker, and the styles open after it. */
export interface BuiltParagraph {
  nodes: OutputNode[];
  style?: string;
  /** The style, with what gives it. */
  named?: NamedStyle;
  /** The prefix of a paragraph style that starts in this paragraph. */
  openedPrefix?: OutputNode;
  /** The paragraph starts in a style that deletes its text. */
  deleted: boolean;
  open: OpenStyles;
  /** Suffixes of paragraph styles that end before the paragraph has any text: the line before's. */
  suffixesBefore: OutputNode[];
  /** Scrivener markup written out as it is, like a style that ends with no style open. */
  leftAsWritten: string[];
}

/**
 * How many frames were open before an included text and still are after it. A run that closed inside
 * it starts again.
 *
 * @param before - The frames that were open before it.
 * @param after - The frames that are open after it.
 */
export function framesStillOpen(before: readonly Frame[], after: readonly Frame[]): number {
  const changed = before.findIndex((frame, at) => frame !== after[at]);
  return changed < 0 ? before.length : changed;
}

/** Whether a node shows anything but spaces. */
export function showsWords(node: ResolvedNode): boolean {
  if (node.kind === 'included' || node.kind === 'remark') {
    return node.content.some(showsWords);
  }
  return node.kind !== 'style' && !('text' in node && node.text.trim() === '');
}
