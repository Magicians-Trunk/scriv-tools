/** What the build of a paragraph keeps of the settings that shaped it. */
import type { OutputNode } from '../compile/output.ts';
import type { Shaper } from '../rtf/shaper.ts';
import type { NamedStyle, StyleEnvironment } from './paragraph-styles.ts';
import type { ResolvedNode } from './resolve-markup.ts';

/** The setting that writes the marks of bold and italics. */
export const CONVERTED: readonly Shaper[] = [{ settings: ['text-to-markdown/bold-and-italic'] }];

/** The style that a node names. A node with no source is one that the section layout puts there. */
export function styleAt(
  { name, scope, source }: Extract<ResolvedNode, { kind: 'style' }>,
  { layoutShaper: by, styleOf }: StyleEnvironment,
): NamedStyle {
  const named = styleOf(name, scope);
  return by && source === '' ? { ...named, by } : named;
}

/** The output of a comment or an annotation, whose markers a setting writes, or of its words. */
export const remarkOf = (
  children: OutputNode[],
  remark: Extract<ResolvedNode, { kind: 'remark' }>,
  { keepsShapers }: StyleEnvironment,
): OutputNode => ({
  kind: 'remark',
  children,
  ...('words' in remark ? { words: remark.words } : {}),
  ...(keepsShapers && 'setting' in remark ? { shapers: [{ settings: [remark.setting] }] } : {}),
});
