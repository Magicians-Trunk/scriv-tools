import { LINE_BREAK } from './rich-text.ts';
import type { Picture, CharacterFormat } from './rich-text.ts';
import { placeholderText } from '../compile/placeholder-syntax.ts';
import type { Placeholder } from '../compile/placeholder-syntax.ts';
import type { LinkTarget } from './link-target.ts';

/**
 * A paragraph's content, read once from the RTF: text, line breaks, links, placeholders, and
 * Scrivener's markup, which the RTF stores as literal text: style markers (`<$Scr_Ps::0>` starts
 * the paragraph style the document's `content.styles` lists first), heading and keep-with-next
 * markers, linked images, and inline footnotes, annotations and Preserve Formatting
 * (`{\Scrv_fn=…\end_Scrv_fn}`).
 *
 * Everything written carries its own character formatting. The writer leaves nothing out:
 * written back (`markupRuns`), the nodes give the paragraph's text and formatting as they were.
 * Struck-through text is formatting like any other. The compile deletes it when its options say.
 */
export type MarkupNode =
  /** Text, in one formatting or across a change of it. */
  | ({
      /** Always `text`. */
      kind: 'text';
      /** The text. It holds no line break. */
      text: string;
    } & Formatted)
  /** A line break inside the paragraph: `LINE_BREAK` in its runs' text. */
  | ({
      /** Always `break`. */
      kind: 'break';
    } & Formatted)
  | PlaceholderNode
  | StyleMarker
  /** A heading (`<$Scr_H::1>`) or keep-with-next marker, which a MultiMarkdown compile skips. */
  | ({
      /** Always `tag`. */
      kind: 'tag';
      /** The marker as written. */
      source: string;
    } & Formatted)
  /** A link: where it points, and its text. */
  | {
      /** Always `link`. */
      kind: 'link';
      /** Where it points, as its field's instruction says. */
      target: LinkTarget;
      /** Its text, as markup. */
      content: MarkupNode[];
    }
  /** A picture embedded in the document. */
  | ({
      /** Always `picture`. */
      kind: 'picture';
      /** The picture. */
      picture: Picture;
    } & Formatted)
  /** An image linked by its path rather than embedded, as written. */
  | ({
      /** Always `image`. */
      kind: 'image';
      /** The image's path, as the link gives it. */
      path: string;
      /** The link as written (`{$SCRImageLink[…]=path}`). */
      source: string;
    } & Formatted)
  /** An inline footnote (`{\Scrv_fn=…\end_Scrv_fn}`). */
  | ({
      /** Always `footnote`. */
      kind: 'footnote';
    } & Span)
  /** An annotation: its opening as written (`{\Scrv_annot \color=…\text=`), with its colour. */
  | ({
      /** Always `annotation`. */
      kind: 'annotation';
      /** Its opening as written, up to and with `\text=`. */
      opening: string;
    } & Span)
  /** Preserve Formatting, whose text the compile keeps as it is. */
  | ({
      /** Always `preserved`. */
      kind: 'preserved';
    } & Span);

/**
 * The character formatting of something written. Markup written across a change of
 * formatting has each part's, in `mixed`, by length, in order. `format` is then the first.
 */
export interface Formatted {
  /** Its character formatting, or its first part's. */
  format: CharacterFormat;
  /** Each part's formatting, in order, when it runs across a change of formatting. */
  mixed?: {
    /** How many characters of the written text the part is. */
    length: number;
    /** The part's character formatting. */
    format: CharacterFormat;
  }[];
}

/**
 * A footnote, annotation or Preserve Formatting: its text, and the form of its two ends. One
 * that runs across paragraphs is a part in each: the part an end is not in has none.
 */
export interface Span {
  /** What it holds. */
  content: MarkupNode[];
  /** The form of its opening end, when this part has it. */
  open?: Formatted;
  /** The form of its closing end, when this part has it. */
  close?: Formatted;
}

/** A span by its kind, whichever it is. */
export type SpanNode = Extract<MarkupNode, { kind: 'footnote' | 'annotation' | 'preserved' }>;

/** Whether a node is a footnote, annotation or Preserve Formatting. */
export const isSpan = (node: MarkupNode): node is SpanNode =>
  node.kind === 'footnote' || node.kind === 'annotation' || node.kind === 'preserved';

/** Whether a span goes on past the end of its paragraph. */
export const runsOn = (node: MarkupNode) => isSpan(node) && !node.close;

/** Whether a span comes from before the start of its paragraph. */
export const runsIn = (node: MarkupNode) => isSpan(node) && !node.open;

/**
 * A placeholder written whole in one run of text, in that run's formatting. Text the compile
 * reads as one, a placeholder across a style marker, a link's end or a change of formatting,
 * stays text here.
 */
export interface PlaceholderNode extends Placeholder {
  /** The character formatting of the run that holds it. */
  format: CharacterFormat;
}

/** Scrivener's tag around a heading's text: `<$Scr_H::2>`, closed by `<!$Scr_H::2>`. */
const HEADING_TAG = /^<(?<closing>!?)\$Scr_H::(?<level>\d+)>$/;

/** A heading tag's level and which end it is. Nothing for any other node. */
export function headingTagOf(node: MarkupNode): { level: number; closing: boolean } | undefined {
  const tag = node.kind === 'tag' ? HEADING_TAG.exec(node.source)?.groups : undefined;
  return tag && { level: Number(tag.level), closing: tag.closing !== '' };
}

/** A style marker: where a paragraph (`<$Scr_Ps::0>`) or character style starts or ends. */
export interface StyleMarker extends Formatted {
  /** Always `style`. */
  kind: 'style';
  /** Whether it names a paragraph style (`Ps`) or a character style (`Cs`). */
  scope: 'paragraph' | 'character';
  /** Which of the styles the document's `content.styles` lists, counting from 0. */
  index: number;
  /** Whether it ends the style (`<!$Scr_Ps::0>`) rather than starting it. */
  closing: boolean;
  /** The marker as written. */
  source: string;
}

/** The text of markup as it reads: link text included, markers, notes and images left out. */
export const markupText = (nodes: MarkupNode[]) => textWithImages(nodes, () => '');

/** The text of markup as it reads, with each linked image as `image` says of its path. */
export function textWithImages(nodes: MarkupNode[], image: (path: string) => string): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') {
        return node.text;
      }
      if (node.kind === 'placeholder') {
        return placeholderText(node);
      }
      if (node.kind === 'break') {
        return LINE_BREAK;
      }
      if (node.kind === 'image') {
        return image(node.path);
      }
      return node.kind === 'link' ? textWithImages(node.content, image) : '';
    })
    .join('');
}

/**
 * Markup with each node as `change` gives it, inside links, notes and preserved text too: a node
 * it gives nothing for stays as it is, but for what it holds.
 *
 * @param nodes - The markup.
 * @param change - What a node becomes. Nothing to leave it.
 * @returns The changed markup, as new nodes. `nodes` stays as it was.
 */
export function mapMarkup(
  nodes: MarkupNode[],
  change: (node: MarkupNode) => MarkupNode | undefined,
): MarkupNode[] {
  return nodes.map((node) => {
    const changed = change(node) ?? node;
    return 'content' in changed
      ? { ...changed, content: mapMarkup(changed.content, change) }
      : changed;
  });
}
