/**
 * Link reference definitions at Markdown's edge. A project holds a link by its address alone, so a
 * link or picture that names its address through a definition reads as one that gives it inline.
 */
import type { Definition, Nodes, Root, RootContent } from 'mdast';
import type { Extension } from 'mdast-util-from-markdown';
import { spanOf } from './typed-places.ts';

declare module 'mdast' {
  interface LinkData {
    /** The definition that the link took its address from, if it took it from one. */
    definition?: string;
  }
  interface ImageData {
    /** The definition that the picture took its address from, if it took it from one. */
    definition?: string;
  }
}

/** The definition that a link or picture took its address from, if it took it from one. */
export const namedDefinition = (node: Nodes): string | undefined =>
  node.type === 'link' || node.type === 'image' ? node.data?.definition : undefined;

/** What a definition gives a link or picture that names it. */
export type Address = Pick<Definition, 'url' | 'title'>;

/** Each definition under a node, by the identifier that a reference to it names. */
function addressesIn(node: Nodes, addresses = new Map<string, Address>()): Map<string, Address> {
  if (node.type === 'definition') {
    const { url, title } = node;
    addresses.set(node.identifier, { url, ...(title ? { title } : {}) });
  }
  if ('children' in node) {
    for (const child of node.children) {
      addressesIn(child, addresses);
    }
  }
  return addresses;
}

/**
 * Makes each reference under a node the link or picture its definition gives. The parser reads a
 * reference only where the Markdown defines it, so each one has its address.
 */
function resolve(node: Nodes, addresses: Map<string, Address>): void {
  if (!('children' in node)) {
    return;
  }
  node.children = node.children.map((child) => {
    if (child.type === 'linkReference') {
      const { children, identifier, position } = child;
      const data = { definition: identifier };
      return { type: 'link', ...addresses.get(identifier)!, children, data, position };
    }
    if (child.type === 'imageReference') {
      const { alt, identifier, position } = child;
      const data = { definition: identifier };
      return { type: 'image', ...addresses.get(identifier)!, alt, data, position };
    }
    return child;
  }) as typeof node.children;
  for (const child of node.children) {
    resolve(child, addresses);
  }
}

/** Reads Markdown: a reference to a link reference definition is a link to its address. */
export const resolvedReferences: Extension = {
  transforms: [
    (tree: Root) => {
      resolve(tree, addressesIn(tree));
    },
  ],
};

/** The definitions of links and footnotes under nodes, one after another. */
export const definitionsIn = (nodes: readonly RootContent[], body: string): string =>
  nodes
    .flatMap((node): string[] => {
      if (node.type === 'definition' || node.type === 'footnoteDefinition') {
        return [body.slice(spanOf(node).start, spanOf(node).end)];
      }
      return 'children' in node ? [definitionsIn(node.children, body)] : [];
    })
    .filter((text) => text !== '')
    .join('\n\n');
