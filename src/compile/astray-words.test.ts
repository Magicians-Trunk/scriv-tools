import { describe, expect, it } from 'vite-plus/test';
import { modelOf, put, ROOT } from '../../test/ingested-folder.ts';
import { typed } from '../../test/typed-sections.ts';
import { plainDocument } from '../document/document.ts';
import { FileCompiles } from '../markdown/file-compiles.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { readTextAsync } from '../project/files.ts';
import { astrayParts } from './astray-words.ts';
import { reasonText } from './reason-text.ts';
import { uncompile } from './uncompile.ts';

/** The compile of the file, by an item for each of its marks. */
const marked = (model: ScrivenerModel) => new FileCompiles(model, 'targetfile').marked('a.md');

/** Takes the Trash folder out of a project. */
function withoutTrash({ project }: ScrivenerModel): void {
  project.binder = project.binder.filter(({ type }) => type !== 'TrashFolder');
}

/** The words that the check holds out, where the first item takes `text` from a file with an edit in it. */
async function astray(text?: string, change?: (model: ScrivenerModel) => void) {
  const project = await typed(['Alpha begins. The boat left.', 'Beta ends.']);
  const now = 'Alpha begins. The boat left early.  \nBeta ends.';
  await put(project, { 'a.md': now });
  const model = await modelOf(project, 'GitHub');
  change?.(model);
  const set = await uncompile({
    committed: model,
    project: model,
    output: ROOT,
    read: (file) => readTextAsync(project.files.promises, file),
  });
  const [item] = set.items;
  if (text !== undefined) {
    item!.text = { document: plainDocument(text), conflicts: [] };
  }
  const was = await marked(model);
  const held = await astrayParts(set, model, model, async (after) => [
    { file: item!.file, was, text: now, before: was, after: await marked(after) },
  ]);
  return [...held.values()].flat();
}

describe('the words that an item gets', () => {
  it('are those of its own lines in the file', async () => {
    expect(await astray()).toEqual([]);
  });

  it.each([
    ['lacks a word that its lines have', 'Alpha begins. boat left early.', ['The']],
    ['has words of another item', 'Alpha begins. The boat left early. Beta', ['Beta']],
  ])('stay out where it %s', async (_, text, words) => {
    const held = await astray(text);
    expect(held).toEqual([{ reason: 'words-astray', words }]);
    expect(reasonText(held[0]!)).toBe(
      `With this change, these words would not go where the file has them: ${words.join(', ')}. To take the change in, make it in the item in the project.`,
    );
  });

  it('go in no project that has no Trash folder, so the check reads none', async () => {
    expect(await astray('Alpha.', withoutTrash)).toEqual([]);
  });
});
