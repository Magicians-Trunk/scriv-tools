/** What the compile writes for a document link once every heading is final. */

/** A document link as written: to a reference in the same text, or to another file. */
export type WrittenLink = {
  /** The link's text. */
  text: string;
} & (
  | {
      /** The reference it links to: the name or label of a heading in the same text. */
      ref: string;
    }
  | {
      /** The file it links to. */
      href: string;
    }
  | {
      /** It links to nothing, and is its text alone. */
      plain: true;
    }
);

/**
 * What a document link becomes: a written link, or plain text when it has neither. A `plain` link
 * takes only the written link's text. `from` gives the binder ID of the item whose text holds the
 * link, if one does.
 */
export type LinkWriter = (
  item: string,
  text: string,
  plain: boolean,
  from: () => string,
) => WrittenLink | undefined;

/** A written link that leads somewhere. */
export type LeadingLink = Exclude<WrittenLink, { plain: true }>;

/** What a link to a file starts and ends with, after its text. */
const FILE_END = /^\]\((?<address>.*)\)$/;

/** The address in the end of a written link, as `linkEnd` writes it. None for one to a reference. */
export const endAddress = (end: string): string | undefined => FILE_END.exec(end)?.groups!.address;

/** What closes a written link: its reference, unless its text says the same, or its file. */
export function linkEnd(written: LeadingLink): string {
  if ('href' in written) {
    return `](${written.href})`;
  }
  return `][${written.ref === written.text ? '' : written.ref}]`;
}
