/**
 * The order in which a section layout writes a section, for any form of its parts: the compile's
 * text, or a reader's pattern over that text. The compile and the classifier both write a section
 * through `assembleSection`, so the order and the small texts between the parts are the same for
 * both.
 */
import type { BackLink } from './back-links.ts';
import type { CompileFormat } from './compile-format.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { titleLine } from './title-styles.ts';
import { titleSpace } from './title-space.ts';
import { layoutText, prefixAlone, writesNothing } from './layout-lines.ts';
import type { SectionLayout } from './section-layout.ts';

/** How one form writes the parts of a section. */
export interface SectionForm<T> {
  /**
   * The layout's own text, its placeholders as written, which the compile fills later, and what it
   * binds to. Then which part of the layout it is.
   */
  layoutText: (text: string, marks?: readonly Mark[], part?: 'prefix' | 'suffix') => T;
  /** A title's prefix or suffix, the layout's own text, after the text that its style opens it with. */
  titlePart: (text: string, part: 'prefix' | 'suffix', open: string) => T;
  /** The empty lines round the title line, which the format's paragraph spacing makes. */
  spacing: (text: string) => T | string;
  /** The title. None when the section writes no title line. */
  title: T | undefined;
  /** Whether the title line holds a title, or its prefix and suffix alone. */
  hasTitle: boolean;
  /** A heading title's hashes, and the hashes that close it. None when the title is no heading. */
  hashes: { opening: T; again: T } | undefined;
  /** The link back to the item, which goes between the title and the parts. */
  backLink?: BackLink<T> | undefined;
  /** The item's metadata, synopsis, notes and text. None when the section has none of them. */
  parts: T | undefined;
}

/** A section in one form: its pieces in order, and what the separators after it need to know. */
export interface AssembledSection<T> {
  /** The pieces, in the order the section writes them. */
  written: (T | string)[];
  /** The empty lines a prefix with nothing after it dropped, which a custom separator keeps. */
  droppedBreaks: number;
  /** Whether it starts with a heading. */
  headed: boolean;
}

/**
 * A section as a layout writes it: the layout's prefix, its title line, then the item's parts,
 * then the layout's suffix, unless the suffix waits for the item's subdocuments. A prefix with
 * nothing after it in the section ends at its last written paragraph.
 *
 * @param layout - The section's layout.
 * @param format - The format, which closes headings with hashes and styles the title suffix.
 * @param form - How the form writes each part.
 * @returns The section's pieces in order, and what the separators after it need.
 */
export function assembleSection<T>(
  layout: SectionLayout,
  format: CompileFormat,
  form: SectionForm<T>,
): AssembledSection<T> {
  const { titles } = layout;
  const { title, hashes, parts, backLink } = form;
  const hasParts = parts !== undefined || backLink !== undefined;
  const titleFollows = title !== undefined && !layout.prefixAfterTitle;
  const lateSuffix = layout.suffixAfterSubdocuments;
  const suffix = lateSuffix
    ? form.layoutText('')
    : form.layoutText(layoutText(layout.suffixLines), layout.suffixMarks, 'suffix');
  const alone = !titleFollows && !hasParts && (lateSuffix || writesNothing(layout.suffixLines));
  const { text: prefixText, droppedBreaks } = alone
    ? prefixAlone(layout.prefixLines)
    : { text: layoutText(layout.prefixLines), droppedBreaks: 0 };
  const prefix = form.layoutText(prefixText, layout.prefixMarks, 'prefix');
  const back = backLink ? [backLink.text, parts === undefined ? '' : backLink.end] : [];
  const body = [...back, parts ?? ''];
  const section = (written: (T | string)[], headed = false) => ({ written, droppedBreaks, headed });
  if (title === undefined) {
    return section([prefix, ...body, suffix]);
  }
  const styled = titleLine(layout, format, form);
  const titleEnd = form.titlePart(styled.suffix, 'suffix', styled.opensPart.suffix);
  const titleStart = form.titlePart(styled.prefix, 'prefix', styled.opensPart.prefix);
  const inside = styled.deleted ? [] : [styled.opens, title, styled.closes];
  if (titles.runIn) {
    // Scrivener 3.5.2 puts a space between a run-in title with no suffix and the text after it.
    const gap = styled.suffix === '' && hasParts ? ' ' : '';
    return section([prefix, titleStart, ...inside, titleEnd, gap, ...body, suffix]);
  }
  const opening = hashes ? [hashes.opening, ' '] : [];
  const closing = hashes && format.addClosingHashes ? [' ', hashes.again] : [];
  const line = [
    styled.start,
    ...(titles.prefixInsideHashes ? [...opening, titleStart] : [titleStart, ...opening]),
    ...inside,
    ...(titles.suffixInsideHashes ? [titleEnd, ...closing] : [...closing, titleEnd]),
    styled.end,
  ];
  const lines = titleSpace(layout, format);
  const spaced = (text: string) => (format.paragraphSpacing ? form.spacing(text) : text);
  const space = {
    before: spaced(lines.before),
    after: (breaks: string) => spaced(lines.after(breaks)),
    end: spaced(lines.end),
  };
  // A title without hashes is not a heading, so the text follows on the next line.
  const gap = space.after(hashes || backLink ? '\n\n' : '\n');
  if (layout.prefixAfterTitle) {
    // An empty line sets a list or a table apart from the title, as MultiMarkdown needs.
    const before = layout.prefixStartsWithBlock ? space.after('\n\n') : gap;
    const follows = hasParts || prefixText !== '';
    const written = [space.before, ...line, follows ? before : '', prefix, ...body, suffix];
    return section([...written, follows ? '' : space.end], hashes !== undefined);
  }
  return section(
    [
      space.before,
      prefix,
      ...line,
      hasParts ? gap : '',
      ...body,
      suffix,
      hasParts ? '' : space.end,
    ],
    hashes !== undefined && !prefixText,
  );
}
