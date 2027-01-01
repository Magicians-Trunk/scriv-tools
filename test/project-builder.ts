/**
 * Builds Scrivener 3 fixture projects from the fixtures' blank project, in memory. A project has the
 * same bytes each time that it is built. Scrivener opens it, and its compile stands beside it.
 */
import * as path from 'node:path';
import { compileXml, writeCompileXml } from '../src/compile/compile-xml.ts';
import type { CompileXml, FormatChoices } from '../src/compile/compile-xml.ts';
import type { ProjectOptions } from '../src/compile/project-options.ts';
import { stylesFile, writeStyles } from '../src/project/project-styles.ts';
import { newFormatModel } from '../src/compile/new-format-model.ts';
import { scrformat, writeScrformat } from '../src/compile/scrformat.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { documentChecksums } from '../src/project/document-checksums.ts';
import { textBytes, utf8Text } from '../src/project/files.ts';
import type { IdSource } from '../src/project/project-ids.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import { openInMemory } from '../src/project/project.ts';
import { CHECKSUMS, layChecksums } from '../src/project/search-index.ts';
import { scrivxFile, writeScrivx } from '../src/project/scrivx.ts';
import type { Keyword } from '../src/project/scrivx.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { parseXml } from '../src/xml/xml.ts';
import { binderItem } from './binder-items.ts';
import type { ItemSpec } from './binder-items.ts';
import { countedIds } from './counted-ids.ts';
import { baseFormat, blankFiles, BLANK_NAME } from './fixture-blank.ts';
import { MEMORY_FOLDER } from './fixture-folder.ts';
import { putSearchIndex } from './fixture-index.ts';

export interface LayoutSpec {
  name: string;
  /** The `<Include>` attributes, such as `Titles="Yes" Text="Yes"`. */
  include: string;
  /** More settings, after `<Include>`: `<Titles>`, `<Prefix>`, `<Suffix>` and the like. */
  settings?: string;
  /** The layout's own `<Separators>`. By default it uses the format's. */
  separators?: string;
}

export interface FormatSpec {
  name: string;
  id: string;
  /** Layouts in place of the base format's Heading, Text Section with Heading and Text Section. */
  layouts?: LayoutSpec[];
  /** More settings for the base format's layouts, by layout name. */
  layoutSettings?: Record<string, string>;
  /** The layout for each section type, by name. By default the base format's assignments. */
  assign?: Record<string, string>;
  /** More `<Style>` elements. */
  styles?: string;
  formattingOptions?: string;
  /** The format's `<SeparatorSettings>`, in place of the base format's. */
  separatorSettings?: string;
  /** The `<TitleLinks>` settings, after the styles. */
  titleLinks?: string;
  replacements?: string;
}

export interface ProjectSpec {
  title: string;
  abbreviatedTitle?: string;
  authors?: string[];
  forename?: string;
  surname?: string;
  items: ItemSpec[];
  /** The binder IDs that tests name, each by its item's title. The others come from the name. */
  itemIds?: Record<string, string>;
  /** The items in the Research folder. */
  research?: ItemSpec[];
  /** The keywords, each with those filed under it. */
  keywords?: Keyword[];
  /** A folder beside the Draft folder, added to the first format as front matter. */
  frontMatter?: ItemSpec & { id: string };
  /** Section types beyond Heading, Sub-Heading and Section. */
  sectionTypes?: string[];
  /** The IDs that tests name of those section types, by name. */
  typeIds?: Record<string, string>;
  /** Collections of items that a person put together, each with its items' binder IDs. */
  collections?: { id: string; title: string; items: string[] }[];
  /** What the compile takes, beyond the whole Draft folder. */
  content?: Partial<NonNullable<CompileXml['projectSettings']['content']>>;
  /** Project paragraph styles copied from Block Quote under new names. */
  projectStyles?: string[];
  /** Project character styles copied from Code Span under new names. */
  characterStyles?: string[];
  /** Custom metadata text fields. */
  customFields?: { id: string; title: string }[];
  /** Compile options to set, or to drop with `undefined`. */
  options?: Partial<ProjectOptions>;
  /** A compile filter that leaves out items with this label. */
  excludeLabel?: string;
  replacements?: string;
  /** More MultiMarkdown metadata keys. */
  metadata?: Record<string, string>;
  /** The compile formats. The first is the one last used. */
  formats: FormatSpec[];
  /** New formats beside those, by name, each as `format new` makes one. */
  newFormats?: string[];
  /** Whether the project holds the index that Scrivener searches it by. */
  searchIndex?: boolean;
}

const BASE_ASSIGN = { Heading: 'Heading', Section: 'Text Section with Heading' };

const DEFAULT_SEPARATORS =
  '<Separators UseDefault="Yes"><Before Type="Single"/><Between Type="Single"/><AfterOverride Use="No" Type="Single"/></Separators>';

/** The tab color of a collection. */
const COLLECTION_COLOR = [0.995288, 0.788485, 0.732724];

/** A project as it is built: its files by their paths inside it, and where its IDs come from. */
interface Built {
  files: Map<string, Uint8Array>;
  ids: IdSource;
}

/** The text of a file of the project. */
const textIn = ({ files }: Built, file: string) => utf8Text(files.get(file)!).text;

/**
 * Builds a project from `spec`.
 *
 * @param name - The project's name, which its project file takes and its IDs come from.
 * @param spec - What it holds.
 * @returns Its files, by their paths inside it.
 */
export async function buildProject(
  name: string,
  spec: ProjectSpec,
): Promise<Map<string, Uint8Array>> {
  const built: Built = { files: blankFiles(), ids: countedIds(`fixture ${name}`) };
  const { files, ids: newId } = built;
  const styleIds = addProjectStyles(built, spec.projectStyles ?? [], spec.characterStyles ?? []);

  const blankScrivx = `${BLANK_NAME}.scrivx`;
  const scrivx = scrivxFile.read(
    parseXml(textIn(built, blankScrivx), scrivxFile.name)!,
    newUnread(),
  );
  files.delete(blankScrivx);
  // The window's state comes with the person who opens the project.
  files.delete('Settings/ui-common.xml');
  files.delete('Settings/ui.plist');
  const { definitions } = scrivx.sectionTypes;
  definitions.push(
    ...(spec.sectionTypes ?? []).map((type) => ({
      id: spec.typeIds?.[type] ?? newId(`section type ${type}`),
      name: type,
    })),
  );
  const typeIds = Object.fromEntries(definitions.map((type) => [type.name, type.id]));
  const ids = {
    section: (type: string) => typeIds[type]!,
    style: (style: string) => styleIds[style]!,
    item: (title: string) => spec.itemIds?.[title] ?? newId(`item ${title}`),
  };
  const item = (described: ItemSpec) =>
    binderItem('', described, ids, (file, bytes) => files.set(file, bytes));

  scrivx.identifier = newId('identifier');
  const draft = scrivx.binder.find((top) => top.type === 'DraftFolder')!;
  draft.children = spec.items.map(item);
  scrivx.binder.find((top) => top.type === 'ResearchFolder')!.children = (spec.research ?? []).map(
    item,
  );
  if (spec.keywords) {
    scrivx.keywords = spec.keywords;
  }
  scrivx.collections.push(
    ...(spec.collections ?? []).map(({ id, title, items }) => ({
      type: 'Arbitrary' as const,
      id,
      color: COLLECTION_COLOR,
      title,
      binderIds: items,
    })),
  );
  if (spec.frontMatter) {
    const research = scrivx.binder.findIndex((top) => top.type === 'ResearchFolder');
    scrivx.binder.splice(research, 0, item(spec.frontMatter));
  }
  scrivx.customFields = (spec.customFields ?? []).map(({ id, title }) => ({
    id,
    type: 'Text',
    wraps: false,
    align: 'Left',
    title,
  }));
  files.set(`${name}.scrivx`, textBytes(writeScrivx(scrivx)));

  const layoutIds = spec.formats.map((format) => writeFormat(built, format));
  for (const format of spec.newFormats ?? []) {
    files.set(
      `Settings/Compile Formats/${format}.scrformat`,
      textBytes(writeScrformat(newFormatModel(format, newId(`format ${format}`)))),
    );
  }
  writeCompileSettings(built, spec, typeIds, layoutIds);
  return await withRecords(name, built, spec);
}

/** The project's files with its records of each document: the checksums, and the search index. */
async function withRecords(
  name: string,
  { files }: Built,
  { searchIndex }: ProjectSpec,
): Promise<Map<string, Uint8Array>> {
  const dir = path.join(MEMORY_FOLDER, `${name}.scriv`);
  const held = memoryFiles([...files].map(([file, bytes]) => [path.join(dir, file), bytes]));
  const project = await openInMemory(dir, held);
  files.set(CHECKSUMS, textBytes(layChecksums('', await documentChecksums(project))));
  if (searchIndex) {
    await putSearchIndex(project, files);
  }
  return files;
}

/** Copies Block Quote under each new name, and returns every style's ID by name. */
function addProjectStyles(
  built: Built,
  paragraphs: string[],
  characters: string[],
): Record<string, string> {
  const file = 'Files/styles.xml';
  const unsupported = { scrivx: newUnread(), styles: newUnread(), compileSettings: newUnread() };
  const { styles } = stylesFile.read(
    parseXml(textIn(built, file), stylesFile.name)!,
    unsupported.styles,
  );
  const copies = (template: string, names: string[]) => {
    const original = styles.find((style) => style.name === template)!;
    return names.map((name) => ({ ...original, name, id: built.ids(`style ${name}`) }));
  };
  styles.push(...copies('Block Quote', paragraphs), ...copies('Code Span', characters));
  built.files.set(file, textBytes(writeStyles({ styles, unsupported })));
  return Object.fromEntries(styles.map((style) => [style.name, style.id]));
}

/**
 * The parts of a compile format the XML fragments set, read as the library reads a format file.
 * Fixture specs give format settings in Scrivener's own terms, as written in its files.
 */
function formatParts(fragments: string): Scrformat {
  const xml = `<CompileFormat Name="" ID="">${fragments}</CompileFormat>`;
  return scrformat.read(parseXml(xml, 'CompileFormat')!, newUnread());
}

/** Writes a format from the base format, and returns its layouts' IDs by name. */
function writeFormat({ files, ids }: Built, spec: FormatSpec): Record<string, string> {
  const format = baseFormat(spec.name, spec.id, ids(`format ${spec.name}`));
  if (spec.layouts) {
    const layouts = spec.layouts.map(
      (layout) =>
        `<Layout Name="${layout.name}" ID="${ids(`layout ${layout.name}`)}"><Include ${layout.include}/>${layout.settings ?? ''}${layout.separators ?? DEFAULT_SEPARATORS}</Layout>`,
    );
    format.sectionLayouts = formatParts(
      `<SectionLayouts>${layouts.join('')}</SectionLayouts>`,
    ).sectionLayouts;
  }
  for (const [name, settings] of Object.entries(spec.layoutSettings ?? {})) {
    const layout = format.sectionLayouts.find((each) => each.name === name)!;
    const changes = `<SectionLayouts><Layout Name="" ID=""><Include/>${settings}</Layout></SectionLayouts>`;
    const { name: _, id: __, include: ___, ...set } = formatParts(changes).sectionLayouts[0]!;
    Object.assign(layout, set);
  }
  const parts = formatParts(
    [
      spec.formattingOptions,
      spec.separatorSettings,
      spec.styles && `<Styles>${spec.styles}</Styles>`,
      spec.titleLinks,
      spec.replacements,
    ]
      .filter(Boolean)
      .join(''),
  );
  if (parts.formattingOptions) {
    format.formattingOptions = parts.formattingOptions;
  }
  if (spec.separatorSettings) {
    format.separatorSettings = parts.separatorSettings;
  }
  if (parts.styles) {
    format.styles = [...(format.styles ?? []), ...parts.styles];
  }
  if (parts.titleLinks) {
    format.titleLinks = parts.titleLinks;
  }
  if (spec.replacements) {
    format.replacements = parts.replacements;
  }
  const file = `${spec.name.replaceAll(' ', '-')}.scrformat`;
  files.set(`Settings/Compile Formats/${file}`, textBytes(writeScrformat(format)));
  return Object.fromEntries(format.sectionLayouts.map((layout) => [layout.name, layout.id]));
}

/** Sets the project's compile settings: metadata, options, filter, and each format's layouts. */
function writeCompileSettings(
  built: Built,
  spec: ProjectSpec,
  typeIds: Record<string, string>,
  layoutIds: Record<string, string>[],
): void {
  const file = 'Settings/compile.xml';
  const unsupported = { compileSettings: newUnread() };
  const settings = compileXml.read(
    parseXml(textIn(built, file), compileXml.name)!,
    unsupported.compileSettings,
  );
  const { options } = settings.projectSettings;
  const content = settings.projectSettings.content!;
  const metadata = settings.projectSettings.metadata!;
  metadata.projectTitle = spec.title;
  metadata.abbreviatedTitle = spec.abbreviatedTitle ?? spec.title;
  metadata.authors = (spec.authors ?? ['']).map((name) => ({ role: 'aut', name }));
  if (spec.surname !== undefined) {
    metadata.surname = spec.surname;
  }
  if (spec.forename !== undefined) {
    metadata.forename = spec.forename;
  }
  for (const [key, value] of Object.entries(spec.metadata ?? {})) {
    metadata.mmd.push({ key, value });
  }
  // The builder leaves an option set to `undefined` out of the file.
  Object.assign(options, spec.options);
  Object.assign(content, spec.content);
  if (spec.excludeLabel !== undefined) {
    Object.assign(content.filter, { state: 'On', exclude: true, label: spec.excludeLabel });
  }
  if (spec.replacements) {
    settings.projectSettings.replacements = formatParts(spec.replacements).replacements;
  }
  settings.currentFileType = 'mmd';
  settings.formats.push(
    ...spec.formats.map((format, index): FormatChoices => {
      const ids = layoutIds[index]!;
      const choices: FormatChoices = {
        id: format.id,
        sectionLayouts: Object.entries(format.assign ?? BASE_ASSIGN).map(([type, layout]) => ({
          typeId: typeIds[type]!,
          layoutId: ids[layout]!,
        })),
      };
      if (index === 0 && spec.frontMatter) {
        choices.frontAndBackMatter = { defaultFront: { add: true, folderId: spec.frontMatter.id } };
      }
      return choices;
    }),
  );
  settings.lastUsedFormats = { mmd: spec.formats[0]!.id };
  built.files.set(file, textBytes(writeCompileXml(settings, unsupported)));
}
