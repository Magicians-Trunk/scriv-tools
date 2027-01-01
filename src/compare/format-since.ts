/** What a person changed of a project's copy of a format file, such as a built-in format. */
import { readFormatFile } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { designedAs } from '../compile/format-files.ts';
import { giveLanguageStyles } from '../markdown/fence-languages.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { keepLinesIn } from '../project/folder-lines.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { Project } from '../project/project.ts';
import { refuseUnknown } from '../project/unsupported.ts';
import { unreadList } from '../xml/xml-codec.ts';
import { formatFace } from './format-face.ts';
import type { FormatSettingsGroup } from './setting-change.ts';
import { compareFormat } from './settings-compare.ts';

/**
 * Gives a format the styles for code in a language that a copy of it has, in the copy's order and
 * under the copy's IDs. An import of code in a language adds them, and no person does.
 */
function giveLanguagesOf(copy: FoundFormat, project: Project, format: FoundFormat): void {
  const roles = styleRoles(project);
  const held = (copy.model.styles ?? []).filter(({ name }) => roles.languages[name]);
  const languages = Object.fromEntries(held.map(({ name }) => [name, true]));
  giveLanguageStyles(project, format, { ...roles, languages });
  for (const style of format.model.styles ?? []) {
    style.id = held.find(({ name }) => name === style.name)?.id ?? style.id;
  }
}

/** How many settings a group of changes holds. A thing that came or went counts as one. */
const sizeOf = ({ changes }: FormatSettingsGroup) =>
  changes.reduce((size, { fields }) => size + Math.max(1, fields.length), 0);

/**
 * What a person changed of a project's format since it was a `.scrformat` file, apart from its name
 * and IDs. The settings that `keepFileLines` gives the format of a project from a folder don't count,
 * and neither do the styles that an import gives it for code in a language. What only the file shows
 * doesn't count either, such as how it writes a sample's RTF.
 *
 * @param project - The project.
 * @param format - The project's format.
 * @param file - The `.scrformat` file.
 * @param files - The file system that holds that file, in the promise form of
 *   @magicians/filesystem, such as files in memory's `promises`.
 * @returns The changes, or none where a person changed nothing. The list is empty where only a part
 *   that no window edits differs, or where the format holds what scriv-tools does not know.
 */
export async function formatChangesSince(
  project: Project,
  format: FoundFormat,
  file: string,
  files: FileReads,
): Promise<FormatSettingsGroup | undefined> {
  if (unreadList(format.unsupported).length > 0) {
    return { name: format.name, changes: [] };
  }
  const read = await readFormatFile(file, files);
  refuseUnknown(`the compile format "${format.name}"`, read.unsupported);
  const plain = { ...format, model: designedAs(format, read.model) };
  giveLanguagesOf(format, project, plain);
  const fromFolder = structuredClone(plain);
  keepLinesIn(project, fromFolder);
  const starts = [plain, fromFolder];
  const face = formatFace(format.model);
  if (starts.some(({ model }) => formatFace(model) === face)) {
    return undefined;
  }
  const [least] = starts
    .map(
      (was) =>
        compareFormat(project, project, new Map(), { was, now: format }) ?? {
          name: format.name,
          changes: [],
        },
    )
    .toSorted((one, other) => sizeOf(one) - sizeOf(other));
  return least;
}
