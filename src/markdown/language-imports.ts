/** The styles that an import names, and what the languages among them do to the project's formats. */
import type { Project } from '../project/project.ts';
import { addHeldFormats, withLikes } from './held-formats.ts';
import { newLanguageStyles } from './code-languages.ts';
import {
  addLanguageFormats,
  formatsWithout,
  noLanguages,
  readFormats,
  writableFormats,
} from './fence-languages.ts';
import type { IsUsed } from './fence-languages.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { StyleRoles } from './style-mapping.ts';
import type { FormEdits, Refusal } from './item-forms.ts';

/**
 * The styles paragraphs name, their characters' too. The style that one for a block in a list item is
 * like comes before it.
 */
export const stylesNamed = (paragraphs: WrittenParagraph[]) =>
  withLikes(
    paragraphs.flatMap(({ style, text }) => [
      ...(style === undefined ? [] : [style]),
      ...text.flatMap((piece) => (piece.style === undefined ? [] : [piece.style])),
    ]),
  );

/**
 * Gives the project's formats the styles of the languages that an import uses, and of the blocks in
 * list items.
 *
 * @returns The formats that changed, and what to know of each format that can take no style of a
 *   language that is new to the project. Each only where there are some.
 */
export async function languageFormats(
  project: Project,
  used: string[],
  made: string[],
  roles: StyleRoles,
  isUsed: IsUsed,
): Promise<Pick<FormEdits, 'formats' | 'passedOver'>> {
  const read = used.length === 0 ? [] : (await readFormats(project, isUsed)).read;
  const coded = addLanguageFormats(writableFormats(read, roles, used), used, roles);
  const held = addHeldFormats(read, used);
  const formats = read.filter((found) => coded.includes(found) || held.includes(found));
  const passedOver = made.length === 0 ? [] : await formatsWithout(project, roles, made, isUsed);
  return {
    ...(formats.length > 0 ? { formats } : {}),
    ...(passedOver.length > 0 ? { passedOver } : {}),
  };
}

/**
 * The items whose paragraphs name a language's style the project does not have yet, which the CLI
 * refuses when it cannot make such a style.
 */
export async function languageRefusals(
  project: Project,
  asked: { item: string; paragraphs: WrittenParagraph[] }[],
  roles: StyleRoles,
  isUsed: IsUsed,
): Promise<Refusal[]> {
  const wanted = asked.map(({ item, paragraphs }) => ({
    item,
    names: newLanguageStyles(project, stylesNamed(paragraphs), roles),
  }));
  const needing = wanted.filter(({ names }) => names.length > 0);
  if (needing.length === 0) {
    return [];
  }
  const names = needing.flatMap((each) => each.names);
  const refused = await noLanguages(project, roles, names, isUsed);
  const reason = refused?.refusal;
  if (reason === undefined) {
    return [];
  }
  return needing.map(({ item }) => ({ item, reason }));
}
