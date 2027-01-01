/**
 * Bold and italic left off, stated as text read from RTF states them. RTF turns a look off with
 * `\b0` or `\i0`, so text read after the look was set has it off (`false`), and text before any
 * has it unset. Scrivener writes a run that is not bold after one that was so: in check-editor's
 * Scrivener-written list (document 8C3996E4, line 28 of its `content.rtf`), `\f2\b0 : Esselu`
 * after the bold `Magnao`, and a run before any bold with neither (line 13, `\f0\fs24`). New text
 * that left the look unset where the text before it has it would read back otherwise, and the
 * library would write it with `\plain` to unset it. So it states it off as that text does.
 */
import type { Paragraph } from './edit-markers.ts';
import type { Formatted, MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/** The looks RTF turns off with a word of their own. */
const LOOKS = ['bold', 'italic'] as const;

/** The format with each look it leaves unset off, where the format before it sets that look. */
function offAs(format: CharacterFormat, before: CharacterFormat): CharacterFormat {
  const off = LOOKS.filter((look) => format[look] === undefined && before[look] !== undefined);
  if (off.length === 0) {
    return format;
  }
  return { ...format, ...Object.fromEntries(off.map((look) => [look, false])) };
}

/** Something formatted, its looks stated off after `before`, and the format it leaves. */
function formattedOff<T extends Formatted>(formatted: T, before: CharacterFormat) {
  const format = offAs(formatted.format, before);
  let after = format;
  const mixed = formatted.mixed?.map((part) => {
    after = offAs(part.format, after);
    return { ...part, format: after };
  });
  return { formatted: { ...formatted, format, ...(mixed ? { mixed } : {}) }, after };
}

/** The character format in effect after these nodes, in the order they go out, from `before`. */
export function formatAfter(
  nodes: readonly MarkupNode[],
  before: CharacterFormat,
): CharacterFormat {
  let at = before;
  const last = (formatted: Formatted | undefined) => {
    if (formatted) {
      at = formatted.mixed?.at(-1)?.format ?? formatted.format;
    }
  };
  for (const node of nodes) {
    if (node.kind === 'link') {
      continue;
    }
    if ('format' in node) {
      last(node);
      continue;
    }
    last(node.open);
    at = formatAfter(node.content, at);
    last(node.close);
  }
  return at;
}

/**
 * Nodes with their looks stated off in order, each after the format before it, from `before`. A
 * link's field group restores the format after it.
 *
 * @param nodes - New nodes, in the order they go out.
 * @param before - The character format in effect before them.
 * @returns The nodes, and the format in effect after them.
 */
export function nodesOff(
  nodes: readonly MarkupNode[],
  before: CharacterFormat,
): { nodes: MarkupNode[]; after: CharacterFormat } {
  let at = before;
  const stated = nodes.map((node): MarkupNode => {
    if (node.kind === 'link') {
      return { ...node, content: nodesOff(node.content, at).nodes };
    }
    if ('format' in node) {
      const { formatted, after } = formattedOff(node, at);
      at = after;
      return formatted;
    }
    const open = node.open && formattedOff(node.open, at);
    if (open) {
      at = open.after;
    }
    const content = nodesOff(node.content, at);
    at = content.after;
    const close = node.close && formattedOff(node.close, at);
    if (close) {
      at = close.after;
    }
    return {
      ...node,
      content: content.nodes,
      ...(open ? { open: open.formatted } : {}),
      ...(close ? { close: close.formatted } : {}),
    };
  });
  return { nodes: stated, after: at };
}

/**
 * A new paragraph with its looks stated off where `before` is in effect: its list marker's, then
 * its text's, then its mark's.
 */
export function paragraphOff(paragraph: Paragraph, before: CharacterFormat): void {
  let at = before;
  if (paragraph.marker) {
    paragraph.marker = paragraph.marker.map((run) => {
      at = offAs(run.format, at);
      return { ...run, format: at };
    });
  }
  const content = nodesOff(paragraph.content, at);
  paragraph.content = content.nodes;
  paragraph.end = { ...paragraph.end, format: offAs(paragraph.end.format, content.after) };
}
