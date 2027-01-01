/** The headings and definitions of a text whose links go by name, as MultiMarkdown finds them. */
import { definedLabels, markdownHeadings } from './heading-anchors.ts';
import type { MarkdownHeading } from './heading-anchors.ts';

/** What a link by name needs of a heading. */
export type NamedHeading = Omit<MarkdownHeading, 'anchor' | 'depth'> & {
  /** The conversion of rich text escaped its hashes, so Markdown reads no heading there. */
  isEscaped?: true;
};

/** What a text gives names to. */
export interface NamesIn {
  /** The headings that Markdown reads in the text, in order. */
  read: readonly NamedHeading[];
  /** The label of each definition of a link in the text. */
  defined: readonly string[];
}

/**
 * What only a read of the Markdown can tell: a fence, HTML, an underlined heading, a heading that is
 * indented or in a list or a quote, a definition, or a character that ends a line in JavaScript alone.
 */
const NEEDS_READ =
  /^[ \t>*+\-\d.)]*(?:```|~~~|<|=+[ \t]*$|-[ \t]*$)|^[ \t>*+\-\d.)]+#|\]:|[\r\u2028\u2029]/m;

/** A heading with hashes at the start of a line: the hashes and the space after them, then its text. */
const HASHED = /^(#{1,6}(?:[ \t]+|$))(.*)$/gm;

/** The hashes that close a heading, and the spaces around them. */
const CLOSING = /(?:^|[ \t]+)#*[ \t]*$/;

/** The heading of a line that `HASHED` finds. */
function hashedHeading({ index, 0: line, 1: hashes, 2: rest }: RegExpExecArray): NamedHeading {
  const written = rest!.replace(CLOSING, '');
  const end = index + line.length;
  return {
    start: index,
    end,
    written,
    // The place after a heading with no text is the end of its line.
    writtenEnd: written === '' ? end : index + hashes!.length + written.length,
    get text() {
      return markdownHeadings(line, false)[0]!.text;
    },
  };
}

/**
 * The headings and definitions of a text. A read of the Markdown takes long in a long text, so a text
 * whose headings are all plain lines with hashes has them from its lines.
 *
 * @param text - The text of the sections, joined.
 */
export function namesIn(text: string): NamesIn {
  if (NEEDS_READ.test(text)) {
    return { read: markdownHeadings(text, false), defined: definedLabels(text) };
  }
  return { read: Array.from(text.matchAll(HASHED), hashedHeading), defined: [] };
}
