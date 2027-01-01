/**
 * A change of the front and back matter that a format compiles with. It takes only a folder that a
 * compile can add.
 */
import { flatten } from '../project/project.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Project } from '../project/project.ts';
import type { FileType } from './file-type.ts';
import { changeFormatChoices, readFormatChoices } from './format-choices.ts';
import type { FormatCompileChoices, NamedFormat } from './format-choices.ts';

/** The front and back matter folders of a format, and the lock of each. */
export type MatterChoices = Pick<
  FormatCompileChoices,
  'frontMatter' | 'backMatter' | 'lockFrontMatter' | 'lockBackMatter'
>;

/** Why a compile can add no items from a folder, where it can't. */
function refusal(binder: BinderItem[], id: string): string | undefined {
  const item = flatten(binder).find((each) => each.id === id);
  if (item === undefined) {
    return `The project has no item with the ID ${id}.`;
  }
  if (item.type === 'DraftFolder') {
    return "The Draft folder always compiles, so it can't be front or back matter.";
  }
  if (item.type !== 'Folder') {
    return `The item with the ID ${id} is not a folder, and front or back matter is a folder.`;
  }
  const trash = flatten(binder.filter(({ type }) => type === 'TrashFolder'));
  return trash.includes(item)
    ? `The folder with the ID ${id} is in the Trash. Give a folder outside the Trash.`
    : undefined;
}

/**
 * Changes the front and back matter of a format. What the change leaves out stays. A
 * folder that the format has already stays too, though a compile can add nothing from it.
 *
 * @param project - The project, changed in place.
 * @param format - The format.
 * @param changed - What changes. A folder that is given as `undefined` goes.
 * @param type - The file type, which can have matter folders of its own.
 * @throws {@link EditError} On an ID that is no folder which a compile can add, and on one folder as
 *   both. Nothing changes then.
 */
export function changeMatter(
  project: Project,
  format: NamedFormat,
  changed: Partial<MatterChoices>,
  type: FileType,
): void {
  const was = readFormatChoices(project, format, type);
  const { frontMatter, backMatter } = { ...was, ...changed };
  const given = [
    ...(frontMatter === was.frontMatter ? [] : [frontMatter]),
    ...(backMatter === was.backMatter ? [] : [backMatter]),
  ].filter((id) => id !== undefined);
  for (const id of given) {
    const why = refusal(project.binder, id);
    if (why !== undefined) {
      throw new EditError(why);
    }
  }
  if (given.length > 0 && frontMatter === backMatter) {
    throw new EditError(
      `The folder with the ID ${frontMatter} can't be both the front matter and the back matter.`,
    );
  }
  changeFormatChoices(project, format, changed, type);
}
