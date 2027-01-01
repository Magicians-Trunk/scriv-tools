/** The one of a format's styles that counts for some text. */
import type { CompileFormat, FormatStyle } from './compile-format.ts';

/** A style of a format by its name, for a paragraph or for a run of text inside one. */
export function styleNamed(
  { styles }: Pick<CompileFormat, 'styles'>,
  name: string | undefined,
  scope: 'paragraph' | 'character',
): FormatStyle | undefined {
  const style = name === undefined ? undefined : styles.get(name);
  return scope === 'character' ? (style?.characterTwin ?? style) : style;
}
