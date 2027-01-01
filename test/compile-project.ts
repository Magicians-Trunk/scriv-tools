import type { ItemSpec } from './binder-items.ts';
import { fixtureProject, STYLES } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { compileModel } from '../src/compile/compile.ts';
import type { CompileOptions } from '../src/compile/compile.ts';
import type { CompileXml, ContentFilter } from '../src/compile/compile-xml.ts';
import { readModel } from '../src/project/model.ts';
import type { Project } from '../src/project/project.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { Scrivx } from '../src/project/scrivx.ts';
import { TARGET_FILE_FIELD } from '../src/compile/target-file.ts';

/** Opens and compiles in one go, with the format named, or the last one used. */
export const compileProject = async (
  project: Project,
  options: CompileOptions & { format?: string } = {},
) => await compileModel(await readModel(project, options.format), options);

/**
 * The fixture's binder: a folder holding a page with a target file, an untitled heading, and an
 * item left out.
 */
export const ITEMS: ItemSpec[] = [
  {
    id: 'PART',
    type: 'Folder',
    title: 'Part',
    children: [
      {
        id: 'INTRO',
        title: 'Intro',
        custom: { targetfile: 'intro.md' },
        text: "Hello \\'93world\\'94 \\emdash  fine\\'85 \\'96 it\\'92s",
      },
    ],
  },
  { id: 'UNTITLED', text: '<$Scr_Ps::0>First line\\\nmore', styles: [STYLES.heading] },
  { id: 'SKIPPED', title: 'Skipped', include: false },
];

/** Compiles a fixture of `ITEMS`, with these options, as this author. Gives the compiled text. */
export const compile = async (options: Partial<FixtureOptions> = {}, author = 'Ada') =>
  compileProject(await fixtureProject({ items: ITEMS, ...options }), { author });

/** The fixture format's two layouts: Heading, for folders, and Text Section. */
export function layouts(format: Scrformat) {
  const [heading, textSection] = format.sectionLayouts;
  return { heading: heading!, textSection: textSection! };
}

/** The fixture format's MultiMarkdown settings. */
export const mmd = (format: Scrformat) => format.mmd!;

/** The project's layout for each section type, for the fixture format. */
export const assigned = (settings: CompileXml) => settings.formats[0]!.sectionLayouts;

/** Headings with titles, with hashes that close them or not. */
export const titled = (closingHashes: boolean) => (format: Scrformat) => {
  const { heading, textSection } = layouts(format);
  heading.include = { titles: true };
  heading.titles = {};
  textSection.include = { titles: true, text: true };
  mmd(format).addClosingHashesToTitles = closingHashes;
};

/** An item titled with its ID, which holds `text`, its target file `value` if there is one. */
export const named = (id: string, value: string | undefined, text: string): ItemSpec => ({
  id,
  title: id,
  text,
  ...(value === undefined ? {} : { custom: { targetfile: value } }),
});

/**
 * Gives the fixture a TargetFile field, which names the files of its compile, though no item of
 * it names a file.
 */
export const withTargetFile = (scrivx: Scrivx) =>
  void scrivx.customFields.unshift({ id: TARGET_FILE_FIELD, type: 'Text', title: 'TargetFile' });

/** A document link whose whole text is `<$include>`. */
export const include = (id: string) =>
  `{\\field{\\*\\fldinst{HYPERLINK "scrivlnk://${id}"}}{\\fldrslt <$include>}}`;

/** A link to item `id` that reads `text`. */
export const linkTo = (id: string, text: string) =>
  `{\\field{\\*\\fldinst{HYPERLINK "scrivlnk://${id}"}}{\\fldrslt ${text}}}`;

/** Links converted to MultiMarkdown. */
export const LINKS = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertLinksToMmd = true);

/** A format changed by `change` that writes MultiMarkdown's syntax, not Pandoc's. */
export const multiMarkdown = (change: (format: Scrformat) => void) => (format: Scrformat) => {
  change(format);
  mmd(format).usePandocSyntax = false;
};

/** Title links updated with the title prefix and suffix. */
export const updated = (change: (format: Scrformat) => void) => (format: Scrformat) => {
  change(format);
  format.titleLinks = { updateLinksWithPrefixAndSuffix: { update: true } };
};

/** A compile contents filter. */
export const filtered = (filter: ContentFilter) => (settings: CompileXml) =>
  void (settings.projectSettings.content!.filter = filter);
