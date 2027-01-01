import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { named } from '../../test/compile-project.ts';
import { compileModel } from './compile.ts';
import { compileFiles, markedFiles } from './compile-files.ts';
import { filePieces } from './file-pieces.ts';
import { readModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';

/** A Document suffix that starts with its own line break, as the format holds it. */
const SUFFIX = '\nThe End';

/** The format with `SUFFIX` as its Document suffix, in its Text Layout settings. */
const ended = (format: Scrformat) =>
  void (format.pageLayout = { ...format.pageLayout, documentSuffix: SUFFIX });

/** A project of these items, which keeps its footnotes, with the Document suffix or without it. */
const modelOf = async (items: ItemSpec[], suffix = true) =>
  readModel(
    await fixtureProject({
      items,
      compile: ({ projectSettings }) => {
        delete projectSettings.options.removeFootnotes;
      },
      ...(suffix ? { format: ended } : {}),
    }),
  );

/** Two files, in compile order: `b.md` first, then `a.md`. */
const TWO_FILES = [named('B', 'b.md', 'two'), named('A', 'a.md', 'one')];

describe('the Document suffix', () => {
  it('follows the last character of a compile to one file, after its footnotes', async () => {
    const items = [named('A', undefined, `one${footnote('a note')}`)];
    const plain = await compileModel(await modelOf(items, false));
    expect(plain).toMatch(/a note$/);
    expect(await compileModel(await modelOf(items))).toBe(`${plain}${SUFFIX}`);
  });

  it('ends every file of a compile to many files by default', async () => {
    const plain = (await compileFiles(await modelOf(TWO_FILES, false), 'targetfile')).files;
    const { files } = await compileFiles(await modelOf(TWO_FILES), 'targetfile');
    expect(files.map(({ text }) => text)).toEqual(plain.map(({ text }) => `${text}${SUFFIX}`));
    const every = await compileFiles(await modelOf(TWO_FILES), 'targetfile', {
      suffixFiles: 'every',
    });
    expect(every.files).toEqual(files);
  });

  it('ends a file with no line break of the compile before it', async () => {
    const items = [named('A', 'a.md', `one${footnote('a note')}`)];
    const spacedOut = async (suffix: boolean) => {
      const model = await modelOf(items, suffix);
      const format = { ...model.format, paragraphSpacing: true };
      return (await compileFiles({ ...model, format }, 'targetfile')).files[0]!.text;
    };
    expect(await spacedOut(false)).toMatch(/a note\n$/);
    expect(await spacedOut(true)).toMatch(/a note\nThe End$/);
  });

  it('ends only the last file in compile order when told to', async () => {
    const plain = (await compileFiles(await modelOf(TWO_FILES, false), 'targetfile')).files;
    const { files } = await compileFiles(await modelOf(TWO_FILES), 'targetfile', {
      suffixFiles: 'last',
    });
    expect(files.map(({ name }) => name)).toEqual(['b.md', 'a.md']);
    expect(files[0]!.text).toBe(plain[0]!.text);
    expect(files[1]!.text).toBe(`${plain[1]!.text}${SUFFIX}`);
  });

  it('ends the last file that the compile writes, when it cannot write the last one named', async () => {
    const plain = (await compileFiles(await modelOf(TWO_FILES, false), 'targetfile')).files;
    const { files } = await compileFiles(await modelOf(TWO_FILES), 'targetfile', {
      suffixFiles: 'last',
      writes: (name) => name !== 'a.md',
    });
    expect(files.map(({ name }) => name)).toEqual(['b.md', 'a.md']);
    expect(files[0]!.text).toBe(`${plain[0]!.text}${SUFFIX}`);
    expect(files[1]!.text).toBe(plain[1]!.text);
  });

  it('fills in its placeholders, and runs the replacements of the project, then of the format', async () => {
    const model = await readModel(
      await fixtureProject({
        items: TWO_FILES,
        format: (format: Scrformat) =>
          void (format.pageLayout = {
            ...format.pageLayout,
            documentSuffix: '\nEnd of <$projecttitle>, filed by the night clerk.',
          }),
      }),
    );
    model.settings.projectTitle = 'Notes';
    model.settings.replacements = [{ replace: 'night', with: 'day' }];
    model.format.replacements = [{ replace: 'day clerk', with: 'day porter' }];
    const filled = '\nEnd of Notes, filed by the day porter.';
    expect((await compileModel(model)).endsWith(filled)).toBe(true);
    const { files } = await compileFiles(model, 'targetfile');
    expect(files.map(({ text }) => text.endsWith(filled))).toEqual([true, true]);
  });

  it('belongs to no item of the files it ends', async () => {
    const model = await modelOf(TWO_FILES);
    const marked = (await markedFiles(model, 'targetfile')).map(({ marked: text }) => text);
    expect(marked.map(({ text }) => text.endsWith(SUFFIX))).toEqual([true, true]);
    const { pieces } = await filePieces(model, 'targetfile');
    expect([...pieces.values()].flat().join('')).not.toContain('The End');
  });
});
