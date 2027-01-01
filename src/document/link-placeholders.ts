/**
 * Placeholders that bring in another document's text: `<$include:title>`, a document link on
 * `<$include>`, and a document link on other placeholders, which then describe that document.
 */
import { spelled } from '../compile/placeholder-names.ts';
import { placeholderText, startsPlaceholder } from '../compile/placeholder-syntax.ts';
import type { PlaceholderPart } from '../compile/placeholder-syntax.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { struckIn } from '../rtf/struck-text.ts';
import type { ResolvedNode } from './resolve-markup.ts';

/** The title `<$include:title>` names, when the placeholder is that and its title plain text. */
export function includedTitle(placeholder: PlaceholderPart): string | undefined {
  if (placeholder.kind === 'text' || spelled(placeholder.name) !== 'include') {
    return undefined;
  }
  if (placeholder.separator !== ':' || placeholder.slashes !== 0) {
    return undefined;
  }
  const words = placeholder.argument.filter((part) => part.kind === 'text');
  if (words.length !== placeholder.argument.length) {
    return undefined;
  }
  return words.map((part) => part.text).join('');
}

/**
 * Whether a link's text, style markers aside, starts with a placeholder, or with what starts one
 * (a link may stop short of a placeholder's end).
 */
export function startsWithPlaceholder(content: MarkupNode[]): boolean {
  const first = content.find((node) => node.kind !== 'style');
  return first?.kind === 'placeholder' || (first?.kind === 'text' && startsPlaceholder(first.text));
}

/** Whether a link's text, style markers aside, is `<$include>` and nothing else. */
export function isWholeInclude(content: MarkupNode[]): boolean {
  const [only, ...others] = content.filter((node) => node.kind !== 'style');
  return (
    others.length === 0 &&
    only?.kind === 'placeholder' &&
    spelled(only.name) === 'include' &&
    only.separator === undefined &&
    only.slashes === 0
  );
}

/**
 * The nodes of a document link on placeholders, each bound to the linked document `id`. A placeholder
 * can go on over a change of formatting, so text is struck through where a part of it is.
 */
export async function boundPlaceholders(
  content: MarkupNode[],
  id: string,
  format: Parameters<typeof struckIn>[1],
  resolve: (node: MarkupNode) => Promise<ResolvedNode[]>,
): Promise<ResolvedNode[]> {
  const bound: ResolvedNode[] = [];
  for (const child of content) {
    if (child.kind !== 'text' && child.kind !== 'placeholder') {
      bound.push(...(await resolve(child)));
      continue;
    }
    const written = child.kind === 'text' ? child.text : placeholderText(child);
    const struck = struckIn(child.format, format);
    const last = bound.at(-1);
    if (last?.kind === 'bound') {
      Object.assign(last, struck, { text: last.text + written });
    } else {
      bound.push({ kind: 'bound', text: written, item: id, ...struck });
    }
  }
  return bound;
}
