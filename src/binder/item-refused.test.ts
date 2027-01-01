import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { ItemRefusedError, titled } from './item-refused.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';

const WHY = 'is in the Trash already.';

/** A project in memory whose one item has text and no title, and the refusal of that item. */
async function refusing() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'WORDS', text: 'First words' }] });
  const project = await openInMemory(dir, files);
  const refusal = new ItemRefusedError(findItem(indexBinder(project.binder), 'WORDS'), WHY);
  const refuse = () => {
    throw refusal;
  };
  return { project, refusal, refuse };
}

describe('titled', () => {
  it('names the item by the title that the binder shows', async () => {
    const { project, refuse } = await refusing();
    await expect(titled(project, refuse)).rejects.toThrow(`"First words" ${WHY}`);
  });

  it("gives the refusal itself when it cannot read the item's document", async () => {
    const { project, refusal, refuse } = await refusing();
    vi.spyOn(project.files.promises, 'readFile').mockRejectedValue(new Error('The disk failed.'));
    await expect(titled(project, refuse)).rejects.toBe(refusal);
  });
});
