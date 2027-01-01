import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import { readDocumentText } from '../document/document.ts';
import type { DocumentReads } from '../document/document.ts';
import { compileInput, readModel } from './model.ts';

/** Documents whose every read gives a new document, and counts. */
function countedDocuments() {
  const textRead = vi.fn<DocumentReads['text']>(async (id) => readDocumentText(id));
  const synopsisRead = vi.fn<DocumentReads['synopsis']>(async () => '');
  return { promises: { text: textRead, synopsis: synopsisRead }, textRead, synopsisRead };
}

/** The documents as one compile reads them, with the reads behind them. */
async function compiledDocuments() {
  const counted = countedDocuments();
  const model = await readModel(await fixtureProject({ items: [] }));
  const { documents } = compileInput({
    ...model,
    documents: { ...model.documents, promises: counted.promises },
  });
  return { ...counted, documents };
}

describe('the documents of one compile', () => {
  it('gives two calls at one time the same document, from one read', async () => {
    const { documents, textRead } = await compiledDocuments();
    const [one, other] = await Promise.all([
      documents.promises.text('A'),
      documents.promises.text('A', 'content'),
    ]);
    expect(one).toBe(other);
    expect(await documents.promises.text('A')).toBe(one);
    expect(textRead).toHaveBeenCalledTimes(1);
  });

  it("reads an item's text and its notes apart", async () => {
    const { documents, textRead } = await compiledDocuments();
    const text = await documents.promises.text('A');
    expect(await documents.promises.text('A', 'notes')).not.toBe(text);
    expect(textRead.mock.calls).toEqual([
      ['A', 'content'],
      ['A', 'notes'],
    ]);
  });

  it('reads an empty synopsis once', async () => {
    const { documents, synopsisRead } = await compiledDocuments();
    expect(await documents.promises.synopsis('A')).toBe('');
    expect(await documents.promises.synopsis('A')).toBe('');
    expect(synopsisRead).toHaveBeenCalledTimes(1);
  });

  it('keeps no read that fails, so the next call reads again', async () => {
    const { documents, textRead } = await compiledDocuments();
    textRead.mockRejectedValueOnce(new Error('EACCES'));
    await expect(documents.promises.text('A')).rejects.toThrow('EACCES');
    expect((await documents.promises.text('A')).source).toBe('A');
    expect(textRead).toHaveBeenCalledTimes(2);
  });
});

describe('the model of a project', () => {
  it('reads the project at a path from the files that it is given', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'One', text: 'one' }] });
    const { project } = await readModel(dir, undefined, undefined, files.promises);
    expect(project.dir).toBe(dir);
    expect(project.binder.flatMap(({ children }) => children.map(({ title }) => title))).toContain(
      'One',
    );
  });
});
