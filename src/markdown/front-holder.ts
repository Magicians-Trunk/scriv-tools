/** The item of the project that holds the front matter of a file. */
import type { CompiledFile } from '../compile/compile-files.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { EditingModel } from '../edit/editable.ts';
import { frontOf } from './held-changes.ts';
import type { HeldChange } from './held-changes.ts';

/** An item that holds a file's front matter. */
export interface FrontHolder {
  item: string;
  /** Whether the item holds nothing else. */
  isAlone: boolean;
}

/** An item's paragraphs, as plain text. */
export async function textsOf({ project, documents }: EditingModel, id: string): Promise<string[]> {
  return readParagraphs(project, await documents.promises.text(id)).map(({ text }) =>
    text.map((piece) => piece.text).join(''),
  );
}

/**
 * The first item of a file whose text is its front matter, or starts with it.
 *
 * @param fronts - The front matter as the compile writes it, and with its placeholders as written.
 */
export async function frontHolder(
  model: EditingModel,
  { items }: Pick<CompiledFile, 'items'>,
  fronts: readonly string[],
): Promise<FrontHolder | undefined> {
  for (const { id } of items) {
    const text = (await textsOf(model, id)).join('\n').trimEnd();
    if (fronts.includes(text)) {
      return { item: id, isAlone: true };
    }
    if (fronts.some((front) => text.startsWith(`${front}\n`))) {
      return { item: id, isAlone: false };
    }
  }
  return undefined;
}

/**
 * A change with its new front matter in its text, for the uncompile to bring back with the rest of
 * the item that holds both. Front matter that goes stays apart.
 */
export function withFront(change: HeldChange, compiled: string): HeldChange {
  const { front, ...rest } = change;
  return front ? { ...rest, text: front + change.text.slice(frontOf(compiled).length) } : change;
}
