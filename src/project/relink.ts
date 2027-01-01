/**
 * Links that follow items to new IDs, and documents changed node by node: what a paste uses to
 * point the copies' links at the copies.
 */
import type { DocumentText } from '../document/document.ts';
import { linkField } from '../rtf/link-target.ts';
import { mapMarkup } from '../rtf/markup.ts';
import type { Formatted, MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/** What a binder ID becomes: the new ID of one of the copied items, and any other as it is. */
export type Rename = (id: string) => string;

/** A character format in a link's field, or in none. */
function withField(format: CharacterFormat, field: string | undefined): CharacterFormat {
  const { field: _was, ...rest } = format;
  return field === undefined ? rest : { ...rest, field };
}

/** Formatting inside a link, naming the link's field, as each run of a link's text does, or none. */
function inField<T extends Formatted>(formatted: T, field: string | undefined): T {
  const mixed = formatted.mixed?.map((part) => ({
    ...part,
    format: withField(part.format, field),
  }));
  return { ...formatted, format: withField(formatted.format, field), ...(mixed ? { mixed } : {}) };
}

/**
 * A node of a link's text, with formatting that names the link's field, or no field once the paste
 * takes out the link and keeps its words.
 *
 * @param node - A node of a link's text.
 * @param field - The link's field. Nothing takes the node out of any.
 * @returns The node changed, or nothing for one that has no formatting.
 */
export function fielded(node: MarkupNode, field: string | undefined): MarkupNode | undefined {
  if ('format' in node) {
    return inField(node, field);
  }
  if (!('open' in node || 'close' in node)) {
    return undefined;
  }
  const { open, close } = node;
  return {
    ...node,
    ...(open ? { open: inField(open, field) } : {}),
    ...(close ? { close: inField(close, field) } : {}),
  };
}

/**
 * A link to one of the copied items, that points at the copy's ID: its target, and the field
 * that holds each run of its text.
 *
 * @param node - A node of a document's markup.
 * @param rename - What each ID becomes.
 * @returns The link changed, or nothing for any other node, or a link to anything else.
 */
export function relinked(node: MarkupNode, rename: Rename): MarkupNode | undefined {
  if (node.kind !== 'link' || node.target.kind !== 'document') {
    return undefined;
  }
  const id = rename(node.target.id);
  if (id === node.target.id) {
    return undefined;
  }
  const target = { kind: 'document', id } as const;
  const field = linkField(target);
  return { ...node, target, content: mapMarkup(node.content, (inside) => fielded(inside, field)) };
}

/** What a node of a document's markup becomes: nothing leaves it as it is. */
export type MarkupChange = (node: MarkupNode) => MarkupNode | undefined;

/**
 * A document with each node of its text changed by `inText`, and each of its comments' by
 * `inComments`, or nothing when neither changed any.
 *
 * @param document - The document, which the function does not change.
 * @param inText - What each node of its paragraphs becomes.
 * @param inComments - What each node of its comments' paragraphs becomes.
 * @returns The changed document, or nothing when no node changed.
 */
export function mappedDocument(
  document: DocumentText,
  inText: MarkupChange,
  inComments: MarkupChange = inText,
): DocumentText | undefined {
  let changed = false;
  const counted =
    (change: MarkupChange): MarkupChange =>
    (node) => {
      const made = change(node);
      if (made) {
        changed = true;
      }
      return made;
    };
  const mapped = <T extends { content: MarkupNode[] }>(paragraphs: T[], change: MarkupChange) =>
    paragraphs.map((paragraph) => ({
      ...paragraph,
      content: mapMarkup(paragraph.content, change),
    }));
  const paragraphs = mapped(document.paragraphs, counted(inText));
  const comments = document.comments.map((comment) => ({
    ...comment,
    text: { ...comment.text, paragraphs: mapped(comment.text.paragraphs, counted(inComments)) },
  }));
  return changed ? { ...document, paragraphs, comments } : undefined;
}
