/**
 * The committed model with an item's parts as the changes to the compiled files give them, and
 * documents with some of them given.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentPart, DocumentText, ProjectDocuments } from '../document/document.ts';
import { readAgain } from '../document/document.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** An item's title, text, synopsis and notes, each to take the place of the model's. */
export interface ItemParts {
  /** Its title. */
  title?: string;
  /** Its text. */
  text?: DocumentText;
  /** Its synopsis. */
  synopsis?: string;
  /** Its notes. */
  notes?: DocumentText;
}

/** What gives the documents that changes hold: none for each document that they do not. */
interface GivenDocuments {
  /** An item's text or notes. */
  text: (id: string, part: DocumentPart | undefined) => DocumentText | undefined;
  /** An item's synopsis. */
  synopsis?: (id: string) => string | undefined;
}

/** Whether an edit put a line break in the text of some markup, which a read gives as a node of its own. */
const holdsLineBreak = (nodes: readonly MarkupNode[]): boolean =>
  nodes.some((node) =>
    node.kind === 'text'
      ? node.text.includes(LINE_BREAK)
      : 'content' in node && holdsLineBreak(node.content),
  );

/** A copy of a document that an edit changed, with each line break as a read of its file gives it. */
const asRead = (document: DocumentText | undefined): DocumentText | undefined =>
  document?.paragraphs.some(({ content }) => holdsLineBreak(content))
    ? readAgain(document)
    : structuredClone(document);

/** A project's documents, with each one that `given` holds in the place of the project's. */
export function documentsWith(
  { promises }: ProjectDocuments,
  { text, synopsis }: GivenDocuments,
): ProjectDocuments {
  // Each read gives its own copy, since an edit changes a document where it stands.
  const copied = (id: string, part: DocumentPart | undefined) => asRead(text(id, part));
  return {
    promises: {
      text: async (id, part) => copied(id, part) ?? (await promises.text(id, part)),
      synopsis: async (id) => synopsis?.(id) ?? (await promises.synopsis(id)),
    },
  };
}

/** The binder with one item's title changed, each item on its way to it copied. */
function retitled(binder: BinderItem[], id: string, title: string): BinderItem[] {
  return binder.map((item) => {
    if (item.id === id) {
      return { ...item, title };
    }
    const children = retitled(item.children, id, title);
    return children.some((child, at) => child !== item.children[at]) ? { ...item, children } : item;
  });
}

/** The committed model with one item's parts as the changes give them, and the rest as it was. */
export function changedModel(
  model: ScrivenerModel,
  id: string,
  parts: ItemParts = {},
): ScrivenerModel {
  const { title, text, synopsis, notes } = parts;
  const documents = documentsWith(model.documents, {
    text: (item, part) => (item === id ? (part === 'notes' ? notes : text) : undefined),
    synopsis: (item) => (item === id ? synopsis : undefined),
  });
  const binder =
    title === undefined ? model.project.binder : retitled(model.project.binder, id, title);
  return { ...model, documents, project: { ...model.project, binder } };
}
