/**
 * The rebase of Keep with Next. A restyle brings the Keep with Next of its style, and so would take
 * away what the other version says of it. A paragraph keeps with the next or does not, so two versions
 * never clash: the one that changed it from the base says it.
 */
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import type { DocumentEdit } from './editable.ts';
import { rebaseEdits } from './edit-rebase.ts';
import type { Moved } from './unsure-edits.ts';

type Keep = Extract<DocumentEdit, { kind: 'keep' }>;

/** Whether an edit turns Keep with Next on or off. */
export const isKeep = (edit: DocumentEdit): edit is Keep => edit.kind === 'keep';

/** Whether an edit restyles a paragraph. */
const restyles = (edit: DocumentEdit, paragraph: number) =>
  edit.kind === 'style' && edit.paragraph === paragraph;

/**
 * Theirs' edits to Keep with Next, over ours' edits `over`, once the others of theirs are `made`.
 * Where theirs' restyle of the paragraph is in conflict, what it brought is too.
 */
export function keepsOver(
  edits: readonly DocumentEdit[],
  over: readonly DocumentEdit[],
  base: readonly ParagraphFace[],
  made: Moved,
): Moved {
  const others = over.filter((edit) => !isKeep(edit));
  const result: Moved = { edits: [], conflicts: [] };
  for (const from of edits.filter(isKeep)) {
    const { paragraph } = from;
    if (made.conflicts.some(({ edit }) => restyles(edit, paragraph))) {
      continue;
    }
    const was = base[paragraph]!.keeps;
    const ours = over.filter(isKeep).find((edit) => edit.paragraph === paragraph)?.keep ?? was;
    const keep = from.keep === was ? ours : from.keep;
    if (keep === ours && !made.edits.some((edit) => restyles(edit.from, paragraph))) {
      continue;
    }
    const moved = rebaseEdits([{ ...from, keep }], others);
    result.edits.push(...moved.edits.map((to) => ({ from, to })));
    result.conflicts.push(...moved.conflicts);
  }
  return result;
}
