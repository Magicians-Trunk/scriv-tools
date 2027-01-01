/** The stop of a compile whose different images share a file name. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { PreparedCompile } from './compile.ts';
import { oneImageEach } from './image-names.ts';
import { chosenSeparators, filledFor } from './section-separators.ts';
import { inItemAsync } from './section-entry.ts';

/**
 * Stops where two different images of a compile have one file name.
 *
 * @throws {@link UnsupportedError} On the second image, which names the item that it is in.
 */
export async function stopOnSharedNames(
  input: CompileInput,
  { metadata, sections, format, footnotes, suffix }: PreparedCompile,
): Promise<void> {
  const check = oneImageEach(input);
  const held: { text: BoundText | undefined; item: BinderItem }[] = [
    ...sections.flatMap(({ item, text, lateSuffix }) => [
      { item, text },
      { item, text: lateSuffix?.rest },
    ]),
    ...chosenSeparators(sections, format).map(({ text, next }) => ({
      item: next.item,
      text: filledFor(text, next, format)?.text,
    })),
    ...footnotes.map(({ item, definition }) => ({ item, text: definition })),
  ];
  await check(metadata);
  for (const { item, text } of held) {
    if (text) {
      await inItemAsync(input, item, () => check(text));
    }
  }
  await check(suffix);
}
