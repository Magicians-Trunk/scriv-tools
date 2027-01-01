/** The files that a compile gives to documents, by their titles, and those that two share unasked. */
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { named, withTargetFile } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileFiles } from './compile-files.ts';

/** The names of the files that some items go in, and the warnings of the compile. */
async function compiled(items: ItemSpec[]) {
  const project = await fixtureProject({ items, scrivx: withTargetFile });
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const { files } = await compileFiles(await readModel(project), 'targetfile', { onWarning });
  return { names: files.map(({ name }) => name), warnings: onWarning.mock.calls.flat() };
}

/** An item with a title and a file, or a folder where its title names the file. */
const titled = (id: string, title: string, file: string, children: ItemSpec[] = []) => ({
  ...named(id, file, 'words'),
  title,
  children,
});

describe('the file that a title names in a folder', () => {
  it.each([
    ['日本語の手引き', 'docs/日本語の手引き.md'],
    ['Café Über', 'docs/café-über.md'],
    // A letter and its accent as two characters give the name that one character gives.
    ['Cafe\u0301', 'docs/café.md'],
    ['हिन्दी', 'docs/हिन्दी.md'],
    ["What's New, in 2.0?", 'docs/whats-new-in-20.md'],
    ['🎩', 'docs/untitled.md'],
  ])('keeps the letters and digits of %s', async (title, file) => {
    expect((await compiled([titled('A', title, 'docs')])).names).toEqual([file]);
  });
});

describe('a file that documents share with no word of it', () => {
  it('is named once, with each document that goes in it', async () => {
    const { names, warnings } = await compiled([
      titled('A', 'Guide', 'docs/guide.md'),
      titled('B', 'Guide', 'docs'),
      titled('C', 'guide!', 'docs'),
      titled('D', 'Other', 'docs'),
    ]);
    expect(names).toEqual(['docs/guide.md', 'docs/other.md']);
    expect(warnings).toEqual([
      {
        item: 'C',
        message:
          'The compile writes "Guide", "Guide", and "guide!" to one file, "docs/guide.md", because a title gives that name. To keep them together, put that path in the TargetFile field of each. Else, change a title or a path.',
      },
    ]);
  });

  it('is no warning where each names the file, or where a section names the file of its page', async () => {
    const { warnings } = await compiled([
      titled('A', 'One', 'docs/a.md'),
      titled('B', 'Two', 'docs/a.md'),
      titled('C', 'Guide', 'docs', [titled('D', 'Part', 'docs/guide.md')]),
    ]);
    expect(warnings).toEqual([]);
  });

  it('is a warning where a document and one under it both take the name by a title', async () => {
    const { warnings } = await compiled([
      titled('C', 'Guide', 'docs', [titled('D', 'Guide', 'docs')]),
    ]);
    expect(warnings.map(({ item }) => item)).toEqual(['D']);
  });
});
