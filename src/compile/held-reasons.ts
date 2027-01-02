/**
 * Which reasons of the steps apply to an item. A step that leaves comments out, or fills in
 * placeholders, explains no change to an item that holds none.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { LeavesOut } from '../steps/runs-back.ts';
import type { NoMapBack } from './no-map-back.ts';
import { parsePlaceholders } from './placeholder-syntax.ts';
import { layoutOf } from './recompile.ts';

/** Whether some text has a placeholder. */
const hasPlaceholder = (text: string): boolean =>
  parsePlaceholders(text).some(({ kind }) => kind === 'placeholder');

/** The pieces of a document's text, with those of its linked comments and footnotes. */
const piecesOf = (project: ScrivenerModel['project'], document: DocumentText): Inline[] =>
  [document, ...document.comments.map((comment) => comment.text)].flatMap((each) =>
    readParagraphs(project, each).flatMap(({ text }) => text),
  );

/** The Markdown that brings text of a kind that an option leaves out. */
const BROUGHT: Partial<Record<LeavesOut, RegExp>> = {
  removeFootnotes: /\[\^[^\]]+\]/,
  deleteStruckThrough: /~~/,
};

/** What each option leaves out, among the linked comments and the pieces of an item's documents. */
const LEFT_OUT: Record<
  LeavesOut,
  (documents: readonly DocumentText[], pieces: Inline[]) => boolean
> = {
  removeAnnotations: (_, pieces) => pieces.some(({ note }) => note === 'annotation'),
  removeComments: (documents) =>
    documents.some(({ comments }) => comments.some(({ footnote }) => !footnote)),
  removeFootnotes: (documents, pieces) =>
    pieces.some(({ note }) => note === 'footnote') ||
    documents.some(({ comments }) => comments.some(({ footnote }) => footnote === true)),
  deleteStruckThrough: (_, pieces) => pieces.some(({ strike }) => strike === true),
};

/**
 * The reasons that can apply to changes to an item, by what the item holds and what the changes bring.
 *
 * @param model - The project as committed.
 * @param item - The item.
 * @param brought - The text of each change, as the file has it.
 * @param reasons - Why the changes compile otherwise.
 */
export async function reasonsHeld(
  model: ScrivenerModel,
  item: BinderItem,
  brought: readonly string[],
  reasons: readonly NoMapBack[],
): Promise<NoMapBack[]> {
  const { promises } = model.documents;
  const documents = [await promises.text(item.id), await promises.text(item.id, 'notes')];
  const pieces = documents.flatMap((document) => piecesOf(model.project, document));
  const titles = layoutOf(model, item)?.titles;
  const words = [
    item.title ?? '',
    await promises.synopsis(item.id),
    ...pieces.map((piece) => piece.text),
    ...brought,
  ];
  // A placeholder can put in a document of its own, with all that it holds.
  const isFilled =
    words.some(hasPlaceholder) ||
    [...(titles?.prefix ?? []), ...(titles?.suffix ?? [])].some(
      ({ kind }) => kind === 'placeholder',
    );
  return reasons.filter(
    (each) =>
      isFilled ||
      (each.reason === 'left-out'
        ? LEFT_OUT[each.option](documents, pieces) ||
          brought.some((text) => BROUGHT[each.option]?.test(text))
        : each.reason !== 'placeholders'),
  );
}
