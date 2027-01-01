/** The warnings of a compile to many files about documents that share a file with no word of it. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync, flatten } from '../project/project.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { CompiledFile } from './compile-files.ts';
import { namesFile } from './file-paths.ts';

const listed = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Names each file that documents share since a title gives its name, once, with those documents. A file
 * that each of its documents names by its path is shared on purpose. So is one that a document under
 * another names by its path, where the title of the other gives it.
 *
 * @param files - The files, as `compileFiles` writes them.
 * @param field - The ID of the custom field that names each document's file.
 * @param model - The project that the compile reads.
 */
export async function sharedFileWarnings(
  files: readonly Pick<CompiledFile, 'name' | 'items'>[],
  field: string,
  { project, documents }: Pick<ScrivenerModel, 'project' | 'documents'>,
): Promise<CompileWarning[]> {
  const { title: fieldTitle } = project.customFields.find(({ id }) => id === field)!;
  const byTitle = (item: BinderItem) => !namesFile(item.metadata!.custom[field]!);
  const warnings: CompileWarning[] = [];
  for (const { name, items } of files) {
    const under = new Set(
      items.filter(byTitle).flatMap(({ children }) => flatten(children).map(({ id }) => id)),
    );
    const sharing = items.filter((item) => byTitle(item) || !under.has(item.id));
    const last = sharing.findLast(byTitle);
    if (last === undefined || sharing.length === 1) {
      continue;
    }
    const titles: string[] = [];
    for (const item of sharing) {
      titles.push(`"${await adaptiveTitleAsync(item, documents.promises)}"`);
    }
    warnings.push({
      item: last.id,
      message: `The compile writes ${listed.format(titles)} to one file, "${name}", because a title gives that name. To keep them together, put that path in the ${fieldTitle} field of each. Else, change a title or a path.`,
    });
  }
  return warnings;
}
