/** The addresses that a compile writes for the links between a project's items. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { endAddress } from '../rtf/written-links.ts';

/** The address of each item that some items link to, by the binder ID of the item that links. */
export type SectionLinks = Map<string, Map<string, string>>;

/**
 * The addresses of the items that each section of a compiled text links to. A link that the compile
 * writes as plain text, or to a label, has none.
 *
 * @param text - The text, with its links written.
 */
export function sectionLinks(text: BoundText): SectionLinks {
  const links: SectionLinks = new Map();
  const ends = text.marks.filter(ofKind('link')).filter(({ edge }) => edge === 'close');
  for (const { item, start, end } of text.marks.filter(ofKind('section'))) {
    for (const each of ends.filter((link) => start <= link.start && link.end <= end)) {
      const address = endAddress(text.text.slice(each.start, each.end));
      if (address !== undefined) {
        links.set(item, (links.get(item) ?? new Map()).set(each.link, address));
      }
    }
  }
  return links;
}
