/** The edits of the linked comments of a document. */
import { commentChanges } from '../compare/document-compare.ts';
import type { DocumentText } from '../document/document.ts';
import type { DocumentEdit } from './editable.ts';
import type { Styles } from './edit-pieces.ts';

/** The edits of each linked comment that came, went or changed. */
export function commentGroups(project: Styles, was: DocumentText, now: DocumentText) {
  return commentChanges(project, was, now).map(({ id }) => {
    const comment = now.comments.find((each) => each.id === id);
    const edits: DocumentEdit[] = [{ kind: 'comment', id, ...(comment ? { comment } : {}) }];
    return { comment: id, edits };
  });
}
