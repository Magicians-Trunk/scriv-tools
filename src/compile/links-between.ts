/** The document links from each file of a compile to the sections of the others. */
import type { LinkWriter } from '../rtf/written-links.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import type { PreparedCompile } from './compile.ts';
import { linkText, LinkWarnings } from './compile-links.ts';
import type { FileAddress } from './file-address.ts';
import { sectionHeadings } from './heading-anchors.ts';
import type { Stray } from './heading-keys.ts';
import { headingOf } from './heading-labels.ts';
import { joinSections } from './join-sections.ts';
import { openingItem, openingText } from './opening-item.ts';
import type { PreparedSection } from './section.ts';

/**
 * Links from each file to the sections of others, each to the other file. A link goes to the file
 * alone, as a heading is only a name in Scrivener's compile, which writes no anchor for a file to
 * link to. Where the format writes Pandoc's syntax, it goes to the heading's anchor in its own
 * file. A link to the item that opens its file goes to the file alone there too, since the top of
 * the file and the start of that item are one place.
 */
export function linksBetween(
  { format, warn }: PreparedCompile,
  written: [string, PreparedSection[]][],
  addressOf: FileAddress,
) {
  const placed = written.flatMap(([name, sections]) =>
    sections.map((section) => ({ name, section })),
  );
  const sections = placed.map(({ section }) => section);
  const headings = joinSections(sections, format).headings();
  const places = new Map(placed.map((place) => [place.section.item.id, place]));
  // The headings of a file read the whole file, so they are read only at the first link, and once.
  let linked: ReadonlyMap<string, LinkedHeading> | undefined;
  const linkedIn = () =>
    new Map(
      format.usePandocSyntax
        ? written.flatMap(([, held]) => linkedHeadings(joinSections(held, format)))
        : [],
    );
  const warnings = new LinkWarnings(sections, warn);
  return (from: string): LinkWriter =>
    (id, typed, _plain, holder) => {
      const place = places.get(id);
      if (!place) {
        return undefined;
      }
      const { name, section } = place;
      const heading = headings.get(id);
      linked ??= linkedIn();
      const goes = linked.get(id);
      const text = heading ? linkText(format, section, heading, typed) : typed;
      if (heading) {
        warnings.styled(format, typed, text, section, holder);
      }
      if (format.usePandocSyntax) {
        warnings.strays(strayByAnchor(goes, section, format), text, section, holder);
      }
      return {
        text,
        href: `${addressOf(from, name)}${fragmentOf(goes, section)}`,
      };
    };
}

/** The heading that a link to an item of another file goes to. */
interface LinkedHeading {
  anchor: string;
  /** Whether the item opens its file, so that the file alone leads there. */
  opens: boolean;
}

/** The heading of each item of a file, with the item. */
function linkedHeadings(file: BoundText): [string, LinkedHeading][] {
  const headings = sectionHeadings(file);
  const opening = openingItem(file.text, headings) ?? openingText(file);
  return [...headings].map(([id, { anchor }]) => [id, { anchor, opens: id === opening }]);
}

/**
 * The end of a link to another file. It is empty where the item opens the file. A heading with no
 * anchor under a prefix outside its hashes gives none either, so the link goes to the file.
 */
function fragmentOf(goes: LinkedHeading | undefined, { layout }: PreparedSection): string {
  const isUnderPrefix =
    layout !== undefined && layout.titles.prefix.length > 0 && !layout.titles.prefixInsideHashes;
  return goes === undefined || goes.opens || (goes.anchor === '' && isUnderPrefix)
    ? ''
    : `#${goes.anchor}`;
}

/** Why a link to another file leads to no heading of its section. A section with none has no reason. */
function strayByAnchor(
  goes: LinkedHeading | undefined,
  { layout, title }: PreparedSection,
  format: CompileFormat,
): Stray | undefined {
  if (goes !== undefined) {
    return goes.anchor === '' && !goes.opens ? 'unnamed' : undefined;
  }
  return layout && headingOf(layout, title, format) !== 'none' ? 'unread' : undefined;
}
