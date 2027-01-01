/** Whether a file that comes in is the text of its item as the compile writes it. */
import type { BinderItem } from '../binder/binder-item.ts';
import { readText } from '../compile/compile.ts';
import { NoLastFormatError } from '../compile/no-last-format.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { UnsupportedError } from '../project/unsupported.ts';

/** An item's text as a compile of it alone writes it, or none where no format or setting gives one. */
async function writtenText(
  model: () => Promise<ScrivenerModel>,
  item: BinderItem,
): Promise<string | undefined> {
  try {
    // One document compiles whatever the contents filter takes.
    const { settings, ...rest } = await model();
    const { filter: _filter, ...unfiltered } = settings;
    return await readText({ ...rest, settings: unfiltered }, item);
  } catch (error) {
    if (error instanceof UnsupportedError || error instanceof NoLastFormatError) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Whether a file holds what a compile of its item alone writes, but for the line breaks at its end. The
 * compile can write less than the item holds, such as an inner item of a list with no indent. So the
 * text of such a file changes nothing in the item.
 *
 * @param model - Reads the model of the compile.
 * @param item - The item that the file goes to.
 * @param text - The text of the file.
 */
export async function isAsWritten(
  model: () => Promise<ScrivenerModel>,
  item: BinderItem,
  text: string,
): Promise<boolean> {
  const written = await writtenText(model, item);
  return written?.trimEnd() === text.trimEnd();
}
