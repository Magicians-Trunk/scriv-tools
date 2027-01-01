/** Markup written back as runs of formatted text. */
import type { Formatted, MarkupNode, SpanNode } from './markup.ts';
import { placeholderText } from '../compile/placeholder-syntax.ts';
import { LINE_BREAK, PICTURE_CHARACTER, same } from './rich-text.ts';
import type { CharacterFormat, Run } from './rich-text.ts';

/** How the writer writes each span's ends, its opening as Scrivener writes it with no colour. */
const SPAN_ENDS: Record<SpanNode['kind'], [string, string]> = {
  footnote: ['{\\Scrv_fn=', '\\end_Scrv_fn}'],
  annotation: ['{\\Scrv_annot ', '\\end_Scrv_annot}'],
  preserved: ['{\\Scrv_ps=', '\\end_Scrv_ps}'],
};

/**
 * Markup as runs of formatted text, as the file writes it: the paragraph's text and formatting as the
 * document has them. Runs next to each other in one formatting are one.
 */
export function markupRuns(nodes: MarkupNode[]): Run[] {
  const runs: Run[] = [];
  const add = (text: string, format: CharacterFormat) => {
    const last = runs.at(-1);
    if (last && same(last.format, format)) {
      last.text += text;
    } else {
      runs.push({ text, format });
    }
  };
  const write = (text: string, { format, mixed }: Formatted) => {
    if (!mixed) {
      add(text, format);
      return;
    }
    let at = 0;
    for (const part of mixed) {
      add(text.slice(at, at + part.length), part.format);
      at += part.length;
    }
  };
  const visit = (node: MarkupNode): void => {
    switch (node.kind) {
      case 'text':
        return write(node.text, node);
      case 'break':
        return write(LINE_BREAK, node);
      case 'placeholder':
        return write(placeholderText(node), node);
      case 'style':
      case 'tag':
      case 'image':
        return write(node.source, node);
      case 'picture':
        return add(PICTURE_CHARACTER, { ...node.format, picture: node.picture });
      case 'link':
        return node.content.forEach(visit);
      default: {
        const [opening, closing] = SPAN_ENDS[node.kind];
        if (node.open) {
          write(node.kind === 'annotation' ? node.opening : opening, node.open);
        }
        node.content.forEach(visit);
        if (node.close) {
          write(closing, node.close);
        }
        return;
      }
    }
  };
  nodes.forEach(visit);
  return runs;
}
