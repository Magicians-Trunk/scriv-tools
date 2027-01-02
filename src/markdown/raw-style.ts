/**
 * The raw markup style that an ingest by the Source step's rules gives the compile format that it
 * goes by. It does so where the format has none and a file needs one. An import gives the project's
 * formats a style for a code language in the same way. The compile matches a project's style to the
 * format's by name alone.
 */
import * as path from 'pathe';
import { formatFiles, readFormatFile } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { readStyles } from '../compile/compiled-format.ts';
import { addProjectStyle } from '../compile/format-manage.ts';
import { SAMPLE_TEXT } from '../project/project-styles.ts';
import type { StyleType } from '../project/project-styles.ts';
import { plainDocument } from '../document/document.ts';
import { freeId } from '../project/project-ids.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { FileReads } from '../project/file-reads.ts';
import { isMdxFile, readMarkdown } from './markdown-files.ts';
import { isMdxCode } from './mdx-code.ts';
import { rawLinesIn } from './raw-lines.ts';
import { RAW_STYLE } from './raw-names.ts';
import type { ClassifiedFile, FolderClassification } from './classify-folder.ts';
import type { CompileWriting } from './compile-writing.ts';

/** A raw markup style that an ingest adds to a compile format. */
export interface AddedRawStyle {
  /** The style's name. */
  style: string;
  /** The compile format's name. */
  format: string;
}

/** What an ingest says of the raw markup style that it adds. */
export const rawStyleLine = ({ style, format }: AddedRawStyle) =>
  `The ingest adds the style "${style}" to the compile format "${format}", which writes its text as it stands.`;

/** Two lines side by side, as front matter has them. */
export const TWO_LINES = 'a\nb';

/**
 * Whether a file holds text that comes in only in a raw markup style, and that the format's own one
 * can't hold, if it has one: its front matter, or more.
 */
export const needsRawStyle = (
  { frontMatter, constructs, sections }: ClassifiedFile,
  rawStyle: string | undefined,
  writing: CompileWriting,
): boolean =>
  (frontMatter !== undefined &&
    (rawStyle === undefined || rawLinesIn(TWO_LINES, rawStyle, writing) === undefined)) ||
  constructs.some(
    ({ style, place, byLayout }) =>
      style.by === 'raw' &&
      style.style === undefined &&
      !byLayout &&
      sections.some(({ text }) => text && text.start <= place.start && place.start < text.end),
  );

/**
 * The raw markup style that the format of a model would get. Its name is one that neither the
 * format nor the project has, so that no text that the project holds compiles in another way.
 */
export const rawStyleFor = (model: ScrivenerModel): AddedRawStyle => ({
  style: freeStyleName(model, RAW_STYLE),
  format: model.format.name,
});

/** A name that no style of the format or the project has: this one, or this one and a number. */
export function freeStyleName({ project, format }: ScrivenerModel, wanted: string): string {
  const taken = (name: string) =>
    format.styles.has(name) || project.styles.some((style) => style.name === name);
  let style = wanted;
  for (let number = 2; taken(style); number += 1) {
    style = `${wanted} ${number}`;
  }
  return style;
}

/** A classification whose raw constructs with no style take one that the format did not have. */
export const withRawStyle = (
  classification: FolderClassification,
  style: string,
): FolderClassification => ({
  ...classification,
  rawStyle: style,
  files: classification.files.map((file) => ({
    ...file,
    constructs: file.constructs.map((construct) =>
      construct.style.by === 'raw' && construct.style.style === undefined
        ? { ...construct, style: { by: 'raw', style } }
        : construct,
    ),
  })),
});

/**
 * The format of a model, read from its file to take the style, or why it can't take one: it is not
 * the project's own.
 */
export async function formatForRawStyle(
  { project, format: { name, file } }: ScrivenerModel,
  rawStyle: string | undefined,
): Promise<FoundFormat | string> {
  if ((await formatFiles(project)).includes(file)) {
    return await readFormatFile(file, project.files.promises);
  }
  const lacks =
    rawStyle === undefined
      ? 'no raw markup style'
      : 'no raw markup style without space around its paragraphs';
  return `The compile format "${name}" has ${lacks}, which keeps text that has no place in a project as it stands. It is not one of the project's own formats, so no style can come into it. Import it into the project with \`scriv-tools format import\`, and give it a name that no other format has with \`--name\`. Where the project sets the layouts of its section types, set them for that name too, with \`scriv-tools format assign\`. Commit the project. Then run this command again, and give \`--format\` that name.`;
}

/**
 * The formats to save, with a raw markup style in the one that the ingest goes by: in the copy
 * that already holds the styles of the ingest's code languages, where there is one.
 */
export function formatsWith(
  formats: readonly FoundFormat[],
  found: FoundFormat,
  style: string,
  type?: StyleType,
): FoundFormat[] {
  const changed = formats.find(({ file }) => file === found.file);
  addRawStyle(changed ?? found, style, type);
  return changed ? [...formats] : [...formats, found];
}

/** The model with the raw markup style in its project and its format, as a compile after the ingest reads it. */
export function withStyleIn(
  model: ScrivenerModel,
  found: FoundFormat,
  style: string,
  type: StyleType = 'Para',
): ScrivenerModel {
  const copy = { ...found, model: structuredClone(found.model) };
  addRawStyle(copy, style, type);
  const project = { ...model.project, styles: [...model.project.styles] };
  addProjectStyle(project, style, type);
  // The model can hold a style already that the format's file gets with the ingest.
  const styles = new Map([...readStyles(copy.model), ...model.format.styles]);
  return { ...model, project, format: { ...model.format, styles } };
}

/** Whether an MDX file holds code that no style takes yet, as it stands on the disk. */
export async function holdsNewCode(
  reads: FileReads,
  root: string,
  { file, constructs }: ClassifiedFile,
): Promise<boolean> {
  if (!isMdxFile(file)) {
    return false;
  }
  const text = await readMarkdown(reads, path.join(root, file));
  return constructs.some(
    ({ kind, place, style }) =>
      kind === 'html' &&
      style.by === 'raw' &&
      style.style === undefined &&
      isMdxCode(text.slice(place.start, place.end)),
  );
}

/** Adds the style to a format: it writes its text as it stands, with no space around a paragraph. */
export function addRawStyle({ model }: FoundFormat, style: string, type: StyleType = 'Para'): void {
  const styles = (model.styles ??= []);
  styles.push({
    name: style,
    id: freeId(style, new Set(styles.map(({ id }) => id))),
    type,
    format: plainDocument(SAMPLE_TEXT),
    rawMarkup: true,
  });
}
