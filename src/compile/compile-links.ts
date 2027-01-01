/** How a compile writes document links. */
import type { CompileWarning } from './compile-contents.ts';
import { keyPlaces, STRAY, strayByName } from './heading-keys.ts';
import type { KeyedHeadings, Stray } from './heading-keys.ts';
import { charactersPart, headingOf, stylesAddition } from './heading-labels.ts';
import { writtenTitle } from '../document/escape-markdown.ts';
import { settingLabel, settingStop } from './register/setting-stop.ts';
import type { Heading } from '../rtf/heading-text.ts';
import type { LinkWriter } from '../rtf/written-links.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import type { PreparedSection } from './section.ts';
import type { SectionLayout } from './section-layout.ts';
import type { UnsupportedError } from '../project/unsupported.ts';

/** Where a document link goes: a reference, or an anchor. */
type Target = { ref: string } | { href: string };

/** The reference or the anchor of a target, as the link has it. */
const placeOf = (target: Target): string => ('ref' in target ? target.ref : target.href);

/** What ends the name in a link too early. */
const BRACKET = /[[\]]/;

/** Where links to the sections' headings go. */
export interface HeadingTarget {
  /**
   * Where a link to the heading of section `id` goes. With `read`, only Markdown says what the
   * heading's line holds. Nowhere where that needs a heading and Markdown reads none.
   */
  heading(id: string, heading: Heading, read: boolean): Target | undefined;
  /**
   * Where a link to section `id`, which has no heading of its own, goes: to the first heading in its
   * text. Where the text has none, there is nowhere to go.
   */
  opening(id: string): Target | undefined;
  /** Why a link to `place` leads to no heading of section `id`. Nothing where it does. */
  stray(id: string, place: string): Stray | undefined;
}

/** `read`, run at the first call only, its value kept for each call after. */
export function once<T>(read: () => T): () => T {
  let value: { held: T } | undefined;
  return () => (value ??= { held: read() }).held;
}

/**
 * Links to headings as Scrivener writes them: to the heading's first line, or the reference label
 * `labels` gives it. A link whose text is the same as that does not repeat it. `headings` reads the
 * whole text, so it runs only at the first link.
 */
export function byLabel(
  labels: ReadonlyMap<string, string>,
  headings: () => KeyedHeadings,
): HeadingTarget {
  const places = once(() => keyPlaces(headings(), labels));
  const strays = new Map<string, Stray | undefined>();
  return {
    heading: (id, { firstLine }, read) => {
      const ref = labels.get(id) ?? (read ? headings().titles.get(id)?.written : firstLine);
      return ref === undefined ? undefined : { ref };
    },
    opening: (id) => {
      const label = labels.get(id);
      if (label !== undefined) {
        return { ref: label };
      }
      const opening = headings().openings.get(id);
      // A square bracket ends the name in the link, so such a heading goes by its text alone.
      return opening && { ref: BRACKET.test(opening.written) ? opening.text : opening.written };
    },
    stray: (id, name) => {
      // Each link to a section has the same name, so the first one tells for them all.
      if (!strays.has(id)) {
        const { titles, openings } = headings();
        strays.set(id, strayByName(name, titles.get(id) ?? openings.get(id), places()));
      }
      return strays.get(id);
    },
  };
}

/**
 * Links to headings as GitHub reads them: to the anchor the heading has, `#anchor`. `read` gives
 * every heading's anchor. It reads the whole text, so it runs only at the first link, and once.
 */
export function byAnchor(read: () => ReadonlyMap<string, string>): HeadingTarget {
  const anchors = once(read);
  const goes = (id: string) => {
    const anchor = anchors().get(id);
    return anchor === undefined ? undefined : { href: `#${anchor}` };
  };
  return {
    heading: goes,
    opening: goes,
    stray: (id) => (anchors().get(id) === '' ? 'unnamed' : undefined),
  };
}

/** The stop on a link to a section's heading, which says why no link can name it. */
function headingStop(
  { item, name }: PreparedSection,
  layout: SectionLayout,
  why: string,
  correction: string,
): UnsupportedError {
  const place = `"${name}" in section layout "${layout.name}"`;
  const stop = settingStop(
    'title-links/link-to-section',
    `a document link to ${place}, whose heading ${why}`,
    correction,
  );
  stop.item = item.id;
  return stop;
}

/** Whether the line of a heading starts with a hash, so that a text before it keeps it from Markdown. */
function startsWithHash({ text }: BoundText, { firstLineEnd }: Heading): boolean {
  return text.startsWith('#', text.lastIndexOf('\n', firstLineEnd - 1) + 1);
}

/** What tells the caller of a link that the compile writes, but can't vouch for. */
export class LinkWarnings {
  readonly #sections: ReadonlyMap<string, PreparedSection>;
  readonly #warn: (warning: CompileWarning) => void;

  constructor(sections: readonly PreparedSection[], warn: (warning: CompileWarning) => void) {
    this.#sections = new Map(sections.map((section) => [section.item.id, section]));
    this.#warn = warn;
  }

  /** The words of a link and its place, then the title that it is to. */
  #named(text: string, to: PreparedSection, from: string): string {
    return `link "${text}" in "${this.#sections.get(from)!.name}", to "${to.name}"`;
  }

  /** Warns that a link leads to no heading of its own, where there is a reason. */
  strays(stray: Stray | undefined, text: string, to: PreparedSection, from: () => string): void {
    if (stray === undefined) {
      return;
    }
    const item = from();
    this.#warn({
      message: `${settingLabel('title-links/link-to-section')}: The ${this.#named(text, to, item)}, leads to no heading of its own. ${STRAY[stray]}`,
      item,
    });
  }

  /** Warns of the text of a style in a link whose title the compile updates, where there is some. */
  styled(
    format: CompileFormat,
    typed: string,
    text: string,
    to: PreparedSection,
    from: () => string,
  ): void {
    if (!updates(format, to, typed) || !to.layout || !showsStyle(to.layout, format)) {
      return;
    }
    const item = from();
    this.#warn({
      message: `${settingLabel('title-links/update')}: The compile writes the text of the style on the title prefix or suffix in the ${this.#named(text, to, item)}. No sample shows that link. To take that text out, take the style off the prefix and suffix.`,
      item,
    });
  }
}

/** What the links of a text need besides its sections. */
interface LinkOptions {
  /** Writes a link to an item not in the sections. By default it is plain text. */
  elsewhere?: LinkWriter | undefined;
  /** Where the links to the headings go. */
  target: HeadingTarget;
  /** Takes each link that leads to no heading of its own. */
  warnings: LinkWarnings;
}

/**
 * How the compile writes document links, once every heading is final. A link goes to the heading
 * of the section it links to, where `target` says. "Update titles in document links" gives a
 * link whose text is the section's title the heading's text instead, its title as typed and on one
 * line. `elsewhere` writes a link to an item not in these sections, by default as plain text. A
 * link to an item that has no heading goes to the first heading in its text, and is plain text when
 * the text has none. A link that leads to no heading of its own is written, with a warning.
 */
export function linkWriter(
  format: CompileFormat,
  sections: PreparedSection[],
  compiled: BoundText,
  { elsewhere = () => undefined, target, warnings }: LinkOptions,
): LinkWriter {
  const headings = compiled.headings();
  const compiledSections = new Map(sections.map((section) => [section.item.id, section]));
  return (id, text, plain, from) => {
    const section = compiledSections.get(id);
    if (!section) {
      return elsewhere(id, text, plain, from);
    }
    const heading = headings.get(id);
    // Plain text names the heading only in its text.
    if (plain) {
      const updated = heading && linkText(format, section, heading, text);
      if (updated === undefined) {
        return undefined;
      }
      warnings.styled(format, text, updated, section, from);
      return { text: updated, ref: '' };
    }
    const { title, layout } = section;
    // A section without a heading of its own links to the heading its text starts with.
    const kind = layout ? headingOf(layout, title, format) : 'none';
    if (!layout || kind === 'none') {
      const opening = target.opening(id);
      if (opening) {
        warnings.strays(target.stray(id, placeOf(opening)), text, section, from);
      }
      return opening && { text, ...opening };
    }
    if (!heading) {
      throw headingStop(
        section,
        layout,
        'has no text that a link can name',
        'Turn on Title in the section layout, and give the item a title. Take any line break off the start of the title prefix',
      );
    }
    const goes = target.heading(id, heading, kind === 'read');
    if (!goes) {
      if (startsWithHash(compiled, heading)) {
        throw headingStop(
          section,
          layout,
          'Markdown does not read as one',
          'Put the title on a line of its own that starts with its hashes',
        );
      }
      // A line that does not start with its hashes is no heading, so its link is plain text.
      return { text: linkText(format, section, heading, text), plain: true };
    }
    if (kind === 'read' && 'ref' in goes && BRACKET.test(goes.ref)) {
      throw headingStop(
        section,
        layout,
        'holds a square bracket, which ends its name in the link',
        'Take the square bracket out of the title and its styles',
      );
    }
    if (updates(format, section, text) && stylesAddition(layout, format)) {
      throw settingStop(
        'title-links/update',
        `a document link to a title of section layout "${layout.name}", whose prefix or suffix has a style that writes text`,
        "Take the style off the prefix and suffix, or turn off Update titles in document links in the format's Document Title Links",
      );
    }
    const updated = linkText(format, section, heading, text);
    warnings.strays(target.stray(id, placeOf(goes)), updated, section, from);
    // A link whose words are the name of the heading names it by them, escaped as they are.
    const named = 'ref' in goes && updated === writtenTitle(goes.ref, section.escapes);
    return { text: updated, ...goes, ...(named ? { ref: updated } : {}) };
  };
}

/**
 * A link's text, which "Update titles in document links" makes the heading's as typed: the title,
 * prefix and suffix out of the case the layout gives them, on one line, its spaces run together.
 * The prefix and the suffix each have a case of their own, apart from the title's (Title Case).
 */
export function linkText(
  format: CompileFormat,
  section: PreparedSection,
  { uncased }: Heading,
  text: string,
): string {
  const { title, layout, escapes } = section;
  if (!updates(format, section, text) || !layout) {
    return text;
  }
  const { titles } = layout;
  // Only a title with a prefix or a suffix changes in a link, to match L&L manual 10.1.4, Creating
  // Cross-References for your Readers.
  if (titles.prefix.length === 0 && titles.suffix.length === 0) {
    return text;
  }
  const typed = writtenTitle((layout.includeTitles && title) || '', escapes);
  const { prefix = '', suffix = '' } = uncased;
  // A title with no prefix keeps its name and suffix, since the link needs words.
  if (format.titleLinksPrefixOnly && prefix.trim() !== '') {
    return oneLine(prefix);
  }
  // With no title after it, a prefix has nothing to be apart from.
  const start = typed === '' ? prefix : separatedPrefix(prefix, format);
  return oneLine(
    `${start}${typed}${format.titleLinksExcludeSuffix ? '' : markedSuffix(suffix, format)}`,
  );
}

/** A title suffix between the format's markers, which go inside the spaces at its ends. */
function markedSuffix(
  suffix: string,
  { titleLinksSuffixMarkers: { open, close } }: CompileFormat,
): string {
  const words = suffix.trim();
  return words === '' ? suffix : suffix.replace(words, () => `${open}${words}${close}`);
}

/**
 * Whether a link that takes the prefix and suffix of a title takes the text of a style with them. Only
 * a character style's goes in: a paragraph style writes its text around the whole title, and Scrivener
 * 3.5.2 leaves it out of the link too. A part in a case of the layout's goes in without it.
 */
function showsStyle(layout: SectionLayout, format: CompileFormat): boolean {
  const { prefixCase, suffixCase } = layout.titles;
  const takesSuffix = !format.titleLinksPrefixOnly && !format.titleLinksExcludeSuffix;
  return (
    (prefixCase === 'Normal' && charactersPart(layout, format, 'titlePrefix')) ||
    (takesSuffix && suffixCase === 'Normal' && charactersPart(layout, format, 'titleSuffix'))
  );
}

/** Whether a link takes the prefix and suffix of the title that it reads as. */
const updates = (
  { updateTitleLinks }: CompileFormat,
  { name, escapes }: PreparedSection,
  text: string,
): boolean => updateTitleLinks && text === writtenTitle(name, escapes);

/** What ends a title prefix: punctuation and white space. */
const PREFIX_END = /[\p{P}\s]+$/u;

/** The line breaks that end a title prefix. */
const PREFIX_BREAKS = /\n+$/;

/**
 * A title prefix with the format's own separator in place of the one that ends it. With Only
 * override prefixes containing return characters, only line breaks are one, and a prefix with none
 * at its end stays.
 */
function separatedPrefix(prefix: string, { titleLinksSeparator: own }: CompileFormat): string {
  if (!own || prefix === '') {
    return prefix;
  }
  const end = own.newlinesOnly ? PREFIX_BREAKS : PREFIX_END;
  if (own.newlinesOnly && !end.test(prefix)) {
    return prefix;
  }
  return `${prefix.replace(end, '')}${own.text}`;
}

/** Text on one line: each run of spaces and line breaks one space, and none at its ends. */
const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim();
