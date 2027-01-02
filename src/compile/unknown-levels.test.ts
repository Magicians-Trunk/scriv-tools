import { expect, it } from 'vite-plus/test';
import { modelOf, put, ROOT } from '../../test/ingested-folder.ts';
import { FLAT, older } from '../../test/older-list.ts';
import { readTextAsync } from '../project/files.ts';
import { indexBinder } from '../project/project.ts';
import { uncompile } from './uncompile.ts';
import { withUnknownLevels } from './unknown-levels.ts';

/** The change set of a file with a new point in a list that hides a level, and the project's model. */
async function withNewPoint() {
  const { project, item } = await older();
  await put(project, { 'a.md': FLAT.replace('* two', '* two\n* new') });
  const [committed, model] = [await modelOf(project, 'GitHub'), await modelOf(project, 'GitHub')];
  const read = (file: string) => readTextAsync(project.files.promises, file);
  const set = await uncompile({ committed, project: model, output: ROOT, read });
  return { set, model, item };
}

it('names a point after what its change says already, also in an item with no title', async () => {
  const { set, model, item } = await withNewPoint();
  delete indexBinder(model.project.binder).byId.get(item)!.title;
  const again = await withUnknownLevels(set, model);
  expect(again.files[0]!.changes.flatMap(({ otherwise = [] }) => otherwise)).toEqual([
    expect.stringContaining('the point "new" in the item "a"'),
    expect.stringContaining('the point "new" in the item ""'),
  ]);
});

it('names none where the compile writes no list as Markdown', async () => {
  const { set, model } = await withNewPoint();
  const text = { ...model.settings.text, convertLists: false };
  const settings = { ...model.settings, text };
  expect(await withUnknownLevels(set, { ...model, settings })).toBe(set);
});
