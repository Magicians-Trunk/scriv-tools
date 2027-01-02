/** The edits that a replace makes in one item's text, notes and snapshots, as the documents to save. */
import { writtenRtf } from '../document/document.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { makeEach } from '../edit/editable.ts';
import { inMakingOrder } from '../edit/making-order.ts';
import type { DocumentEdit, Editing } from '../edit/editable.ts';
import { inOneStep } from '../edit/in-one-step.ts';
import type { FontOf } from '../rtf/text-font.ts';
import type { IndexedTexts } from './indexed-text.ts';
import type { PlannedItem } from './project-replace-plan.ts';
import type { ItemDocumentsChange } from './save-types.ts';
import { snapshotHeld, withIndexedText } from './snapshot-text.ts';
import type { SnapshotText } from './snapshot-text.ts';

/**
 * Makes a document's edits, and skips each that would stop. It makes them all in one copy of the
 * document. Where one stops, it makes each half of them apart, so a stop costs a few more copies and
 * never one for each edit. Each edit changes words that are there, and the new text takes their
 * look, so no edit asks for the look of the project's plain text.
 *
 * @param document - The document, which the edits change where it stands.
 * @param edits - The edits, in the order that makes them.
 * @returns How many edits it made.
 */
async function edited(
  project: Editing,
  document: DocumentText,
  edits: readonly DocumentEdit[],
): Promise<number> {
  try {
    await inOneStep(document, (copy) => makeEach(project, copy, edits));
    return edits.length;
  } catch (failed) {
    if (!(failed instanceof EditError)) {
      throw failed;
    }
  }
  if (edits.length === 1) {
    return 0;
  }
  const half = Math.ceil(edits.length / 2);
  const made = await edited(project, document, edits.slice(0, half));
  return made + (await edited(project, document, edits.slice(half)));
}

/**
 * A replace's edits made in an item's snapshots, in a copy of the text that the plan holds, so the
 * plan stays as it was: each that changed, with its RTF and its entry in Scrivener's index of the
 * snapshots written anew, and how many edits it made.
 */
async function editedSnapshots(
  project: Editing,
  planned: NonNullable<PlannedItem['snapshots']>,
  texts: IndexedTexts,
  fontOf: FontOf,
) {
  let made = 0;
  const snapshots: SnapshotText[] = [];
  for (const { date, edits, document: parsed, held } of planned) {
    const document = structuredClone(parsed);
    const changed = await edited(project, document, inMakingOrder(edits));
    if (changed === 0) {
      continue;
    }
    made += changed;
    const indexed = held.indexed && withIndexedText(held.indexed, await texts.of(document));
    snapshots.push(snapshotHeld(date, writtenRtf(document, fontOf), indexed));
  }
  return { snapshots, made };
}

/** What a replace's edits to an item's text, notes and snapshots came to. */
export interface MadeEdits {
  /** The documents and snapshots that changed, to save. */
  change: ItemDocumentsChange;
  /** How many edits it made. */
  made: number;
}

/**
 * Makes the edits that a replace planned in an item's snapshots, then in its text and notes.
 *
 * @param project - The project, for what an edit reads of it.
 * @param documents - Its documents as promises, each read afresh for this change.
 * @param planned - What the replace changes in the item.
 * @param texts - What gives a text as the search index holds it.
 * @param fontOf - Gives the font of a snapshot's text that has none.
 * @returns What changed, to save, and how many edits it made.
 * @throws Error What stopped a read of a document.
 */
export async function editedItem(
  project: Editing,
  documents: Pick<DocumentReads, 'text'>,
  { item: { id }, content, notes, snapshots }: PlannedItem,
  texts: IndexedTexts,
  fontOf: FontOf,
): Promise<MadeEdits> {
  const change: ItemDocumentsChange = {};
  let made = 0;
  if (snapshots) {
    const snapshotsMade = await editedSnapshots(project, snapshots, texts, fontOf);
    if (snapshotsMade.made > 0) {
      change.snapshots = snapshotsMade.snapshots;
    }
    made += snapshotsMade.made;
  }
  for (const [part, edits] of [
    ['content', content],
    ['notes', notes],
  ] as const) {
    if (!edits?.length) {
      continue;
    }
    const document = await documents.text(id, part);
    const changed = await edited(project, document, inMakingOrder(edits));
    if (changed > 0) {
      change[part] = document;
      made += changed;
    }
  }
  return { change, made };
}
