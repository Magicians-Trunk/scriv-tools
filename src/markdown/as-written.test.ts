import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { readModel } from '../project/model.ts';
import { isAsWritten } from './as-written.ts';

/** The model of a project with one item, whose text is `one`, and the item. */
async function oneItem() {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text: 'one' }],
  });
  const model = await readModel(await openInMemory(dir, files));
  return { model, item: flatten(model.project.binder).find(({ id }) => id === 'A')! };
}

describe('whether a file is the text of its item as the compile writes it', () => {
  it('goes by all of the text but the line breaks at its end', async () => {
    const { model, item } = await oneItem();
    const isWritten = (text: string) => isAsWritten(async () => model, item, text);
    expect(await isWritten('one')).toBe(true);
    expect(await isWritten('one\n')).toBe(true);
    expect(await isWritten('one more\n')).toBe(false);
  });

  it('is no where the compile stops', async () => {
    const { model, item } = await oneItem();
    const media = { ...item, type: 'Image' as const };
    expect(await isAsWritten(async () => model, media, 'one')).toBe(false);
  });

  it('passes on a read that fails', async () => {
    const { model, item } = await oneItem();
    const failed = new Error('The disk went away.');
    const documents = {
      ...model.documents,
      promises: { ...model.documents.promises, text: () => Promise.reject(failed) },
    };
    const broken = async () => ({ ...model, documents });
    await expect(isAsWritten(broken, item, 'one')).rejects.toThrow(failed);
  });
});
