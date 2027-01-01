/**
 * A project's stylesheet styles, found and changed by name, as the Styles panel does.
 */
import { z } from 'zod';
import { AlreadyDifferentError } from '../project/already-there.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { named, refuseTaken } from '../compile/format-names.ts';
import {
  addMissingStyles,
  addProjectStyle,
  CODE_BLOCK_TYPE,
  setStyleBox,
  setStyleShortcut,
} from '../compile/format-manage.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import type { DocumentReads } from '../document/document.ts';
import { withUsedStyles } from '../edit/used-styles.ts';
import { STYLE_TYPES } from '../project/project-styles.ts';
import type { ProjectStyle, StyleType } from '../project/project-styles.ts';
import { scrivxColorSchema } from '../project/scrivx.ts';
import { isFencedName } from '../markdown/fence-languages.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { CHARACTER } from '../compile/compile-format.ts';
import { FENCE_LINE, fenceLineStyle } from '../markdown/fence-words.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';

/**
 * Adds a style for code in a language, plain until Scrivener gives it a look: of its style for code
 * blocks' type, and with no shortcut, as an import makes one. The next paragraph takes it again, as
 * a code block's next line does. A project with no style for code blocks gives it the type a new
 * one gets.
 */
function addLanguageStyle(project: Project, name: string, roles: StyleRoles): void {
  const code = project.styles.find((style) => style.name === roles.code);
  const style = addProjectStyle(project, name, code?.type ?? CODE_BLOCK_TYPE);
  style.next = style.id;
}

/**
 * Adds a style to the stylesheet, plain until Scrivener gives it a look. With no type, a style
 * with the name the project gives a heading, a block quote, a code block or a code span becomes
 * that. One with the name of a language's code block, such as `Code Block ts`, becomes a style for
 * code in that language. The one for code with words on its fence brings the style of those words.
 *
 * @param project - The project, changed in place.
 * @param name - The new style's name.
 * @param type - What the style styles. From the name if left out. A style of the name already
 *   there, of this type or with no type given, stays as it is.
 * @throws {@link EditError} When the type is left out, and the name gives none.
 * @throws {@link AlreadyDifferentError} When a style of the name is there with a different type.
 */
export function addStylesheetStyle(project: Project, name: string, type?: StyleType): void {
  const held = project.styles.find((style) => style.name === name);
  if (held && (type === undefined || type === held.type)) {
    return;
  }
  if (held) {
    throw new AlreadyDifferentError('style', name, [`Its type is ${held.type}, not ${type}.`]);
  }
  if (type === undefined) {
    const roles = styleRoles(project);
    if (isFencedName(name, roles)) {
      addLanguageStyle(project, name, roles);
      if (name === fenceLineStyle(roles)) {
        addStylesheetStyle(project, FENCE_LINE, CHARACTER);
      }
      return;
    }
    addMissingStyles(project, [name], roles);
    if (!project.styles.some((style) => style.name === name)) {
      throw new EditError(`"${name}" needs a type: ${STYLE_TYPES.join(', ')}.`);
    }
    return;
  }
  addProjectStyle(project, name, type);
}

/** A keyboard shortcut of a style, as a change gives it: one digit, or `""` for none. */
const SHORTCUT = /^\d?$/;

/** The schema of what a change gives a stylesheet's style. */
export const stylesheetChangeSchema = z.object({
  /** The digit of its keyboard shortcut, taken from any style that has it, or `""` for none. */
  shortcut: z.string().regex(SHORTCUT, 'it takes one digit, or "" for none').optional(),
  /** The colour of the highlight box around its text, or `none` for no box. */
  box: z.union([scrivxColorSchema, z.literal('none')]).optional(),
  /** Its new name: the text in the style stays in it. */
  name: z.string().optional(),
  /**
   * The paragraph style the next paragraph takes, by name, which can be the style itself, or
   * `""` for none.
   */
  next: z.string().optional(),
});

/** What a change gives a stylesheet's style. See `stylesheetChangeSchema`. */
export type StylesheetChange = z.infer<typeof stylesheetChangeSchema>;

const stylesParagraphs = ({ type }: ProjectStyle) => type !== 'Char';

/**
 * The style the next paragraph of a paragraph style takes, by name, or undefined for `""`, none.
 */
function nextStyleOf(
  project: Project,
  style: ProjectStyle,
  nextName: string,
): ProjectStyle | undefined {
  if (!stylesParagraphs(style)) {
    throw new EditError(`"${style.name}" is a character style, and has no next style.`);
  }
  if (nextName === '') {
    return undefined;
  }
  const next = named(project.styles, nextName, 'style');
  if (!stylesParagraphs(next)) {
    throw new EditError(`"${next.name}" is a character style, and no paragraph takes it.`);
  }
  return next;
}

/**
 * Changes a style's name, keyboard shortcut, highlight box or next style. It checks the whole
 * change first, so a change that does not fit changes nothing.
 *
 * @param project - The project, changed in place.
 * @param styleName - The style's name now.
 * @param change - What changes. What it leaves out stays.
 * @throws {@link EditError} When there is no such style, or the change does not fit it.
 */
export function changeStylesheetStyle(
  project: Project,
  styleName: string,
  { shortcut, box, name: newName, next }: StylesheetChange,
): void {
  const style = named(project.styles, styleName, 'style');
  if (shortcut !== undefined && !SHORTCUT.test(shortcut)) {
    throw new EditError('A shortcut is one digit, or "" for none.');
  }
  const renamed = newName !== undefined && newName !== style.name;
  if (renamed) {
    refuseTaken(project.styles, newName, 'style');
  }
  if (next !== undefined) {
    const nextStyle = nextStyleOf(project, style, next);
    if (nextStyle) {
      style.next = nextStyle.id;
    } else {
      delete style.next;
    }
  }
  if (renamed) {
    style.name = newName;
  }
  const { name } = style;
  if (shortcut !== undefined) {
    setStyleShortcut(project, name, shortcut);
  }
  if (box !== undefined) {
    setStyleBox(project, name, box === 'none' ? undefined : box);
  }
}

/**
 * Each item's text and notes that list a style their text does not use, as they are with only the
 * styles their text uses.
 */
async function listsWithout(
  { binder }: Pick<Project, 'binder'>,
  documents: Pick<DocumentReads, 'text'>,
  id: string,
): Promise<Map<string, ItemDocumentsChange>> {
  const changed = new Map<string, ItemDocumentsChange>();
  for (const item of flatten(binder)) {
    const change: ItemDocumentsChange = {};
    for (const part of ['content', 'notes'] as const) {
      const document = await documents.text(item.id, part);
      if (!document.styleIds.includes(id)) {
        continue;
      }
      const kept = withUsedStyles(document);
      if (!kept.styleIds.includes(id)) {
        change[part] = kept;
      }
    }
    if (Object.keys(change).length > 0) {
      changed.set(item.id, change);
    }
  }
  return changed;
}

/** What names a style by its ID in place of its name, as it names a binder item. */
export const STYLE_ID_FORM = 'id:';

/**
 * The style ID that `style` names as `id:` and the ID, or nothing for a name. A style with that
 * whole text as its name keeps it.
 */
function idIn(styles: ProjectStyle[], style: string): string | undefined {
  const byName = styles.some(({ name }) => name === style);
  return style.startsWith(STYLE_ID_FORM) && !byName ? style.slice(STYLE_ID_FORM.length) : undefined;
}

/**
 * Takes a style ID that the stylesheet does not have out of each text and notes that lists it,
 * but does not use it.
 */
async function withoutLostStyle(
  project: Project,
  documents: Pick<DocumentReads, 'text'>,
  id: string,
): Promise<Map<string, ItemDocumentsChange>> {
  const changed = await listsWithout(project, documents, id);
  if (changed.size === 0) {
    throw new EditError(
      `The stylesheet has no style with the ID "${id}". No text or notes list it as a style that they do not use.`,
    );
  }
  return changed;
}

/**
 * Deletes a style from the stylesheet. The text in it keeps its formatting, as Scrivener leaves it.
 * Each text and notes that lists the style, but does not use it, then lists only the styles that it
 * uses. A style ID that the stylesheet does not have leaves those lists the same way, since no text
 * keeps a deleted style.
 *
 * It reads each item's text and notes, one after another, since any of them may list the style. The
 * stylesheet changes once every read ends, so a read that fails leaves it as it was.
 *
 * @param project - The project, changed in place.
 * @param documents - The project's documents as promises, which stay as they are.
 * @param style - The style's name, or {@link STYLE_ID_FORM} and its ID.
 * @returns The documents that no longer list the style, by binder ID, for the save.
 * @throws {@link EditError} When there is no such style or listed ID, or another style names it
 *   as its next style.
 * @throws Error What stopped a read of a file.
 */
export async function removeStylesheetStyle(
  project: Project,
  documents: Pick<DocumentReads, 'text'>,
  style: string,
): Promise<Map<string, ItemDocumentsChange>> {
  const id = idIn(project.styles, style);
  const byId = project.styles.find((held) => held.id === id);
  if (id !== undefined && !byId) {
    return await withoutLostStyle(project, documents, id);
  }
  const gone = byId ?? named(project.styles, style, 'style');
  const before = project.styles.find((held) => held.next === gone.id && held.id !== gone.id);
  if (before) {
    throw new EditError(`"${gone.name}" is the next style of "${before.name}": change that first.`);
  }
  const changed = await listsWithout(project, documents, gone.id);
  project.styles = project.styles.filter((held) => held !== gone);
  return changed;
}
