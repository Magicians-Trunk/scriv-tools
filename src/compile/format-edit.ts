/**
 * A change to a compile format's design. It touches only what a change names, so the rest of the
 * file stays as Scrivener wrote it. A format lives in its `.scrformat`, and `saveProject` writes
 * one given in `formats`.
 */
import { setFormattingOptions, setStatistics, setTitleLinks } from './format-edit-options.ts';
import type { FoundFormat } from './compile-format.ts';
import { compileFile, DEFAULT_CHOICES, readAssignment } from './compile-settings.ts';
import { ownDocument } from './format-edit-text.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { renameFormat } from './format-naming.ts';
import { layoutDesign, NORMAL_CASE, readFormatDesign } from './format-design.ts';
import type { FormatDesign, LayoutDesign, StyleDesign } from './format-design.ts';
import { setLayoutFormatting, setStyleSpacing, styleSpacingDesign } from './format-spacing.ts';
import { isOn, turnOff } from './format-stops.ts';
import type { SettingToTurnOff } from './format-stops.ts';
import { dropPartStyle, knownPartStyles, setPartStyles } from './layout-part-style.ts';
import { madeLayout } from './made-layout.ts';
import { commentsOf, setDesignOptions } from './design-options.ts';
import { setStyleLook, styleLookDesign } from './style-look.ts';
import type { Project } from '../project/project.ts';
import { same } from '../rtf/rich-text.ts';
import { refuseForbidden } from '../xml/xml-characters.ts';
import { keptOf } from '../xml/xml-kept.ts';
import { choicesFrom, setSeparators } from './format-edit-separators.ts';
import { replacementsFrom } from './replacements.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatMetadataValue } from './scrformat-parts.ts';
import type { FormatStyleModel, SectionLayoutModel, TitleAddition } from './scrformat-layouts.ts';

/** Sets an optional field only when it says something new, so the file stays as it was. */
function setWhenChanged<Held extends object, Key extends keyof Held>(
  held: Held,
  key: Key,
  value: Held[Key],
  empty: Held[Key],
) {
  if ((held[key] ?? empty) !== value) {
    held[key] = value;
  }
}

const TITLE_FIELDS: (keyof LayoutDesign)[] = [
  'titlePrefix',
  'titleSuffix',
  'prefixInsideHashes',
  'suffixInsideHashes',
  'titleCase',
  'prefixCase',
  'suffixCase',
  'runIn',
  'hashCount',
];

/** A title's prefix or suffix, with only the attributes that say something, as Scrivener leaves a
 * normal case and a place inside the hashes unsaid. */
const titleAddition = (
  text: string,
  letters: string,
  insideHashes: boolean,
  was: TitleAddition | undefined,
): TitleAddition => ({
  ...(letters === NORMAL_CASE ? {} : { case: letters }),
  ...(insideHashes ? {} : { hashesInside: true }),
  text,
  ...keptOf(was),
});

function setTitles(model: SectionLayoutModel, design: LayoutDesign, was: LayoutDesign) {
  if (TITLE_FIELDS.every((field) => design[field] === was[field])) {
    return;
  }
  const { titleCase: _was, ...held } = { ...model.titles };
  const titleCase = design.titleCase === NORMAL_CASE ? {} : { titleCase: design.titleCase };
  const titles: typeof held = { ...held, ...titleCase, runInHead: design.runIn };
  if (design.hashCount === undefined) {
    delete titles.mmdHashCount;
  } else {
    titles.mmdHashCount = design.hashCount;
  }
  titles.prefix = titleAddition(
    design.titlePrefix,
    design.prefixCase,
    design.prefixInsideHashes,
    titles.prefix,
  );
  titles.suffix = titleAddition(
    design.titleSuffix,
    design.suffixCase,
    design.suffixInsideHashes,
    titles.suffix,
  );
  model.titles = titles;
}

/** Puts a layout's design on its model, and touches only what differs. */
function setLayout(model: SectionLayoutModel, design: LayoutDesign) {
  const was = layoutDesign(model);
  model.name = design.name;
  const include = model.include ?? {};
  setWhenChanged(include, 'titles', design.titles, false);
  setWhenChanged(include, 'metadata', design.metadata, false);
  setWhenChanged(include, 'synopses', design.synopsis, false);
  setWhenChanged(include, 'text', design.text, false);
  setWhenChanged(include, 'notes', design.notes, false);
  if (model.include || Object.keys(include).length > 0) {
    model.include = include;
  }
  setTitles(model, design, was);
  if (design.prefix !== was.prefix || design.prefixAfterTitle !== was.prefixAfterTitle) {
    model.prefix = {
      afterTitle: design.prefixAfterTitle,
      document: ownDocument(model, 'prefix', design, was),
      ...keptOf(model.prefix),
    };
  }
  if (
    design.suffix !== was.suffix ||
    design.suffixAfterSubdocuments !== was.suffixAfterSubdocuments
  ) {
    model.suffix = {
      afterSubdocs: design.suffixAfterSubdocuments,
      document: ownDocument(model, 'suffix', design, was),
      ...keptOf(model.suffix),
    };
  }
  setWhenChanged(model, 'uppercasedFirstWords', design.uppercasedWords, 0);
  if (design.pagePadding === 0) {
    delete model.pagePadding;
  } else {
    model.pagePadding = design.pagePadding;
  }
  setBlankLineSeparator(model, design, was);
  setSeparators(model, design, was);
  setLayoutFormatting(model, design);
}

/**
 * The blank line separator's text and its Ignore blank lines using styles. A change to one keeps
 * the other as the format holds it.
 */
function setBlankLineSeparator(model: SectionLayoutModel, design: LayoutDesign, was: LayoutDesign) {
  if (design.hideInContents !== was.hideInContents) {
    model.hideInToc = design.hideInContents;
  }
  const ignoreChanged = design.ignoreStyledBlankLines !== was.ignoreStyledBlankLines;
  if (design.blankLine === was.blankLine && !ignoreChanged) {
    return;
  }
  model.blankLineSeparator = { ...model.blankLineSeparator, text: design.blankLine };
  if (ignoreChanged) {
    model.blankLineSeparator.skipStyles = design.ignoreStyledBlankLines;
  }
}

/**
 * A design for a style that becomes one of characters, without the paragraph spacing and the header
 * level that the style had. Its sample keeps both, so they are back with its type.
 */
function withoutParagraph(model: FormatStyleModel, design: StyleDesign): StyleDesign {
  const was: Partial<StyleDesign> = { ...styleSpacingDesign(model), ...styleLookDesign(model) };
  const taken = { ...design };
  for (const key of ['spaceBefore', 'spaceAfter', 'headerLevel'] as const) {
    if (design[key] === was[key]) {
      delete taken[key];
    }
  }
  return taken;
}

function setStyle(model: FormatStyleModel, design: StyleDesign) {
  model.name = design.name;
  const taken = design.type === 'Char' ? withoutParagraph(model, design) : design;
  model.type = design.type;
  setWhenChanged(model, 'prefix', design.prefix, '');
  setWhenChanged(model, 'suffix', design.suffix, '');
  setWhenChanged(model, 'paraPrefix', design.paraPrefix, '');
  setWhenChanged(model, 'paraSuffix', design.paraSuffix ?? '', '');
  setWhenChanged(model, 'deleteText', design.deleteText, false);
  setWhenChanged(model, 'rawMarkup', design.rawMarkup, false);
  setStyleSpacing(model, taken);
  setStyleLook(model, taken);
}

/** The layouts a project's choices for a format still use, its own or the default ones, by ID. */
function layoutsInUse(project: Project, format: FoundFormat) {
  if (!project.compileSettings) {
    return new Set<string>();
  }
  const shared = compileFile(project).formats.find(({ id }) => id === DEFAULT_CHOICES);
  return new Set([
    ...readAssignment(project, format).layouts.values(),
    ...(shared?.sectionLayouts ?? []).map(({ layoutId }) => layoutId),
  ]);
}

function setLayouts(project: Project, found: FoundFormat, layouts: LayoutDesign[]) {
  const { model } = found;
  const kept = new Set(layouts.map(({ id }) => id));
  const inUse = layoutsInUse(project, found);
  const gone = model.sectionLayouts.find(({ id }) => !kept.has(id) && inUse.has(id));
  if (gone) {
    throw new EditError(`The layout "${gone.name}" is still used: give its section types another.`);
  }
  const { styles = [] } = model;
  // A layout copies another as the format holds it, whatever this design changes there.
  const before = structuredClone(model.sectionLayouts);
  model.sectionLayouts = layouts.map((design) => {
    const held = model.sectionLayouts.find(({ id }) => id === design.id);
    const layout = held ?? madeLayout(before, layouts, design);
    setLayout(layout, design);
    // The compile writes a copy's part in a style that the format lacks as one in none.
    const partStyles = held ? design : knownPartStyles(styles, design);
    // A style carries the spacing of its text, so it goes on after the layout's own.
    setPartStyles(layout, partStyles, styles, project.files);
    return layout;
  });
}

/**
 * A format's new style. It copies the formatting of the project's style of its name, as a style
 * picked from the project's list in the format's Styles pane does.
 */
function newStyle(project: Project, design: StyleDesign): FormatStyleModel {
  const own = project.styles.find(({ name }) => name === design.name);
  return {
    name: design.name,
    id: design.id,
    type: design.type,
    ...(own ? { format: structuredClone(own.format) } : {}),
  };
}

function setStyles(project: Project, { model }: FoundFormat, styles: StyleDesign[]) {
  const held = model.styles ?? [];
  const kept = new Set(styles.map(({ id }) => id));
  for (const { id } of held.filter((style) => !kept.has(style.id))) {
    model.sectionLayouts.forEach((layout) => dropPartStyle(layout, id));
  }
  model.styles = styles.map((design) => {
    const style = held.find(({ id }) => id === design.id) ?? newStyle(project, design);
    setStyle(style, design);
    return style;
  });
}

/** The format's metadata: its own keys, with the project's at its place among them, if any. */
function setMetadata(model: Scrformat, { metadata, projectMetadataAt: at }: FormatDesign) {
  const mmd = (model.mmd ??= { metadata: [] });
  const marker = mmd.metadata.find((value) => value.isProjectMetadataPlaceholder);
  const keyed: FormatMetadataValue[] = metadata.map(({ key, value }) => ({
    key,
    value,
    ...keptOf(mmd.metadata.find((held) => held.key === key)),
  }));
  if (at !== undefined) {
    keyed.splice(at, 0, marker ?? { isProjectMetadataPlaceholder: true, value: '' });
  }
  mmd.metadata = keyed;
}

/** The style for a meaning, or none. */
function setMeaning(
  mmd: NonNullable<Scrformat['mmd']>,
  key: 'blockQuoteStyleId' | 'codeBlockStyleId' | 'codeSpanId' | 'captionStyleId',
  id: string | undefined,
) {
  if (id === undefined) {
    return;
  }
  if (id === '') {
    delete mmd[key];
  } else {
    mmd[key] = id;
  }
}

/** The MultiMarkdown settings a change names, which it makes when it first needs them. */
function setMmd(model: Scrformat, changed: Partial<FormatDesign>) {
  const named = [
    changed.usePandocSyntax,
    changed.addClosingHashes,
    changed.blockQuoteStyle,
    changed.codeBlockStyle,
    changed.codeSpanStyle,
    changed.captionStyle,
  ];
  if (named.every((value) => value === undefined)) {
    return;
  }
  const mmd = (model.mmd ??= { metadata: [] });
  if (changed.usePandocSyntax !== undefined) {
    mmd.usePandocSyntax = changed.usePandocSyntax;
  }
  if (changed.addClosingHashes !== undefined) {
    mmd.addClosingHashesToTitles = changed.addClosingHashes;
  }
  setMeaning(mmd, 'blockQuoteStyleId', changed.blockQuoteStyle);
  setMeaning(mmd, 'codeBlockStyleId', changed.codeBlockStyle);
  setMeaning(mmd, 'codeSpanId', changed.codeSpanStyle);
  setMeaning(mmd, 'captionStyleId', changed.captionStyle);
}

/** What of a design differs from the format as it stands: the rest stays exactly as it was. */
function differences(found: FoundFormat, given: Partial<FormatDesign>): Partial<FormatDesign> {
  const was = new Map(Object.entries(readFormatDesign(found)));
  return Object.fromEntries(
    Object.entries(given).filter(([key, value]) => !same(was.get(key), value)),
  );
}

/**
 * Turns off a setting of a format that the library does not do, and keeps its value: one that stops
 * the compile, or post-processing, which the compile skips. A clear of its box in Scrivener does
 * the same. A setting that is off already stays off.
 *
 * @param found - The format.
 * @param setting - The setting.
 */
export function turnOffSetting(found: FoundFormat, setting: SettingToTurnOff): void {
  if (isOn(found.model, setting)) {
    turnOff(found.model, setting);
  }
}

/**
 * Sets the Document prefix and suffix that a change gives, in the format's Text Layout settings. An
 * empty one goes from the file, and so do Text Layout settings that then hold nothing.
 */
function setTextLayout(model: Scrformat, changed: Partial<FormatDesign>) {
  for (const key of ['documentPrefix', 'documentSuffix'] as const) {
    const text = changed[key];
    if (text === undefined) {
      continue;
    }
    const layout = (model.pageLayout ??= {});
    if (text === '') {
      delete layout[key];
    } else {
      layout[key] = text;
    }
    if (Object.keys(layout).length === 0) {
      delete model.pageLayout;
    }
  }
}

/**
 * Changes a format's design. What the change does not give stays. A new name moves the format to
 * the file of that name, so the function reads the project's other formats first.
 */
export async function setFormatDesign(
  project: Project,
  found: FoundFormat,
  given: Partial<FormatDesign>,
): Promise<void> {
  refuseForbidden(given, 'format');
  const { name, ...design } = given;
  if (name !== undefined && name !== readFormatDesign(found).name) {
    await renameFormat(project, found, name);
  }
  setDesign(project, found, design);
}

/** Changes all of a format's design but its name, which takes no read of the project's files. */
export function setDesign(
  project: Project,
  found: FoundFormat,
  given: Omit<Partial<FormatDesign>, 'name'>,
): void {
  const { model } = found;
  const changed = differences(found, given);
  refuseForbidden(changed, 'format');
  if (changed.styles) {
    setStyles(project, found, changed.styles);
  }
  if (changed.layouts) {
    setLayouts(project, found, changed.layouts);
  }
  const { separatorSettings } = model;
  if (changed.folderSeparators) {
    separatorSettings.folderSeparators = choicesFrom(
      changed.folderSeparators,
      separatorSettings.folderSeparators,
    );
  }
  if (changed.textSeparators) {
    separatorSettings.textSeparators = choicesFrom(
      changed.textSeparators,
      separatorSettings.textSeparators,
    );
  }
  if (changed.removeSmartPunctuation !== undefined) {
    const transformations = (model.transformations ??= {});
    transformations.removeSmartPunctuation = changed.removeSmartPunctuation;
  }
  setMmd(model, changed);
  setFormattingOptions(model, changed);
  setTitleLinks(model, changed);
  if (changed.annotationPrefix !== undefined) {
    commentsOf(model).annotationPrefix = changed.annotationPrefix;
  }
  if (changed.annotationSuffix !== undefined) {
    commentsOf(model).annotationSuffix = changed.annotationSuffix;
  }
  setDesignOptions(model, changed);
  setTextLayout(model, changed);
  setStatistics(model, changed);
  if (changed.replacements) {
    model.replacements = replacementsFrom(changed.replacements, model.replacements);
  }
  if (changed.metadata || 'projectMetadataAt' in changed) {
    setMetadata(model, { ...readFormatDesign(found), ...changed });
  }
}
