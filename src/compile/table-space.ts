/** The section after a table, which a compile with a single return there writes right under the table. */
import { readParagraphs } from '../edit/edit-pieces.ts';
import { editedTexts } from '../edit/editable.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { piecesOrStop } from './item-compile.ts';
import { empty } from './paragraph-joins.ts';
import { usualFormat } from './quote-space.ts';

/** Text that ends in one line break, with no empty line after it. */
const ONE_BREAK = /[^\n]\n$/;

/** Those of some items that the compile writes the next section of their file right under. */
async function besideNext(project: Project, items: ReadonlySet<string>): Promise<Set<string>> {
  const compiles = await piecesOrStop(project, undefined, {}, items);
  const files = 'files' in compiles ? compiles.files : [];
  return new Set(
    files.flatMap(({ text, starts }) =>
      starts
        .slice(0, -1)
        .filter(({ start }, at) => ONE_BREAK.test(text.slice(start, starts[at + 1]!.start)))
        .map(({ item }) => item)
        .filter((item) => items.has(item)),
    ),
  );
}

/**
 * What to say of each item that ends in a table with the next section right under it, where it did not
 * before its edits. It compiles the files of those items before the edits and with them.
 *
 * @param model - The project, before the edits.
 * @param edits - The edits of its items.
 * @returns A line for each such item. None where the project has no format that the compile can read.
 */
export async function tableSpaces(
  model: EditingModel,
  edits: readonly ItemEdit[],
): Promise<string[]> {
  const { project } = model;
  const format = await usualFormat(project);
  if (format === undefined) {
    return [];
  }
  const documents = await editedTexts(project, model.documents.promises, [...edits]);
  const items = new Set(
    [...documents].flatMap(([item, { content }]) => {
      const paragraphs = readParagraphs(project, content);
      const last = paragraphs.findLast((each) => each.cell !== undefined || !empty(each));
      return last?.cell === undefined ? [] : [item];
    }),
  );
  if (items.size === 0) {
    return [];
  }
  const copy = copyInMemory(project);
  await saveProject(copy, { documents });
  const [was, now] = [await besideNext(project, items), await besideNext(copy, items)];
  return [...now]
    .filter((item) => !was.has(item))
    .map(
      (item) =>
        `The compile writes the next section right under the table that ends ${item}, since the format "${format.name}" has a single return between sections. To part the two, add two empty paragraphs after the table. The compile then writes two empty lines there.`,
    );
}
