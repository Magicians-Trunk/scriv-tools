/**
 * The project's own styles for code in a language, each beside its style for code blocks, and the
 * call that gives the project and its formats a style for each of some languages.
 */
import type { FoundFormat } from '../compile/compile-format.ts';
import { freeId, idsOf } from '../project/project-ids.ts';
import { stockCodeBlock, stockFenceLine } from '../project/blank/blank-styles.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import {
  addLanguageFormats,
  formatsWithout,
  isLastUsed,
  isFencedName,
  isLanguage,
  languageStyle,
  languageStyles,
  noLanguages,
  readFormats,
  writableFormats,
} from './fence-languages.ts';
import { FENCE_LINE, fenceLineStyle } from './fence-words.ts';
import type { StyleRoles } from './style-mapping.ts';

/** The names of the styles for code with a language or more on its fence that the project lacks. */
export const newLanguageStyles = (project: Project, names: string[], roles: StyleRoles) => [
  ...new Set(
    names.filter(
      (name) => isFencedName(name, roles) && !project.styles.some((style) => style.name === name),
    ),
  ),
];

/**
 * The style for code blocks that the project takes before a style for any of these languages, where
 * it has none of its own. It is nothing where the project needs none. It has the look of
 * Scrivener's own "Code Block", which block indents its text in a smaller monospace font. It takes
 * itself as its next style, as Scrivener's does.
 */
export function stockCodeStyle(
  project: Project,
  names: string[],
  roles: StyleRoles,
): ProjectStyle | undefined {
  if (
    newLanguageStyles(project, names, roles).length === 0 ||
    project.styles.some(({ name }) => name === roles.code)
  ) {
    return undefined;
  }
  return { ...stockCodeBlock(idsOf(project)), name: roles.code };
}

/**
 * Adds a style for each of these languages' styles the project does not have, with the look of
 * its style for code blocks: its sample, type, font change and highlight box, but not its
 * shortcut, since a digit means one style. The next paragraph takes the style again. A project
 * with no style for code blocks gets `stock` first, as {@link stockCodeStyle} read it. The character
 * style of a fence's words goes in where a name asks for it.
 */
export function addLanguageStyles(
  project: Project,
  names: string[],
  roles: StyleRoles,
  stock: ProjectStyle | undefined,
): void {
  const wanted = newLanguageStyles(project, names, roles);
  if (wanted.length > 0 && stock !== undefined) {
    project.styles.push(structuredClone(stock));
  }
  for (const name of wanted) {
    const { styles } = project;
    const at = styles.findIndex((style) => style.name === roles.code);
    const { type, fontChange, box, format } = styles[at]!;
    const id = freeId(name, new Set(styles.map((style) => style.id)));
    styles.splice(at + 1, 0, {
      name,
      id,
      type,
      ...(fontChange === undefined ? {} : { fontChange }),
      ...(box === undefined ? {} : { box: [...box] }),
      next: id,
      format: structuredClone(format),
    });
  }
  if (names.includes(FENCE_LINE) && !project.styles.some(({ name }) => name === FENCE_LINE)) {
    project.styles.push(stockFenceLine(idsOf(project)));
  }
}

/** What `addCodeLanguages` did: the formats it gave the styles, or why it could make none. */
export type CodeLanguagesAdded =
  | {
      /**
       * The project's own formats that got a language's style, for the caller to save with the
       * project.
       */
      formats: FoundFormat[];
      /**
       * What to know of each format that the project does not compile with and that keeps what it
       * has, since it cannot take a style, in words.
       */
      passedOver: string[];
    }
  | {
      /**
       * Why it changed nothing: a language that a style's name cannot hold, or what in a compile
       * format stops a language.
       */
      refused: string;
    };

/**
 * Gives the project a style for code in each of these languages, as an import of a code fence in
 * the language does: the style, after its style for code blocks, and the same in each of its own
 * formats, with the language after the fence. It makes none when the format that the project last
 * compiled with cannot take one, and says why. It says which other format takes none. The formats it changed are for the caller to save with the project.
 */
export async function addCodeLanguages(
  project: Project,
  languages: string[],
  roles: StyleRoles,
): Promise<CodeLanguagesAdded> {
  const stray = languages.find((language) => !isLanguage(language));
  if (stray !== undefined) {
    return { refused: `"${stray}" is no language a style's name can hold` };
  }
  return await addFencedStyles(
    project,
    languages.map((language) => languageStyle(roles, language)),
    roles,
  );
}

/**
 * Gives the project the styles of these names for code whose fence says something, as
 * `addCodeLanguages` does: one for a language, or the one whose first line is what the fence says. The
 * character style of that line goes in with it.
 */
export async function addFencedStyles(
  project: Project,
  names: string[],
  roles: StyleRoles,
): Promise<CodeLanguagesAdded> {
  const isUsed = isLastUsed(project);
  const made = newLanguageStyles(project, names, roles);
  const refused = await noLanguages(project, roles, names, isUsed);
  if (refused) {
    return { refused: refused.reason };
  }
  const withLine = names.includes(fenceLineStyle(roles)) ? [...names, FENCE_LINE] : names;
  addLanguageStyles(project, withLine, roles, stockCodeStyle(project, names, roles));
  const kept = { ...roles, languages: languageStyles(project.styles, roles) };
  const { read } = await readFormats(project, isUsed);
  const writable = writableFormats(read, kept, names);
  return {
    formats: addLanguageFormats(writable, names, kept),
    passedOver: made.length === 0 ? [] : await formatsWithout(project, kept, made, isUsed),
  };
}
