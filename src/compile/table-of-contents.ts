/**
 * The table of contents that `<$toc>` writes in its place: a list, one entry a line. The project's
 * Table of Contents settings say whether there is one, and how deep a list of headings goes.
 * Scrivener has no list of pages, so the choices of each compile say whether it lists headings or
 * pages. They also say how a list of pages nests, and whether each entry links. The project keeps
 * none of them.
 */
import { z } from 'zod';
import { ofKind } from '../rtf/bound-marks.ts';
import { linkEnd } from '../rtf/written-links.ts';
import type { LeadingLink } from '../rtf/written-links.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { markdownHeadings } from './heading-anchors.ts';
import type { MarkdownHeading } from './heading-anchors.ts';
import type { PlacedLabel } from './heading-labels.ts';
import type { ProjectEbookSettings } from './project-options.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { settingStop } from './register/setting-stop.ts';

/** What a table of contents can list, the default first. */
export const CONTENTS_LISTS = ['Headings', 'Pages'] as const;

/** What a table of contents lists. */
export type ContentsList = (typeof CONTENTS_LISTS)[number];

/** What a list of pages nests by, the default first: the binder's levels, or the pages' headings. */
export const PAGES_NESTINGS = ['Binder', 'Headings'] as const;

/**
 * The schema of how a list of pages nests. By the binder, a page nests as its first item does, as
 * an ebook's contents nest in Scrivener, and `depth` leaves out the pages more levels down than
 * it. By headings, a page nests by the level of its top heading, down to Contents Depth.
 */
export const pagesNestingSchema = z.union([
  z.object({
    /** A page nests by its depth in the binder. */
    by: z.literal('Binder'),
    /** The levels the list takes in, from its top. With none, it takes in every level. */
    depth: z.number().int().positive().optional(),
  }),
  z.object({
    /** A page nests by the level of its top heading. */
    by: z.literal('Headings'),
  }),
]);

/** How a list of pages nests. See `pagesNestingSchema`. */
export type PagesNesting = z.infer<typeof pagesNestingSchema>;

/** The schema of the choices of one compile for its table of contents. */
export const contentsChoicesSchema = z.object({
  /** What the list holds: the headings of the text, or the pages of a compile to many files. */
  list: z.literal(CONTENTS_LISTS),
  /** Whether each entry links to its heading or page. */
  links: z.boolean(),
  /** How a list of pages nests. */
  nesting: pagesNestingSchema,
});

/** The choices of one compile for its table of contents. See `contentsChoicesSchema`. */
export type ContentsChoices = z.infer<typeof contentsChoicesSchema>;

/** The choices of a compile that gives none. */
export const DEFAULT_CONTENTS_CHOICES: ContentsChoices = {
  list: 'Headings',
  links: true,
  nesting: { by: 'Binder' },
};

/** The schema of the project's Table of Contents settings. */
export const contentsSettingsSchema = z.object({
  /** Generate HTML table of contents: with it off, the compile writes nothing for `<$toc>`. */
  generate: z.boolean(),
  /** Contents Depth: the deepest heading level, in hashes, that a list of headings takes in. */
  depth: z.number().int(),
  /**
   * Table of contents title. The list has no title of its own, so the compile warns of a title that
   * no heading beside the list shows.
   */
  title: z.string(),
  /** Use flat table of contents: no entry nests. */
  flat: z.boolean(),
  /** Bold top-level items: the entries at the top of the list are bold. */
  boldTopLevel: z.boolean(),
});

/** The project's Table of Contents settings. See `contentsSettingsSchema`. */
export type ContentsSettings = z.infer<typeof contentsSettingsSchema>;

/** The project's Table of Contents settings, with the choices of the compile. */
export interface TableOfContents extends ContentsChoices, ContentsSettings {}

/** The title that Scrivener gives a table of contents, until a person changes it. */
export const CONTENTS_TITLE = 'Contents';

/** The settings of a project Scrivener 3.5.2 makes: a table of contents, three levels deep. */
export const NEW_PROJECT_CONTENTS: ContentsSettings = {
  generate: true,
  depth: 3,
  title: CONTENTS_TITLE,
  flat: false,
  boldTopLevel: false,
};

/** The project's Table of Contents settings, or a new project's when it has none. */
export function readContents(toc: ProjectEbookSettings['toc'] | undefined): ContentsSettings {
  return toc
    ? {
        generate: toc.html.generate,
        depth: toc.pandocDepth,
        title: toc.html.title,
        flat: toc.flat,
        boldTopLevel: toc.html.boldTopLevel,
      }
    : NEW_PROJECT_CONTENTS;
}

/** The project's settings with a compile's choices, each choice it does not give at its default. */
export const contentsOf = (
  settings: ContentsSettings,
  choices: Partial<ContentsChoices> = {},
): TableOfContents => ({ ...settings, ...DEFAULT_CONTENTS_CHOICES, ...choices });

/** The spaces each level of a list adds, as the compile writes nested lists. */
const LEVEL_INDENT = '    ';

/** What an entry of a list says, and where it links. */
export interface ContentsEntry {
  /** Its level, from 1 at the top. */
  level: number;
  /** Its text and its link. */
  written: LeadingLink;
}

/**
 * A list of entries, one to a line: a link, or its text alone with links off. Each entry nests by its
 * level, unless the list is flat. Bold top-level items sets the entries at its top in bold.
 */
export function contentsList(
  entries: readonly ContentsEntry[],
  { links, flat, boldTopLevel }: TableOfContents,
): string {
  const indents = nestedIndents(entries.map(({ level }) => level));
  return entries
    .map(({ written }, at) => {
      const indent = indents[at]!;
      const entry = links ? `[${written.text}${linkEnd(written)}` : written.text;
      const shown = boldTopLevel && indent === 0 ? `**${entry}**` : entry;
      return `${LEVEL_INDENT.repeat(flat ? 0 : indent)}* ${shown}`;
    })
    .join('\n');
}

/**
 * The indent of each entry of a list, from its level: an entry nests one level inside the nearest
 * entry before it of a higher level, so a level the list skips adds no indent.
 */
function nestedIndents(levels: readonly number[]): number[] {
  // The levels of the entries that hold the next one, outermost first.
  const open: number[] = [];
  return levels.map((level) => {
    while (open.length > 0 && open.at(-1)! >= level) {
      open.pop();
    }
    const indent = open.length;
    open.push(level);
    return indent;
  });
}

/**
 * The headings of `compiled` down to `depth`, as Markdown reads them, each a link to its heading:
 * those the layouts write and those typed in the text alike. Each entry nests one level inside the
 * nearest entry before it of a higher level, so a level the text skips adds no indent. With
 * Pandoc's syntax a link names GitHub's anchor for the heading. With MultiMarkdown's it names the
 * heading's text, or the reference label that `labels` places in the heading. The headings of the
 * `hidden` items are not in it, nor are those with no text, which an entry could not show.
 */
export function headingContents(
  compiled: BoundText,
  contents: TableOfContents,
  format: CompileFormat,
  labels: readonly PlacedLabel[] = [],
  hidden: ReadonlySet<string> = new Set(),
): string {
  const labelOf = ({ start, end }: MarkdownHeading) =>
    labels.find(({ at }) => start < at && at <= end)?.label;
  const left = compiled.marks.filter(ofKind('section')).filter(({ item }) => hidden.has(item));
  const entries = markdownHeadings(compiled.text, format.usePandocSyntax)
    .filter(({ depth, text }) => depth <= contents.depth && text !== '')
    .filter(
      (heading) => !left.some(({ start, end }) => start <= heading.start && heading.start < end),
    )
    .map((heading): ContentsEntry => {
      const { text, depth: level } = heading;
      const written: LeadingLink = format.usePandocSyntax
        ? { text, href: `#${heading.anchor}` }
        : { text, ref: labelOf(heading) ?? text };
      return { level, written };
    });
  return contentsList(entries, contents);
}

/** The lists a table of contents can hold, each made only when a `<$toc>` asks for it. */
export interface ContentsLists {
  /** The headings of the text. */
  headings: () => string;
  /** The pages of a compile to many files. A compile to one file has none. */
  pages?: (() => string) | undefined;
  /** The name of an item, as a stop names the item it is in. */
  nameOf?: ((item: string) => string) | undefined;
}

/** Where a `<$toc>` is, as a stop names it: in the item whose section holds it. Only a compile that names its items has sections. */
function placeOf(compiled: BoundText, at: number, nameOf: ContentsLists['nameOf']) {
  const held = compiled.marks
    .filter(ofKind('section'))
    .find(({ start, end }) => start <= at && at <= end);
  return held ? ` in "${nameOf!(held.item)}" (${held.item})` : '';
}

/**
 * The text with the list the settings choose in the place of each `<$toc>`. A list is a block of
 * Markdown, so `<$toc>` stands alone on its line.
 */
export function writeContents(
  compiled: BoundText,
  contents: TableOfContents,
  lists: ContentsLists,
): BoundText {
  const places = contentsPlaces(compiled, lists.nameOf);
  if (places.length === 0) {
    return compiled;
  }
  const make = contents.list === 'Pages' ? lists.pages : lists.headings;
  if (!make) {
    throw new UnsupportedError(
      'a table of contents that lists pages, in a compile to one file',
      'Compile to many files by a custom field, or have the table of contents list headings',
    );
  }
  const written = make();
  return compiled.edit(
    places.map(({ start, end }) => ({ start, end, text: written, inSection: true })),
  );
}

/**
 * Whether a text has a `<$toc>` that lists pages, which its writer then needs the list of.
 *
 * @param compiled - The text, with its marks.
 * @param contents - The choices for the table of contents.
 * @returns Whether it does.
 * @throws {@link UnsupportedError} Where the text has a `<$toc>` that the compile can't write.
 */
export const asksForPages = (compiled: BoundText, contents: TableOfContents): boolean =>
  contentsPlaces(compiled).length > 0 && contents.list === 'Pages';

/** The placeholder of the table of contents. */
export const CONTENTS_PLACEHOLDER = '<$toc>';

/** The text with each place of a table of contents as the placeholder that asks for it. */
export const withoutContents = (compiled: BoundText): BoundText =>
  compiled.edit(
    compiled.marks
      .filter(ofKind('contents'))
      .map(({ start, end }) => ({ start, end, text: CONTENTS_PLACEHOLDER })),
  );

/** Whether what is from `start` to `end` of a text has its line to itself. */
export const hasOwnLine = (text: string, start: number, end: number): boolean =>
  (text[start - 1] ?? '\n') === '\n' && (text[end] ?? '\n') === '\n';

/** The place of each `<$toc>` in a text, in order, once the checks find that each can be written. */
function contentsPlaces(compiled: BoundText, nameOf?: ContentsLists['nameOf']) {
  const places = compiled.marks.filter(ofKind('contents')).toSorted((a, b) => a.start - b.start);
  const shared = places.find(({ start, end }) => !hasOwnLine(compiled.text, start, end));
  if (shared) {
    throw settingStop(
      'table-of-contents/contents',
      `<$toc> beside other text on its line${placeOf(compiled, shared.start, nameOf)}`,
      'Put <$toc> on a line of its own',
    );
  }
  return places;
}
