/**
 * The numbers that an ingest gives the links of a project, where the compile converts no links. A
 * number tells one link from another, and the compile writes a link that has one as its words.
 */
import type { ScrivenerModel } from '../project/model.ts';
import { documentsWith } from '../compile/changed-model.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import type { DocumentText } from '../document/document.ts';
import { isWholeInclude } from '../document/link-placeholders.ts';
import type { LinkNode } from '../edit/link-pieces.ts';
import { flatten } from '../project/project.ts';
import { isNumbered } from '../rtf/link-target.ts';
import { mapMarkup } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { linkedParagraphs } from './linked-paragraphs.ts';

/** A document with each link of its text and its comments as `change` gives it. */
function withLinks(document: DocumentText, change: (link: LinkNode) => MarkupNode): DocumentText {
  return {
    ...document,
    paragraphs: document.paragraphs.map((paragraph) => ({
      ...paragraph,
      content: mapMarkup(paragraph.content, (node) =>
        node.kind === 'link' ? change(node) : undefined,
      ),
    })),
    comments: document.comments.map((comment) => ({
      ...comment,
      text: withLinks(comment.text, change),
    })),
  };
}

/** Whether Markdown reads a link to this address as a link. */
const readsAsLink = (address: string): boolean =>
  linkedParagraphs(`[link](${address})`).links.length === 1;

/** The documents of a project that hold links, by their items, with a number on each link. */
export interface NumberedLinks {
  documents: Map<string, DocumentText>;
  /** The numbers of the links that no Markdown can say, which every compile writes as words. */
  unread: Set<number>;
}

/** Gives each link of a project a number of its own, but for one that no compile writes as a link. */
export async function numberedLinks({
  project,
  documents,
}: ScrivenerModel): Promise<NumberedLinks> {
  const found: NumberedLinks = { documents: new Map(), unread: new Set() };
  let last = 0;
  for (const { id } of flatten(project.binder)) {
    const before = last;
    const document = withLinks(await documents.promises.text(id), (link) => {
      const { target, content } = link;
      if (target.kind === 'comment' || isWholeInclude(content)) {
        return link;
      }
      last += 1;
      if (target.kind === 'address' && !readsAsLink(target.address)) {
        found.unread.add(last);
      }
      return { ...link, target: { ...target, asWords: last } };
    });
    if (last > before) {
      found.documents.set(id, document);
    }
  }
  return found;
}

/** The model with these documents in the place of its own. */
export const holding = (
  model: ScrivenerModel,
  documents: ReadonlyMap<string, DocumentText>,
): ScrivenerModel => ({
  ...model,
  documents: documentsWith(model.documents, {
    text: (id, part = 'content') => (part === 'content' ? documents.get(id) : undefined),
  }),
});

/** Documents with each link as `change` gives it. */
export const changedLinks = (
  documents: ReadonlyMap<string, DocumentText>,
  change: Parameters<typeof withLinks>[1],
): Map<string, DocumentText> =>
  new Map([...documents].map(([id, document]) => [id, withLinks(document, change)]));

/** A link that the compile writes as its settings say. */
export function withoutNumber(link: LinkNode): MarkupNode {
  if (!isNumbered(link.target)) {
    return link;
  }
  const { asWords: _asWords, ...target } = link.target;
  return { ...link, target };
}

/** The links of a document's text and its comments, in order. */
export function linksIn(document: DocumentText): LinkNode[] {
  const links: LinkNode[] = [];
  withLinks(document, (link) => {
    links.push(link);
    return link;
  });
  return links;
}

/** The number of each link in a document that has one. */
const numbersIn = (document: DocumentText): number[] =>
  linksIn(document).flatMap(({ target }) => (isNumbered(target) ? [target.asWords] : []));

/** A document with each link as the compile's settings write it. */
export const plainLinks = (document: DocumentText): DocumentText =>
  withLinks(document, withoutNumber);

/** The change set with each link in its documents as the compile's settings write it. */
export function withPlainLinks(set: ChangeSet): ChangeSet {
  return {
    ...set,
    items: set.items.map(({ text, ...item }) => ({
      ...item,
      ...(text ? { text: { ...text, document: plainLinks(text.document) } } : {}),
    })),
    documents: set.documents.map((each) => ({ ...each, text: plainLinks(each.text) })),
  };
}

/** The numbers of the links that a project holds with a change set in it. */
export async function numbersHeld(
  model: ScrivenerModel,
  set: ChangeSet | undefined,
): Promise<Set<number>> {
  const changed = new Map(
    (set?.items ?? []).flatMap(({ item, text }) => (text ? [[item, text.document]] : [])),
  );
  const held = new Set((set?.documents ?? []).flatMap(({ text }) => numbersIn(text)));
  for (const { id } of flatten(model.project.binder)) {
    const document = changed.get(id) ?? (await model.documents.promises.text(id));
    for (const number of numbersIn(document)) {
      held.add(number);
    }
  }
  return held;
}
