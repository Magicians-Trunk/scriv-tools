/** The settings that only Pandoc reads as it makes the final file, by what a project and its format set. */
import type { ProjectCompileSettings } from './compile-xml.ts';
import type { FileType } from './file-type.ts';
import type { Scrformat } from './scrformat.ts';
import type { Keeps } from '../xml/xml-kept.ts';

/** The cover of a project that names no image: the first image in the front matter. */
const FIRST_IMAGE = 'FrontMatter';

/** The values of a setting that is off. */
const OFF = new Set(['', 'No', '0']);

/** The text of a setting that a model keeps unread, or none where the file has no such element. */
function keptText(held: Keeps | undefined, name: string): string {
  const child = held?.kept?.children.find((each) => 'name' in each && each.name === name);
  return child !== undefined && 'content' in child && typeof child.content === 'string'
    ? child.content.trim()
    : '';
}

/** Whether a project has a value other than off for a setting of the General Options tab. */
const isOn = (settings: ProjectCompileSettings, name: string): boolean =>
  [settings, settings.options].some((held) => !OFF.has(keptText(held, name)));

/** Whether a project gives its ebook a property that the Markdown has no place for. */
const hasProperties = ({ metadata }: ProjectCompileSettings): boolean =>
  metadata?.kept?.children.some((child) => 'name' in child) === true;

/** Whether a project chooses the cover of its ebook. */
function hasCover({ options }: ProjectCompileSettings): boolean {
  const cover = options.ebook?.cover;
  return (
    cover !== undefined &&
    (![FIRST_IMAGE, ''].includes(cover.imageDocument.source) || cover.svg.content !== '')
  );
}

/**
 * The settings that a compile leaves to Pandoc, of those that the project or the format sets.
 *
 * @param type - The file type that the compile writes Markdown for.
 * @param format - The format, as its file reads.
 * @param settings - The compile settings of the project.
 * @returns The name of each setting, with its tab.
 */
export function settingsForPandoc(
  type: FileType,
  { ebook }: Scrformat,
  settings: ProjectCompileSettings,
): string[] {
  const isEbook = type === 'pandoc-epub';
  const hasContents = isEbook || type === 'pandoc-docx';
  const set: [string, boolean][] = [
    ['the cover (Cover tab)', isEbook && hasCover(settings)],
    [
      'the contents page (Table of Contents tab)',
      hasContents && settings.options.ebook?.toc.html.generate === true,
    ],
    ['the properties of the ebook (Metadata tab)', isEbook && hasProperties(settings)],
    [
      'Shift headings by (General Options tab)',
      isOn(settings, 'PandocShiftHeaderLevelsBy') || isOn(settings, 'PandocHeaderLevel'),
    ],
    [
      'Split chapters at level (General Options tab)',
      isEbook && isOn(settings, 'PandocEpubChapterLevel'),
    ],
    [
      'Save source files in a folder with exported file (General Options tab)',
      isOn(settings, 'SavePandocSourceFiles'),
    ],
    ['Custom CSS (Pandoc ePub Options)', isEbook && keptText(ebook?.pandocSettings, 'CSS') !== ''],
  ];
  return set.flatMap(([name, isSet]) => (isSet ? [name] : []));
}
