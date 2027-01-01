/** Where links point, and how a link's field and address write that. */
/** Where a link points: another binder item, a linked comment, or an address. */
export type LinkTarget =
  | {
      /** A link to another binder item (`scrivlnk://`). */
      kind: 'document';
      /** The binder ID of the item. */
      id: string;
    }
  | {
      /** A link to a linked comment (`scrivcmt://`). */
      kind: 'comment';
      /** The comment's ID. */
      id: string;
    }
  | {
      /** A link to anywhere else. */
      kind: 'address';
      /** The address, as written. */
      address: string;
    };

/**
 * The target of a link that an ingest has a compile write as its words, whatever its settings say.
 * No project file holds the number, which tells the link from the others.
 */
export type NumberedTarget = LinkTarget & { asWords: number };

/** Whether a compile writes a link to this target as its words. */
export const isNumbered = (target: LinkTarget): target is NumberedTarget => 'asWords' in target;

/** The target of a `HYPERLINK "…"` field instruction. Nothing for other fields. */
export function hyperlinkTarget(instruction: string): string | undefined {
  return /^\s*HYPERLINK\s+"([^"]*)"/.exec(instruction)?.[1];
}

/** Link targets for a linked comment and for another binder item. */
const COMMENT_LINK = 'scrivcmt://';

const DOCUMENT_LINK = 'scrivlnk://';

/** Where a link goes, as its field and a Markdown link write it. */
export function linkAddress(target: LinkTarget): string {
  if (target.kind === 'document') {
    return `${DOCUMENT_LINK}${target.id}`;
  }
  if (target.kind === 'comment') {
    return `${COMMENT_LINK}${target.id}`;
  }
  return target.address;
}

/** Whether a link's field can hold an address. The field ends the address at a quote mark. */
export const isHeldAddress = (address: string): boolean => !address.includes('"');

/** The field instruction of a link to a target. */
export function linkField(target: LinkTarget): string {
  return `HYPERLINK "${linkAddress(target)}"`;
}

/** Reads a link's address once, by its scheme. */
export function linkTarget(target: string): LinkTarget {
  if (target.startsWith(DOCUMENT_LINK)) {
    return { kind: 'document', id: target.slice(DOCUMENT_LINK.length) };
  }
  if (target.startsWith(COMMENT_LINK)) {
    return { kind: 'comment', id: target.slice(COMMENT_LINK.length) };
  }
  return { kind: 'address', address: target };
}
