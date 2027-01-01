/** Headings whose number signs a compile that converts rich text writes twice. */
import type { RootContent } from 'mdast';
import type { ClassifyReading } from './classify-constructs.ts';

/**
 * Whether the compile writes the hashes of a heading twice: once for the header level of its style, as
 * the conversion of rich text does, and once in the style's own text.
 */
export function doublesHashes(
  { model, writing }: ClassifyReading,
  node: RootContent,
  style: string | undefined,
): boolean {
  const { headerLevel, prefix = '' } = model.format.styles.get(style ?? '') ?? {};
  return (
    node.type === 'heading' &&
    writing.scripts &&
    headerLevel !== undefined &&
    prefix.startsWith('#')
  );
}
