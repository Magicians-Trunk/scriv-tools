/** The warnings of a compile to many files about the documents that no file holds. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { adaptiveTitleAsync } from '../project/project.ts';
import type { CompileWarning } from './compile-contents.ts';

/**
 * Names each document that the compile takes and writes to no file, since its field is empty, with the
 * way to give it a file.
 *
 * @param unnamed - The documents, as `compileFiles` gives them.
 * @param field - The title of the custom field that names each document's file.
 * @param documents - The project's documents, which give the title of one that has none in the binder.
 */
export async function noFileWarnings(
  unnamed: readonly BinderItem[],
  field: string,
  documents: DocumentReads,
): Promise<CompileWarning[]> {
  const warnings: CompileWarning[] = [];
  for (const item of unnamed) {
    const title = await adaptiveTitleAsync(item, documents);
    warnings.push({
      item: item.id,
      message: `The compile writes "${title}" to no file, because its ${field} field is empty. Give that field a path, or clear the document's Include in Compile box.`,
    });
  }
  return warnings;
}
