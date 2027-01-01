/** Rebased edits are made on ours: this holds them to it when the document will not take them. */
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { mergeDocument } from './document-merge.ts';
import { projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { mergeProjects } from './project-merge.ts';

/** What the next `makeEdits` will throw. A plain function: a `vi.fn` that throws fails the test. */
const refusal = vi.hoisted((): { error?: Error } => ({}));

vi.mock('../edit/document-edits.ts', async (original) => {
  const actual = await original<typeof import('../edit/document-edits.ts')>();
  return {
    ...actual,
    makeEdits: async (...args: Parameters<typeof actual.makeEdits>) => {
      if (refusal.error) {
        throw refusal.error;
      }
      await actual.makeEdits(...args);
    },
  };
});

async function merged() {
  const items = ['one words', 'two words', 'one more'].map((text, at) => {
    const id = 'ABC'[at]!;
    return { id, title: id, text };
  });
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((id) => documents.promises.text(id)));
  return { ours: b!, result: async () => await mergeDocument(project, a!, b!, c!) };
}

async function version(text: string) {
  const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }] });
  return { project, documents: projectDocuments(project.dir, project.files) };
}

describe('a merge the document will not take', () => {
  afterEach(() => {
    delete refusal.error;
  });

  it('says why, and stays as ours has it', async () => {
    const { ours, result } = await merged();
    refusal.error = new EditError('It will not go.');
    const { document, refused } = await result();
    expect(refused).toBe('It will not go.');
    expect(document.source).toBe(ours.source);
  });

  it('lets through what is no refusal', async () => {
    const { result } = await merged();
    refusal.error = new RangeError('A fault here.');
    await expect(result()).rejects.toThrow('A fault here.');
  });

  it('says so for the document, in a merge of projects', async () => {
    const [base, ours, theirs] = await Promise.all(
      ['words here', 'ours here', 'words theirs'].map(version),
    );
    refusal.error = new EditError('It will not go.');
    expect((await mergeProjects(base!, ours!, theirs!)).conflicts).toMatchObject([
      { kind: 'refused', item: 'A', part: 'content', reason: 'It will not go.' },
    ]);
  });
});
