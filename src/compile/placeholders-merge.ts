/**
 * The merge of a changed text onto an item's own, where the item's text holds placeholders. A
 * change that goes over an edit of the item's own takes its place, unless it loses a placeholder
 * that the edit writes.
 */
import type { EditConflict } from '../edit/edit-rebase.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import { PlaceholderWordsError, spansIn } from './placeholders-back.ts';

/** The text that an edit writes, where it writes any. */
function textOf(edit: DocumentEdit): string {
  if (edit.kind === 'note') {
    return edit.text;
  }
  if (edit.kind !== 'replace' && edit.kind !== 'inlines') {
    return '';
  }
  return typeof edit.text === 'string' ? edit.text : edit.text.map((piece) => piece.text).join('');
}

/** The placeholders that an edit writes, each as written. */
const codesOf = (edit: DocumentEdit) => spansIn(textOf(edit)).map(({ text }) => text);

/** Whether an edit over another one loses a placeholder that the other one writes. */
function losesPlaceholder({ edit, over }: EditConflict): boolean {
  const kept = codesOf(edit);
  return codesOf(over).some((code) => !kept.includes(code));
}

/**
 * The changed text over each edit of the item's own, unless the change loses a placeholder that the
 * edit writes, which would give way to the words that it printed.
 *
 * @throws {@link PlaceholderWordsError} When a change goes over a placeholder.
 */
export function theirsWithPlaceholders(conflict: EditConflict): 'theirs' {
  if (losesPlaceholder(conflict)) {
    throw new PlaceholderWordsError();
  }
  return 'theirs';
}
