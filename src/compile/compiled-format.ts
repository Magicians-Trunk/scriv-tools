/** A compile format as the compile reads it, made from the model of its file. */
import type { Project } from '../project/project.ts';
import { readMetadataEntry } from '../project/metadata.ts';
import { stopOnUnknown, UnsupportedError } from '../project/unsupported.ts';
import { shapeOf } from '../xml/xml-shape.ts';
import { CHARACTER, findFormatFile, PARAGRAPH } from './compile-format.ts';
import type { CompileFormat, FormatStyle, FoundFormat } from './compile-format.ts';
import {
  chosenFileType,
  fileTypesOf,
  isForPandoc,
  MULTIMARKDOWN,
  takesHtmlAnnotations,
} from './file-type.ts';
import type { FileType } from './file-type.ts';
import { compileStopCorrection, compileStopFeature, compileStops } from './format-stops.ts';
import { ALERT_LINE } from '../markdown/alert-line.ts';
import { countSettings } from './counts.ts';
import { givenLook, headerLevel, layoutLeftOut, styleLeftOut } from './format-left-out.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import type { PlaceholderPart } from './placeholder-syntax.ts';
import { stopOnUnreadSettings } from './register/unread-settings.ts';
import { settingStop } from './register/setting-stop.ts';
import { scrformat } from './scrformat.ts';
import type { FormatStyleModel } from './scrformat-layouts.ts';
import type { CommentSettings } from './scrformat-parts.ts';
import { readLayout, readSeparators } from './section-layout.ts';
import { sampleSpacing } from './sample-spacing.ts';

/**
 * How a kept comment compiles with no comment format: after the text of its link, between the
 * markers of annotations.
 */
const markedComment = (comments: CommentSettings | undefined): PlaceholderPart[] => [
  ...readPlaceholders('<$lnk>'),
  { kind: 'text', text: ` ${comments?.annotationPrefix ?? ''}` },
  ...readPlaceholders('<$cmt>'),
  ...(comments?.annotationSuffix
    ? [{ kind: 'text' as const, text: comments.annotationSuffix }]
    : []),
];

/** A compile format as the compile reads it, found as `findFormatFile` finds its file. */
export async function findFormat(project: Project, request?: string): Promise<CompileFormat> {
  const found = await findFormatFile(project, request);
  return compileFormat(found, fileTypeFor(project, found));
}

/** A format style as the compile reads it. */
function readStyle(style: FormatStyleModel): FormatStyle {
  const read: FormatStyle = {
    prefix: style.prefix ?? '',
    suffix: style.suffix ?? '',
    paraPrefix: style.paraPrefix ?? '',
    ...(style.paraSuffix ? { paraSuffix: style.paraSuffix } : {}),
    deleteText: style.deleteText === true,
    paragraphOnly: style.type === PARAGRAPH,
    rawMarkup: style.rawMarkup === true,
  };
  if (style.type === CHARACTER) {
    read.characterOnly = true;
  }
  // A character style has no paragraph formatting: Scrivener's designer leaves it out.
  const spacing = style.type !== 'Char' && style.format && sampleSpacing(style.format);
  if (spacing) {
    read.spacing = spacing;
  }
  const level = style.format && headerLevel(style.format);
  if (level !== undefined) {
    read.headerLevel = level;
  }
  const look = givenLook(style);
  if (look) {
    read.look = look;
  }
  return read;
}

/**
 * The styles of a format by name. A paragraph style and a character style can have one name. Of two
 * styles of one kind, the last counts.
 */
export function readStyles(model: FoundFormat['model']): CompileFormat['styles'] {
  const read = new Map<string, FormatStyle>();
  for (const [name, named] of Map.groupBy(model.styles ?? [], (style) => style.name)) {
    const [character, paragraph] = [true, false].map((isCharacter) => {
      const style = named.findLast(({ type }) => (type === CHARACTER) === isCharacter);
      return style && { ...readStyle(style), leftOut: styleLeftOut(style, model) };
    });
    read.set(
      name,
      paragraph && character
        ? { ...paragraph, characterTwin: character }
        : (paragraph ?? character)!,
    );
  }
  return read;
}

/** Whether a format writes GitHub's Markdown: Pandoc's syntax, with a style that writes an alert. */
const isForGitHub = (type: FileType, { mmd, styles = [] }: FoundFormat['model']): boolean =>
  writesPandocSyntax(type, mmd?.usePandocSyntax) &&
  styles.some(({ prefix }) => ALERT_LINE.test(prefix ?? ''));

/** The stop on a format with no file type of Markdown. It names the entry of plain text, if it has that. */
function notMarkdown({ name, model }: FoundFormat, command: string): UnsupportedError {
  const feature = `format "${name}" compiles to no Markdown file type`;
  const correction = `Give \`scriv-tools ${command}\` a format that compiles to MultiMarkdown or Pandoc, with \`--format\``;
  return model.supportedTypes.includes('txt')
    ? settingStop('file-types/plain-text', feature, correction)
    : new UnsupportedError(feature, correction);
}

/**
 * The file type that a project compiles a format to.
 *
 * @param project - The project, with its current file type.
 * @param found - The format.
 * @param asked - The type that the caller asks for, if any.
 * @param command - The command that a stop says to give another format.
 * @returns The type.
 * @throws {@link UnsupportedError} When the format compiles to no type of Markdown.
 * @throws FileTypeError As `chosenFileType` throws it.
 */
export function fileTypeFor(
  project: Project,
  found: FoundFormat,
  asked?: FileType,
  command = 'project compile',
): FileType {
  if (fileTypesOf(found.model).length === 0) {
    throw notMarkdown(found, command);
  }
  return chosenFileType(found, project.compileSettings?.currentFileType, asked);
}

/** The text that updated links put after a title's prefix, with Override title prefix separator on. */
function linkSeparator(
  links: FoundFormat['model']['titleLinks'],
): Pick<CompileFormat, 'titleLinksSeparator'> {
  const separator = links?.prefixSeparator;
  return separator?.override
    ? {
        titleLinksSeparator: {
          text: separator.text,
          newlinesOnly: separator.newlinesOnly === true,
        },
      }
    : {};
}

/** The options of the gear button of the Section Layouts pane. */
const layoutOptions = ({ formattingOptions }: FoundFormat['model']) => ({
  notesBeforeText: formattingOptions?.notesBeforeText !== false,
  includeSubtitles: formattingOptions?.includeSubtitles === true,
  placeholderTitles: formattingOptions?.placeholderTitles === true,
  plainPlaceholderTitles: formattingOptions?.plainPlaceholderTitles === true,
});

/** The choices of the Document Title Links pane. */
const titleLinkOptions = (links: FoundFormat['model']['titleLinks']) => ({
  updateTitleLinks: links?.updateLinksWithPrefixAndSuffix?.update === true,
  titleLinksPrefixOnly: links?.updateLinksWithPrefixAndSuffix?.prefixOnly === true,
  titleLinksExcludeSuffix: links?.updateLinksWithPrefixAndSuffix?.excludeSuffix === true,
  titleLinksSuffixMarkers: {
    open: links?.suffixMarkers?.open ?? '',
    close: links?.suffixMarkers?.close ?? '',
  },
  ...linkSeparator(links),
});

/**
 * Whether the Markdown of a file type is in Pandoc's syntax. Each type that Pandoc makes always is,
 * and plain MultiMarkdown is by the format's setting.
 */
const writesPandocSyntax = (type: FileType, setting: boolean | undefined): boolean =>
  isForPandoc(type) || (type === MULTIMARKDOWN && setting === true);

/** Stops on what the file of a format holds that the library does not read. */
function stopOnUnreadParts({ model, name, unsupported }: FoundFormat) {
  const file = `compile format "${name}"`;
  stopOnUnknown(file, unsupported);
  stopOnUnreadSettings(file, scrformat.write(model), shapeOf(scrformat));
}

/** Stops on a setting that is on, and that the compile does not do. */
function stopOnSettings(model: FoundFormat['model']) {
  const [stop] = compileStops(model);
  if (stop) {
    throw new UnsupportedError(compileStopFeature(model, stop), compileStopCorrection(stop));
  }
}

/**
 * A format as the compile reads it. It stops on any setting the library does not implement.
 *
 * @param found - The format.
 * @param type - The file type to compile for, which the format has.
 * @param isStopRead - Whether to read on past a setting that stops the compile.
 */
export function compileFormat(
  found: FoundFormat,
  type: FileType,
  isStopRead = false,
): CompileFormat {
  const { model, name } = found;
  stopOnUnreadParts(found);
  if (!isStopRead) {
    stopOnSettings(model);
  }
  const { transformations, mmd } = model;
  const converting = transformations?.plainTextConversion?.state === 'On';
  const styles = model.styles ?? [];
  const styleName = (id: string | undefined) => styles.find((style) => style.id === id)?.name ?? '';
  const comments = model.footnotesAndComments?.comments;
  const commentFormat = comments?.commentFormat;
  const format: CompileFormat = {
    name,
    fileType: type,
    id: found.id,
    file: found.file,
    layouts: new Map(
      model.sectionLayouts.map((layout) => [
        layout.id,
        { ...readLayout(layout, styleName, type), leftOut: layoutLeftOut(layout, model) },
      ]),
    ),
    folderSeparators: readSeparators(model.separatorSettings.folderSeparators, type),
    textSeparators: readSeparators(model.separatorSettings.textSeparators, type),
    styles: readStyles(model),
    removeSmartPunctuation: transformations?.removeSmartPunctuation === true,
    paragraphSpacing: converting,
    usePandocSyntax: writesPandocSyntax(type, mmd?.usePandocSyntax),
    ...(isForGitHub(type, model) ? { writesStruck: true } : {}),
    replacements: model.replacements,
    addClosingHashes: mmd?.addClosingHashesToTitles === true,
    annotationPrefix: comments?.annotationPrefix ?? '',
    annotationSuffix: comments?.annotationSuffix ?? '',
    // The format holds it as text, which the compile reads once into parts.
    commentFormat: commentFormat?.use
      ? readPlaceholders(commentFormat.template)
      : markedComment(comments),
    ...layoutOptions(model),
    ...titleLinkOptions(model.titleLinks),
    documentSuffix: model.pageLayout?.documentSuffix ?? '',
    metadata: (mmd?.metadata ?? []).map((entry) =>
      entry.isProjectMetadataPlaceholder ? undefined : readMetadataEntry(entry),
    ),
  };
  if (mmd?.commandLineCustom?.postProcess) {
    format.runsOldCommand = true;
  }
  if (!commentFormat?.use) {
    format.commentsAsAnnotations = true;
  }
  if (comments?.convertToHtml && takesHtmlAnnotations(type)) {
    format.htmlAnnotations = true;
  }
  if (model.statistics) {
    format.statistics = countSettings(model.statistics);
  }
  // The styles given MultiMarkdown meanings, where the format names one it has.
  const blockQuoteStyle = styleName(mmd?.blockQuoteStyleId);
  if (blockQuoteStyle) {
    format.blockQuoteStyle = blockQuoteStyle;
  }
  const codeBlockStyle = styleName(mmd?.codeBlockStyleId);
  if (codeBlockStyle) {
    format.codeBlockStyle = codeBlockStyle;
  }
  const codeSpanStyle = styleName(mmd?.codeSpanId);
  if (codeSpanStyle) {
    format.codeSpanStyle = codeSpanStyle;
  }
  const captionStyle = styleName(mmd?.captionStyleId);
  if (captionStyle) {
    format.captionStyle = captionStyle;
  }
  return format;
}
