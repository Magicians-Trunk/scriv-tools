/** The model that an intake of Markdown files checks its edits in, before the project takes them. */
import { addProjectStyle } from '../compile/format-manage.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { isLastUsed } from './fence-languages.ts';
import type { IsUsed } from './fence-languages.ts';
import type { Block } from './markdown-tree.ts';

/** What the check reads of an intake: its raw markup style, and the compile format that it goes by. */
interface ComesInBy {
  rawStyle?: string | undefined;
  /** The style of the HTML tags in a sentence, where the format got one. */
  tagStyle?: string | undefined;
  /** The model that classified the files, where one did. */
  model?: Pick<ScrivenerModel, 'format'> | undefined;
}

/**
 * The model to make the edits in: with its own copy of the stylesheet, which the edits add the
 * styles they take to, and the format's raw markup style where a block takes it and the project
 * has no style of its name. The project takes the copy only once nothing stops the intake.
 */
export function checkingModel(
  model: EditingModel,
  groups: { blocks: Block[] }[],
  { rawStyle, tagStyle, model: classifying }: ComesInBy = {},
) {
  const checking = {
    ...model,
    project: { ...model.project, styles: [...model.project.styles] },
    isUsed: classifying ? compiledWith(classifying) : isLastUsed(model.project),
  };
  const taken = groups.some(({ blocks }) =>
    blocks.some((block) => block.kind === 'text' && block.style === rawStyle),
  );
  const { styles } = checking.project;
  if (rawStyle !== undefined && taken && !styles.some(({ name }) => name === rawStyle)) {
    addProjectStyle(checking.project, rawStyle, 'Para');
  }
  const isTag = groups.some(({ blocks }) =>
    blocks.some(
      (block) => block.kind === 'text' && block.atoms.some((atom) => atom.style === tagStyle),
    ),
  );
  if (tagStyle !== undefined && isTag && !styles.some(({ name }) => name === tagStyle)) {
    addProjectStyle(checking.project, tagStyle, 'Char');
  }
  return checking;
}

/** The format that a model compiles with. */
export const compiledWith =
  ({ format }: Pick<ScrivenerModel, 'format'>): IsUsed =>
  ({ file }) =>
    file === format.file;
