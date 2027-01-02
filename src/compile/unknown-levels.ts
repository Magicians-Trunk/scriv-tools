/** The points that an uncompile brings in, where the compiled file can't show how deep they are in their list. */
import { readParagraphs } from '../edit/edit-pieces.ts';
import { levelWritten, unknownLevelLine, unknownLevels } from '../markdown/list-levels.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import type { ChangeSet, UncompiledChange } from './change-set.ts';

/** Whether a change brings text in to an item. */
const isTextOf = ({ part, noMapBack }: UncompiledChange, item: string): boolean =>
  noMapBack === undefined && part.kind === 'text' && part.item === item;

/**
 * A change set whose changes name each point whose level the compiled file can't show. An item's first
 * change to its text names those of the item.
 *
 * @param set - The change set.
 * @param model - The model that compiles the project.
 */
export async function withUnknownLevels(
  set: ChangeSet,
  { project, documents, format, settings }: ScrivenerModel,
): Promise<ChangeSet> {
  if (!settings.text.convertLists) {
    return set;
  }
  const roles = styleRoles(project);
  const written = levelWritten(project, format.markdown);
  const titles = indexBinder(project.binder);
  const named = new Map<UncompiledChange, string[]>();
  for (const { item, file, text } of set.items) {
    const changes = set.files.find((each) => each.file === file)?.changes;
    const change = changes?.find((each) => isTextOf(each, item));
    if (text === undefined || change === undefined) {
      continue;
    }
    const [before, after] = [await documents.promises.text(item), text.document].map((document) =>
      readParagraphs(project, document),
    );
    const unknown = unknownLevels(before!, after!, roles, written);
    if (unknown.length > 0) {
      const title = titles.byId.get(item)?.title ?? '';
      named.set(
        change,
        unknown.map((each) => unknownLevelLine(title, each)),
      );
    }
  }
  const files = set.files.map((each) => ({
    ...each,
    changes: each.changes.map((change) => {
      const lines = named.get(change);
      return lines ? { ...change, otherwise: [...(change.otherwise ?? []), ...lines] } : change;
    }),
  }));
  return named.size === 0 ? set : { ...set, files };
}
