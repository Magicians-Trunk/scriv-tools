/** The placeholders of an item and of a counter in the custom separator between two sections. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileFormat } from './compile-format.ts';
import type { ImageInput } from './placeholder-images.ts';
import { placeholderText, readPlaceholders } from './placeholder-syntax.ts';
import type { Evaluated } from './placeholders.ts';
import type { PreparedSection } from './section.ts';
import { chosenSeparator } from './section-separators.ts';
import { filledSeparator, imageTagText, isImageTag, leftFor } from './separator-images.ts';
import type { TagText } from './separator-images.ts';

/** Whether a separator holds a placeholder that is no image tag. */
export const asksOfItem = (typed: string): boolean =>
  readPlaceholders(typed).some((part) => part.kind === 'placeholder' && !isImageTag(part));

/**
 * The separator between two sections, with its placeholders filled in for the second one, as Scrivener
 * 3.5.2 writes `* <$title> <$n> *`, also in a separator that goes after the first one. A placeholder with a backslash before it stays as typed.
 *
 * @param input - The project, and the source of its images.
 * @param format - The format.
 * @param previous - The section that the separator goes after, if there is one.
 * @param entry - The section, before its own placeholders count.
 * @param evaluate - Fills in the placeholders of a text for an item.
 * @returns The separator, or nothing where it needs no more than its image tags.
 */
export async function itemSeparator(
  input: ImageInput,
  format: CompileFormat,
  previous: PreparedSection | undefined,
  entry: PreparedSection,
  evaluate: (text: string, item: BinderItem) => Promise<Evaluated>,
): Promise<PreparedSection['separator']> {
  const typed = previous ? chosenSeparator(previous, entry, format) : undefined;
  if (typed === undefined || !asksOfItem(typed)) {
    return undefined;
  }
  const filled = await filledSeparator(typed, async (tag): Promise<TagText> => {
    if (isImageTag(tag) || tag.slashes > 0) {
      return await imageTagText(input, tag);
    }
    try {
      const { text, leftAsWritten } = await evaluate(placeholderText(tag), entry.item);
      return leftAsWritten.length > 0 ? { left: leftAsWritten.join(', ') } : { text };
    } catch (error) {
      return leftFor(error);
    }
  });
  return { typed, filled: filled! };
}
