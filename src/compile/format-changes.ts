/**
 * What Scrivener's format sidebar, format designer and layout assignment do, one function to each:
 * a format found by name in a project, changed as asked, with what remains to save.
 */
import { z } from 'zod';
import { metadataWithKey, readCompileChoices, setCompileChoices } from './compile-choices.ts';
import { setFormatChoices } from './format-choices.ts';
import { compilesToMultiMarkdown, findFormatFile } from './compile-format.ts';
import { fileTypeFor } from './compiled-format.ts';
import { bothNames, fileTypeName, MULTIMARKDOWN, usualFileType } from './file-type.ts';
import type { FileType } from './file-type.ts';
import type { FoundFormat } from './compile-format.ts';
import { conversionFor } from './design-options.ts';
import { changedBy } from '../edit/changed-by.ts';
import { formatDesignSchema, readFormatDesign, styleDesignSchema } from './format-design.ts';
import type { FormatDesign, StyleDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { styleClashes } from './style-clashes.ts';
import { deleteFormat, duplicateFormat } from './format-manage.ts';
import {
  addNamedStyle,
  assignLayout,
  sectionTypeLayouts,
  styleNamed,
  withMetadataKey,
  withoutStyle,
  withProjectMetadata,
  withStyle,
} from './format-names.ts';
import type { Project } from '../project/project.ts';
import type { ProjectChanges } from '../project/save-types.ts';
import { unfenceCodeBlocks } from './code-blocks-setting.ts';
import { giveLanguageStyles } from '../markdown/fence-languages.ts';
import {
  DifferentFencesError,
  differentFences,
  refenceLanguageStyles,
} from '../markdown/language-fences.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';

/**
 * A format's design, with the place that holds it, the layout the project gives each section type,
 * and the styles that clash in its output.
 */
export async function showFormat(project: Project, format?: string) {
  const found = await findFormatFile(project, format);
  const design = readFormatDesign(found);
  return {
    /** The path of its `.scrformat` file. */
    file: found.file,
    /** The layout the project gives each section type. */
    sectionTypes: sectionTypeLayouts(project, found),
    /** The format's design, as the format designer shows it. */
    design,
    /** The styles whose output starts with the same text, which a reader can't tell apart. */
    clashes: styleClashes(design),
  };
}

/** What a change to the project's formats saves, and what to tell the person of it. */
export interface FormatChanges extends ProjectChanges {
  /** What the person should know of the change. */
  warnings?: string[];
}

/**
 * Makes a format the one that the project compiles with, for the file type that it compiles to. A
 * type other than plain MultiMarkdown becomes the current one of the project. A compile that asks for nothing goes by the last format for
 * plain MultiMarkdown where the project has one, and writes that type where the format has it. For
 * another type, a warning then says how to compile with this one.
 *
 * @param project - The project.
 * @param format - The format's name, file name or path.
 * @param asked - The file type, for a format that has several. By default, the one that `usualFileType`
 *   gives.
 * @returns What to tell the person.
 * @throws FileTypeError When the format does not have the type, or nothing chooses among its types.
 */
export async function useFormat(
  project: Project,
  format: string,
  asked?: FileType,
): Promise<FormatChanges> {
  const found = await findFormatFile(project, { format, fileType: asked });
  const type = fileTypeFor(project, found, asked, 'format use');
  setFormatChoices(project, found, {}, type);
  if (type !== MULTIMARKDOWN) {
    project.compileSettings!.currentFileType = type;
  }
  const warnings = notUsual(project, found, type);
  return warnings.length > 0 ? { warnings } : {};
}

/** Why a compile that asks for nothing does not use a format that the project just took for a type. */
function notUsual(
  { compileSettings }: Project,
  { name, model }: FoundFormat,
  type: FileType,
): string[] {
  if (type === MULTIMARKDOWN) {
    return [];
  }
  if (compileSettings!.lastUsedFormats[MULTIMARKDOWN] !== undefined) {
    return [
      `The project also keeps a last format for ${fileTypeName(MULTIMARKDOWN)}, which a command takes where you give no --format. To compile with "${name}", give --file-type ${type}.`,
    ];
  }
  return compilesToMultiMarkdown(model)
    ? [
        `The compile format "${name}" has ${fileTypeName(MULTIMARKDOWN)}, which a command writes where you give no --file-type. To compile for ${bothNames(type)}, give --file-type ${type}.`,
      ]
    : [];
}

/**
 * Copies a format into the project under a new name, and makes the copy the one it compiles with.
 * `roles` say which style is for code blocks, so the copy gets a style for each language.
 */
export async function copyFormat(
  project: Project,
  name: string,
  format?: string,
  roles: StyleRoles = styleRoles(project),
): Promise<FormatChanges> {
  const warnings: string[] = [];
  const found = await findFormatFile(project, format);
  const copy = await duplicateFormat(project, found, name, roles, (warning) =>
    warnings.push(warning),
  );
  const type = usualFileType(copy.model, project.compileSettings?.currentFileType);
  if (type !== undefined && project.compileSettings?.lastUsedFormats[type] === copy.id) {
    warnings.push(...notUsual(project, copy, type));
  }
  return { formats: [copy], ...(warnings.length > 0 ? { warnings } : {}) };
}

/** Deletes one of the project's own formats, with its file: the changes name that one format. */
export async function removeFormat(
  project: Project,
  format: string,
): Promise<
  ProjectChanges & {
    /** The one format to delete, with its file. */
    removedFormats: [FoundFormat];
  }
> {
  const found = await findFormatFile(project, format);
  await deleteFormat(project, found);
  return { removedFormats: [found] };
}

/**
 * The schema of what a change to a format gives: a part of its design, and the styles of
 * MultiMarkdown's meanings by name. What it leaves out stays.
 */
export const formatDesignChangeSchema = formatDesignSchema
  .pick({ name: true, usePandocSyntax: true, addClosingHashes: true })
  .partial()
  .extend({
    /**
     * Convert to plain text with Paragraph spacing, on or off. Off leaves another choice of Convert to
     * plain text on.
     */
    paragraphSpacing: z.boolean().optional(),
    /**
     * The styles given MultiMarkdown's meanings, by name, or "" for none: this one's become block
     * quotes.
     */
    blockQuoteStyle: z.string().optional(),
    /** The style for code blocks. */
    codeBlockStyle: z.string().optional(),
    /** The style for code spans. */
    codeSpanStyle: z.string().optional(),
    /** The style for captions. */
    captionStyle: z.string().optional(),
    /** Whether the format has a place for the project's metadata among its own. */
    projectMetadata: z.boolean().optional(),
    /** A metadata key of the format's own, which the change removes when it gives it no value. */
    metadataKey: z
      .object({
        /** The key. */
        key: z.string(),
        /** Its value. When the change leaves out the value, the change removes the key. */
        value: z.string().optional(),
      })
      .optional(),
    /** Any part of a design, as `showFormat` gives it, for all no other field names. */
    design: formatDesignSchema.partial().optional(),
  });

/** What a change to a format gives. See `formatDesignChangeSchema`. */
export type FormatDesignChange = z.infer<typeof formatDesignChangeSchema>;

/**
 * Takes a format's code blocks setting off when a change makes that style one with a code fence,
 * and says so. A format that was so before the change stays as it was, so a change to another
 * setting leaves it.
 */
function unfenceChanged(
  project: Project,
  found: FoundFormat,
  was: FormatDesign,
  ...told: (string | undefined)[]
): FormatChanges {
  const warnings = [...told, unfenceCodeBlocks(project, found, was)].filter(
    (warning) => warning !== undefined,
  );
  return { formats: [found], ...(warnings.length === 0 ? {} : { warnings }) };
}

/**
 * Changes a format of the project's own: only what it gives changes. A change that makes the code
 * blocks style one with a fence takes that setting off, and says so. A new fence for the style for
 * code blocks goes to each of its language styles too, and so does a tab indent in place of its
 * fence, which it says.
 */
export async function changeFormat(
  project: Project,
  change: FormatDesignChange,
  format?: string,
): Promise<FormatChanges> {
  const found = await findFormatFile(project, format);
  const design = readFormatDesign(found);
  const styled = (name: string | undefined) =>
    name === undefined || name === '' ? name : styleNamed(design, name).id;
  const { projectMetadata, metadataKey } = change;
  return await changeFormatDesign(project, found, {
    ...changedBy(change.design ?? {}, {
      name: change.name,
      plainTextConversion: conversionFor(design, change.paragraphSpacing),
      usePandocSyntax: change.usePandocSyntax,
      addClosingHashes: change.addClosingHashes,
      blockQuoteStyle: styled(change.blockQuoteStyle),
      codeBlockStyle: styled(change.codeBlockStyle),
      codeSpanStyle: styled(change.codeSpanStyle),
      captionStyle: styled(change.captionStyle),
    }),
    ...(projectMetadata === undefined ? {} : withProjectMetadata(design, projectMetadata)),
    ...(metadataKey === undefined
      ? {}
      : withMetadataKey(design, metadataKey.key, metadataKey.value)),
  });
}

/**
 * Refuses a change that gives a style a new prefix or suffix and so leaves its opening and closing
 * fences different, since that code block would not close.
 */
function refuseDifferentFences(was: FormatDesign, styles: StyleDesign[] = []) {
  for (const style of styles) {
    const kept = was.styles.some(
      ({ id, prefix, suffix }) =>
        id === style.id && prefix === style.prefix && suffix === style.suffix,
    );
    const fences = kept ? undefined : differentFences(style);
    if (fences !== undefined) {
      throw new DifferentFencesError(fences);
    }
  }
}

/**
 * Changes a format's design, as the format designer gives it, through the checks of a change by
 * name: a change that makes the code blocks style one with a fence takes that setting off, and
 * says so. A new fence for the style for code blocks goes to each of its language styles too, and
 * so does a tab indent in place of its fence, which it says. `roles` say which style is for code
 * blocks.
 *
 * @throws {@link DifferentFencesError} When a new prefix or suffix leaves a style's opening and
 * closing fences different. The change then changes nothing.
 */
export async function changeFormatDesign(
  project: Project,
  found: FoundFormat,
  changed: Partial<FormatDesign>,
  roles: StyleRoles = styleRoles(project),
): Promise<FormatChanges> {
  const was = readFormatDesign(found);
  refuseDifferentFences(was, changed.styles);
  await setFormatDesign(project, found, changed);
  const indented = refenceLanguageStyles(project, found, roles, was);
  return unfenceChanged(project, found, was, indented);
}

/** The schema of a change to the project's own metadata: one key to set or remove, or a clear. */
export const projectMetadataChangeSchema = z.object({
  /** The key to set, or to remove when the change gives it no value. */
  key: z.string().optional(),
  /** The key's new value. */
  value: z.string().optional(),
  /** Clears every key first. */
  clear: z.boolean().optional(),
});

/** A change to the project's own metadata. See `projectMetadataChangeSchema`. */
export type ProjectMetadataChange = z.infer<typeof projectMetadataChangeSchema>;

/**
 * Changes the project's own metadata, the compile panel's Metadata tab. It sets or removes one
 * key. When asked, it first clears them all.
 */
export async function changeProjectMetadata(
  project: Project,
  { key, value, clear }: ProjectMetadataChange,
): Promise<ProjectChanges> {
  const kept = clear ? [] : readCompileChoices(project).metadata;
  await setCompileChoices(project, {
    metadata: key === undefined ? kept : metadataWithKey(kept, key, value),
  });
  return {};
}

/** Gives a section type a layout of a format, or As-Is, and makes the format the one the project compiles with. */
export async function assignFormatLayout(
  project: Project,
  type: string,
  layout: string,
  format?: string,
): Promise<ProjectChanges> {
  assignLayout(project, await findFormatFile(project, format), type, layout);
  return {};
}

/** The schema of what a change to a format's style gives. What it leaves out stays. */
export const formatStyleChangeSchema = styleDesignSchema
  .pick({
    prefix: true,
    suffix: true,
    paraPrefix: true,
    paraSuffix: true,
    deleteText: true,
    rawMarkup: true,
    spaceBefore: true,
    spaceAfter: true,
  })
  .partial()
  .extend({
    /** Add the style first, of this type: to the project too, if it has none of the name. */
    add: styleDesignSchema.shape.type.optional(),
    /** Take the style out of the format. */
    remove: z.boolean().optional(),
  });

/** What a change to a format's style gives. See `formatStyleChangeSchema`. */
export type FormatStyleChange = z.infer<typeof formatStyleChangeSchema>;

/**
 * Changes a style of one of the project's own formats, by name. A change that makes the code blocks
 * style one with a fence takes that setting off, and says so. A change to the style for code blocks
 * gives the format a style for each of the project's languages, as a copy gets them. A format
 * matches the project's styles by name alone. A new fence for that style goes to each of its
 * language styles too. So does a tab indent in place of its fence, which it says.
 *
 * @throws {@link DifferentFencesError} When a new prefix or suffix leaves the style's opening and closing
 * fences different. The change then changes nothing.
 */
export async function changeFormatStyle(
  project: Project,
  style: string,
  { add, remove, ...given }: FormatStyleChange,
  format?: string,
): Promise<FormatChanges> {
  const roles = styleRoles(project);
  const found = await findFormatFile(project, format);
  if (add !== undefined) {
    addNamedStyle(project, found, style, add);
  }
  const design = readFormatDesign(found);
  const changed = changedBy(styleNamed(design, style), given);
  const changes = await changeFormatDesign(
    project,
    found,
    remove ? withoutStyle(design, style) : withStyle(design, changed),
    roles,
  );
  const languages = style === roles.code ? giveLanguageStyles(project, found, roles) : undefined;
  if (languages === undefined) {
    return changes;
  }
  return { ...changes, warnings: [...(changes.warnings ?? []), languages] };
}
