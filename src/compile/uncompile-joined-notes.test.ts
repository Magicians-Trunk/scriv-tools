import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { named, withTargetFile } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readModel } from '../project/model.ts';
import { compileFiles } from './compile-files.ts';
import { TARGET_FILE_FIELD } from './target-file.ts';
import { uncompile } from './uncompile.ts';

/** A project that keeps its footnotes, with one whose text is in the item B. */
const read = async (b: ItemSpec) =>
  await readModel(
    await fixtureProject({
      format: bareSections,
      scrivx: withTargetFile,
      compile: ({ projectSettings }) => void (projectSettings.options.removeFootnotes = false),
      items: [named('A', 'a.md', `See${footnote('[R]')} here.`), b],
    }),
  );

describe('a joined footnote in a compile to many files', () => {
  it.each([
    ['another file', 'b.md'],
    ['no file', undefined],
  ])('takes a change to its definition to the item of its text, in %s', async (_, file) => {
    const item = named('B', file, `Text${footnote('[R] The note.')} b.`);
    const [committed, project] = [await read(item), await read(item)];
    const { files } = await compileFiles(committed, TARGET_FILE_FIELD);
    const texts = new Map(files.map(({ name, text }) => [`docs/${name}`, text]));
    texts.set('docs/a.md', texts.get('docs/a.md')!.replace('The note', 'A note'));
    const { items } = await uncompile({
      committed,
      project,
      output: 'docs',
      read: async (name) => texts.get(name),
    });
    expect(items.map((back) => back.item)).toEqual(['B']);
    const [paragraph] = readParagraphs(project.project, items[0]!.text!.document);
    expect(paragraph!.text.map(({ text }) => text).join('')).toBe('Text[R] A note. b.');
  });
});
