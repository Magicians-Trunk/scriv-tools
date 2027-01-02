/** The space after a quote, which a compile writes as a line with the quote's mark alone. */
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { parsedTree } from '../markdown/markdown-tree.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { withEdits } from './apply-change-set.ts';
import { findFormatFile } from './compile-format.ts';
import type { CompileFormat } from './compile-format.ts';
import { compileFormat } from './compiled-format.ts';
import type { FormatRequest } from './format-request.ts';
import { MULTIMARKDOWN } from './file-type.ts';
import { itemCompiles } from './item-compile.ts';

/**
 * The format that `asked` names, or else the one that a project compiles with. None where the project
 * has no such format that the compile can read.
 */
export const usualFormat = async (
  project: Project,
  asked?: FormatRequest,
): Promise<CompileFormat | undefined> =>
  await findFormatFile(project, asked)
    .then((found) => compileFormat(found, MULTIMARKDOWN))
    .catch(() => undefined);

/** A line with the mark of a quote alone. */
const MARK_ALONE = /^>[ \t]*$/;

/** How many quotes of some Markdown end in a line with their mark alone. */
function endsInMark(markdown: string): number {
  const lines = markdown.split('\n');
  return parsedTree(markdown).children.filter(
    ({ type, position }) =>
      type === 'blockquote' &&
      [position!.end.line - 1, position!.end.line].some((at) => MARK_ALONE.test(lines[at] ?? '')),
  ).length;
}

/** How many such quotes the compile writes in each of some items. None where it can't run. */
async function marksIn(
  project: Project,
  items: ReadonlySet<string>,
): Promise<(item: string) => number> {
  const compiles = await itemCompiles(project, undefined, {}, items);
  const pieces = 'pieces' in compiles ? compiles.pieces : new Map<string, string[]>();
  return (item) => (pieces.get(item) ?? []).reduce((sum, piece) => sum + endsInMark(piece), 0);
}

/**
 * What to say of each item that compiles to more quotes with a line of the quote's mark alone after
 * them than before its edits. It compiles the files of those items before the edits and with them,
 * where the item holds a quote then.
 *
 * @param model - The project, before the edits.
 * @param edits - The edits of its items.
 * @returns A line for each such item. None where the project has no format that the compile can read.
 */
export async function quoteSpaces(
  model: EditingModel,
  edits: readonly ItemEdit[],
): Promise<string[]> {
  const { project } = model;
  const format = await usualFormat(project);
  const quote = format?.blockQuoteStyle;
  if (format === undefined || quote === undefined) {
    return [];
  }
  const documents = await withEdits(model, new Map(), [...edits]);
  const items = new Set(
    [...documents].flatMap(([item, { content }]) =>
      content && readParagraphs(project, content).some(({ style }) => style === quote)
        ? [item]
        : [],
    ),
  );
  if (items.size === 0) {
    return [];
  }
  const copy = copyInMemory(project);
  await saveProject(copy, { documents });
  const [was, now] = [await marksIn(project, items), await marksIn(copy, items)];
  return [...items]
    .filter((item) => now(item) > was(item))
    .map(
      (item) =>
        `The compile writes a line with ">" alone after a quote in ${item}, since the style "${quote}" has a space after it in the format "${format.name}". To write an empty line there, take that space off the style in the format's Styles pane.`,
    );
}
