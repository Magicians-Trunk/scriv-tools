/** A compile's parts joined into its text, with its headings labelled and its links written. */
import { definitionOf } from '../document/compiled-images.ts';
import { inMarkdownStyle } from '../document/styled-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { LinkWriter } from '../rtf/written-links.ts';
import type { CompileWarning } from './compile-contents.ts';
import { byAnchor, byLabel, LinkWarnings, linkWriter, once } from './compile-links.ts';
import {
  escapedSections,
  labelHeadings,
  linkedLabels,
  placedLabels,
  readSections,
} from './heading-labels.ts';
import type { CompileFormat } from './compile-format.ts';
import type { PreparedNote } from './note-definitions.ts';
import { headingAnchors, linkingHeadings, titleHeadings } from './heading-anchors.ts';
import { namesIn } from './named-headings.ts';
import { withImageLabels } from './image-names.ts';
import { joinedWarnings } from './joined-sections.ts';
import { joinSections } from './join-sections.ts';
import { headingContents, writeContents } from './table-of-contents.ts';
import type { TableOfContents } from './table-of-contents.ts';
import { typedHeadings } from './typed-headings.ts';
import type { PreparedSection } from './section.ts';

/** How the parts write what lies outside them. */
export interface PartsOptions {
  /** The project's table of contents settings. */
  contents: TableOfContents;
  /** Writes a link to a section that is not among the parts. */
  elsewhere?: LinkWriter;
  /** The reference label of each heading that repeats an earlier one. */
  labels?: Map<string, string>;
  /** The list of pages that `<$toc>` writes, in a compile to many files. */
  pages?: () => string;
  /** What comes last, after the footnotes. */
  last?: BoundText;
  /** Whether the text is a file that ends in a line break, where nothing comes last. */
  endsFile?: boolean;
  /** Hears of each link that leads to no heading of its own. */
  warn: (warning: CompileWarning) => void;
}

/**
 * The line break that ends a file, where the compile writes none there and the project does not say so.
 * Only the last paragraph of a text can say it, by a space of its own. A table, footnotes, the addresses
 * of images, a title and a style whose space the format sets have no place for it.
 */
const fileEnd = (text: BoundText): string =>
  text.text === '' || text.text.endsWith('\n') || text.holdsEnd() ? '' : '\n';

/**
 * Sections joined, after what comes first and before their images and footnotes. Each reference to an
 * image has a label of its own, and the `last` text comes after the footnotes. The headings
 * have their reference `labels`, and links to sections elsewhere are as `linkWriter` takes them.
 * A format that writes Pandoc's syntax counts its headings' anchors through these sections alone,
 * as GitHub counts a file's headings. `<$toc>` lists the headings, or the `pages`.
 */
export function writeParts(
  format: CompileFormat,
  first: BoundText[],
  sections: PreparedSection[],
  footnotes: PreparedNote[],
  {
    contents,
    elsewhere,
    labels: given = new Map(),
    pages,
    last,
    endsFile = false,
    warn,
  }: PartsOptions,
): BoundText {
  const { texts, defined: images } = withImageLabels([
    ...first,
    joinSections(sections, format),
    ...footnotes.map(({ definition }) => definition),
    last ?? BoundText.of(''),
  ]);
  const before = texts.slice(0, first.length);
  const joined = texts[first.length]!;
  const notes = texts.slice(first.length + 1, -1);
  joinedWarnings(joined, sections).forEach(warn);
  const defined = images.map(([label, image]) => `\n\n[${label}]: ${definitionOf(image, format)}`);
  const beside = [...before, ...notes];
  // MultiMarkdown reads metadata only at the top of a file, which is before the sections.
  const named = once(() => {
    const { read, defined: labelled } = namesIn(joined.text);
    return {
      read,
      titles: titleHeadings(joined, read),
      openings: typedHeadings(joined, read, escapedSections(sections)),
      defined: [...images.map(([name]) => name), ...labelled],
      linking: linkingHeadings(joined, read),
    };
  });
  // Anchors tell headings of one name apart themselves, so they need no labels.
  const labels = format.usePandocSyntax
    ? given
    : linkedLabels({ sections, format, beside, headings: named }, given);
  const whole = BoundText.join([...before, joined, ...defined, ...notes]);
  const target = format.usePandocSyntax
    ? byAnchor(() => headingAnchors(joined))
    : byLabel(labels, named);
  const warnings = new LinkWarnings(sections, warn);
  const links = linkWriter(format, sections, whole, { elsewhere, target, warnings });
  const read = labels.size === 0 ? new Set() : readSections(sections, format);
  const titled = whole.headings();
  const start = BoundText.join(before).text.length;
  const endOf = (id: string) => {
    const isTyped = !titled.has(id);
    const heading =
      read.has(id) || isTyped ? (named().titles.get(id) ?? named().openings.get(id)) : undefined;
    return heading && start + heading.writtenEnd;
  };
  const placed = placedLabels(whole, labels, endOf);
  const written = labelHeadings(whole, placed).writeLinks(links);
  const hidden = new Set(
    sections.filter(({ layout }) => layout?.hideInContents).map(({ item }) => item.id),
  );
  const headings = () => headingContents(whole, contents, format, placed, hidden);
  const names = new Map(sections.map(({ item, name }) => [item.id, name]));
  const nameOf = (item: string) => names.get(item)!;
  const text = inMarkdownStyle(
    writeContents(written, contents, { headings, pages, nameOf }).finish(),
    format.markdown,
  );
  const whatEnds = texts.at(-1)!;
  const end = endsFile && whatEnds.text === '' ? fileEnd(text) : '';
  return BoundText.join([text, end, whatEnds]);
}
