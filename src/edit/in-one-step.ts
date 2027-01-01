/** A change to a document that holds it whole: made in a copy, and put in the document at its end. */
import type { DocumentText } from '../document/document.ts';

/**
 * Changes a document in one step. The change works on a copy, for as long as it reads files, and the
 * document takes the result once the change ends. So a change that stops, such as on a picture whose
 * file fails to read, leaves the document as it was. A change gives the document its paragraphs and
 * lists anew, so a caller looks each one up again after it.
 *
 * @param document - The document, which stays the same object.
 * @param change - Changes the copy that it gets.
 */
export async function inOneStep(
  document: DocumentText,
  change: (copy: DocumentText) => Promise<void>,
): Promise<void> {
  const copy = structuredClone(document);
  await change(copy);
  Object.assign(document, copy);
}
