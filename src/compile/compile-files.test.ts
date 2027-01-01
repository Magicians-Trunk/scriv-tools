import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { separatedBy } from '../../test/separator-text.ts';
import type { CompileWarning } from './compile-contents.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { prepareCompile, writeCompile } from './compile.ts';
import { caseClashes, caseClashReason } from './case-clashes.ts';
import { compileFiles, writeSections } from './compile-files.ts';
import { filesAsWritten } from './files-as-written.ts';
import type { CompileFilesOptions } from './compile-files.ts';
import { readModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';
import {
  layouts,
  linkTo,
  LINKS,
  multiMarkdown,
  named,
  titled,
  updated,
  withTargetFile,
} from '../../test/compile-project.ts';
import { heldProject } from '../../test/held-fixture.ts';
import { converting } from '../../test/layout-text.ts';

const modelOf = async (items: ItemSpec[]) => readModel(await fixtureProject({ items }));

const noted = (word: string) => `${word}${footnote(`${word} note`)}`;

/** A project whose links convert, with headings to name. */
const linked = async (items: ItemSpec[], format = titled(false)) =>
  readModel(await fixtureProject({ items, compile: LINKS, format: multiMarkdown(format) }));

/** What file A, at `from`, writes for its link to B. */
async function linkFrom(from: string, target: ItemSpec, options?: CompileFilesOptions) {
  const model = await linked([named('A', from, `see ${linkTo('B', 'to b')}`), target]);
  return (await compileFiles(model, 'targetfile', options)).files[0]!.text;
}

/** Text sections with nothing of the layout's around them. */
function bare(format: Scrformat) {
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
}

/** The files of some items by their values, and the warnings. The second item is a folder. */
async function filesOf(between: string, values: (string | undefined)[], text = 'x') {
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const items = values.map((targetfile, at): ItemSpec => ({
    id: `I${at}`,
    title: `T${at}`,
    text,
    ...(at === 1 && text === 'x' ? { type: 'Folder' } : {}),
    ...(targetfile === undefined ? {} : { custom: { targetfile } }),
  }));
  const project = await fixtureProject({
    items,
    format: separatedBy(between),
    scrivx: withTargetFile,
  });
  const { files } = await compileFiles(await readModel(project), 'targetfile', { onWarning });
  return {
    files: Object.fromEntries(files.map((file) => [file.name, file.text])),
    warnings: onWarning.mock.calls.map(([{ message }]) => message),
  };
}

describe('a compile to many files', () => {
  const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename shot_1}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ffd8}}`;
  it('gives each file with its placeholders as the project has them', async () => {
    const model = await modelOf([
      named('A', 'a.md', 'Page <$n> of <$title>.'),
      named('B', 'docs/b.md', 'two'),
    ]);
    const texts = await filesAsWritten(model, 'targetfile');
    expect([...texts.keys()]).toEqual(['a.md', 'docs/b.md']);
    expect(texts.get('a.md')).toContain('Page <$n> of <$title>.');
    const [first, second] = (await compileFiles(model, 'targetfile')).files;
    expect(first!.text).toContain('Page 1 of A.');
    // The layout's own placeholders stay too.
    expect(second!.text).toContain('{file="docs/b.md"}');
    expect(texts.get('docs/b.md')).toBe(second!.text.replace('docs/b.md', '<$custom:TargetFile>'));
  });

  it('escapes no placeholder that it leaves for its value, and the text around it', async () => {
    const items = [named('A', 'a.md', 'a_b <$custom:x_y>')];
    const model = await readModel(await fixtureProject({ items, compile: converting }));
    const texts = await filesAsWritten(model, 'targetfile');
    expect(texts.get('a.md')).toContain(String.raw`a\_b <$custom:x_y>`);
  });

  it.each([
    ['names the file of the item', 'docs/a.md', '"Alpha" (A) of docs/a.md. No change'],
    ['names only the item, which goes in no file,', undefined, '"Alpha" (A). No change'],
  ])('%s that it stops in', async (_name, file, message) => {
    // An embedded picture of a kind that the compile refuses.
    const text = PICTURE.replace('jpegblip', 'emfblip');
    const item = { ...named('A', file, text), title: 'Alpha' };
    const model = await modelOf([item]);
    await expect(compileFiles(model, 'targetfile')).rejects.toThrow(message);
  });

  it('puts a referenced footnote and its image in the file of its place', async () => {
    const model = await readModel(
      await fixtureProject({
        items: [
          named('A', 'a.md', `See${footnote('[R]')} here.`),
          named('B', 'b.md', `Text${footnote(`[R] The note ${PICTURE}`)} b.`),
        ],
        compile: ({ projectSettings }) => void (projectSettings.options.removeFootnotes = false),
      }),
    );
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('See[^cf1] here.');
    expect(a!.text).toContain('[^cf1]: The note ![][shot_1]');
    expect(a!.text).toContain('[shot_1]: shot_1.jpg {width=2 height=2}');
    expect(a!.images.map(({ file }) => file)).toEqual(['shot_1.jpg']);
    expect(b!.text).toContain('Text b.');
    expect(b!.text).not.toContain('[^cf1]');
  });

  it('writes a file for each value, and says which items have none', async () => {
    const model = await modelOf([
      named('A', 'a.md', 'one'),
      named('B', 'docs/b.md', 'two'),
      named('C', undefined, 'three'),
    ]);
    const { files, unnamed } = await compileFiles(model, 'targetfile');
    expect(files.map(({ name }) => name)).toEqual(['a.md', 'docs/b.md']);
    expect(files[0]!.text).toContain('one');
    expect(files[0]!.text).not.toContain('two');
    expect(unnamed.map(({ id }) => id)).toEqual(['C']);
  });

  it('does not name an item with no file that writes nothing', async () => {
    const silent = { ...named('B', undefined, ''), title: '' };
    const items = [named('A', 'a.md', 'one'), silent];
    const model = await readModel(await fixtureProject({ items, format: bare }));
    expect((await compileFiles(model, 'targetfile')).unnamed).toEqual([]);
  });

  it('does not name an item with no file and no text of its own, whose layout writes its title', async () => {
    const folder = { ...named('B', undefined, ''), title: 'A folder' };
    const model = await modelOf([named('A', 'a.md', 'one'), folder]);
    expect((await compileFiles(model, 'targetfile')).unnamed).toEqual([]);
  });

  it('names an item with no file whose text is a placeholder alone', async () => {
    const model = await modelOf([named('A', 'a.md', 'one'), named('B', undefined, '<$wc>')]);
    const { unnamed } = await compileFiles(model, 'targetfile');
    expect(unnamed.map(({ id }) => id)).toEqual(['B']);
  });

  it('counts an empty value as none, and an item the compile leaves out as nothing', async () => {
    const left = { ...named('B', 'b.md', 'two'), include: false };
    const { files, unnamed } = await compileFiles(
      await modelOf([named('A', '', 'one'), left]),
      'targetfile',
    );
    expect(files).toEqual([]);
    expect(unnamed.map(({ id }) => id)).toEqual(['A']);
  });

  it('joins items that share a value, as one compile of those items does', async () => {
    const items = [named('A', 'same.md', 'one'), named('B', 'same.md', 'two')];
    const model = await modelOf(items);
    const [file] = (await compileFiles(model, 'targetfile')).files;
    expect(file!.items.map(({ id }) => id)).toEqual(['A', 'B']);
    const prepared = await prepareCompile(model);
    expect(file!.text).toBe(writeSections(prepared, prepared.sections).text);
  });

  describe('with placeholders in the separator', () => {
    it('fills in each one for the sections of its file', async () => {
      const values = ['a.md', 'b.md', 'a.md', 'b.md'];
      expect(await filesOf('[between <$title>]', values)).toMatchObject({
        files: { 'a.md': '# T0\n\nx\n[between T2]\n# T2\n\nx' },
        warnings: [],
      });
    });

    it('counts only the ones that a file writes', async () => {
      const values = ['a.md', undefined, undefined, 'a.md', 'b.md', 'b.md'];
      expect((await filesOf('* <$n> *', values)).files).toEqual({
        'a.md': '# T0\n\nx\n* 1 *\n# T3\n\nx',
        'b.md': '# T4\n\nx\n* 2 *\n# T5\n\nx',
      });
    });

    it('lets a counter of the text go on across the files', async () => {
      expect((await filesOf('* <$n> *', ['a.md', 'b.md', 'a.md'], '<$n>')).files).toEqual({
        'a.md': '# T0\n\n1\n* 3 *\n# T2\n\n4',
        'b.md': '# T1\n\n2',
      });
    });
  });

  it('gives a file only the images it refers to, with their bytes', async () => {
    const model = await modelOf([named('A', 'a.md', `one ${PICTURE}`), named('B', 'b.md', 'two')]);
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.images.map(({ file }) => file)).toEqual(['shot_1.jpg']);
    expect(a!.images[0]!.bytes).toEqual(Uint8Array.of(0xff, 0xd8));
    expect(a!.text).toContain('[shot_1]: shot_1.jpg {width=2 height=2}');
    expect(b!.images).toEqual([]);
    expect(b!.text).not.toContain('shot_1');
  });

  it('ends a file in a line break after the address of its last image, as one file has none', async () => {
    const plain = await modelOf([named('A', 'a.md', `one ${PICTURE}`)]);
    const model = { ...plain, format: { ...plain.format, paragraphSpacing: true } };
    const address = '[shot_1]: shot_1.jpg {width=2 height=2}';
    const [file] = (await compileFiles(model, 'targetfile')).files;
    expect(file!.text.endsWith(`${address}\n`)).toBe(true);
    const one = writeCompile(await prepareCompile(model));
    expect(one.endsWith(address)).toBe(true);
  });

  it.each([
    ['a.md', 'b.md', 'b.md'],
    ['guides/setup.md', 'guides/api.md', 'api.md'],
    ['guides/setup.md', 'reference/api.md', '../reference/api.md'],
    ['a.md', 'reference/deep/api.md', 'reference/deep/api.md'],
    ['guides/deep/setup.md', 'guides/api.md', '../api.md'],
    ['a.md', 'my notes (old)/#1.md', 'my%20notes%20%28old%29/%231.md'],
    ['a.md', '@scope/a&b é.md', '@scope/a%26b%20%C3%A9.md'],
  ])('links from %s to a section in %s, from its own folder', async (from, to, href) => {
    expect(await linkFrom(from, named('B', to, 'two'))).toContain(`see [to b](${href})`);
  });

  it('puts an item whose value is no .md file in that folder, named after its title', async () => {
    const model = await linked([
      named('A', 'docs', `see ${linkTo('B', 'to b')}`),
      named('B', 'x', 'two'),
      { ...named('C', 'docs', 'three'), title: 'number.7 Lanterns' },
      { ...named('D', 'docs/', 'four'), title: '!' },
      { ...named('E', 'docs/', 'five'), title: ' ' },
    ]);
    const { files } = await compileFiles(model, 'targetfile');
    expect(files.map(({ name }) => name)).toEqual([
      'docs/a.md',
      'x/b.md',
      'docs/number7-lanterns.md',
      'docs//untitled.md',
      'docs//five.md',
    ]);
    expect(files[0]!.text).toContain('see [to b](../x/b.md)');
  });

  it('takes a value that ends in .md as the file, in any letter case, as the project writes it', async () => {
    const model = await modelOf([
      named('A', 'docs/./A.MD', 'one'),
      named('B', String.raw`x\b.md`, 'two'),
    ]);
    const { files } = await compileFiles(model, 'targetfile');
    expect(files.map(({ name }) => name)).toEqual(['docs/./A.MD', String.raw`x\b.md`]);
  });

  it('links to a file with no heading for the section, whatever its layout writes', async () => {
    const untitled = { id: 'B', text: 'two', custom: { targetfile: 'b.md' } };
    expect(await linkFrom('a.md', untitled)).toContain('see [to b](b.md)');
  });

  it('keeps a link inside a file as the whole compile writes it', async () => {
    const to = linkTo('B', 'to b');
    const model = await linked([named('A', 'same.md', `see ${to}`), named('B', 'same.md', 'two')]);
    const [file] = (await compileFiles(model, 'targetfile')).files;
    expect(file!.text).toContain('see [to b][B]');
    const prepared = await prepareCompile(model);
    expect(file!.text).toBe(writeSections(prepared, prepared.sections).text);
  });

  it('labels a heading that repeats an earlier one, as the whole compile does', async () => {
    const again = { id: 'C', title: 'B', text: 'three', custom: { targetfile: 'b.md' } };
    const model = await linked([
      named('A', 'a.md', `see ${linkTo('C', 'B')}`),
      named('B', 'b.md', 'two'),
      { ...again, text: `three, see ${linkTo('C', 'B')}` },
    ]);
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('see [B](b.md)');
    expect(b!.text).toContain('# B [ref1]');
    expect(b!.text).toContain('three, see [B][ref1]');
  });

  it('leaves a link to an item the compile leaves out as plain text', async () => {
    const left = { ...named('B', 'b.md', 'two'), include: false };
    expect(await linkFrom('a.md', left)).toContain('see to b');
  });

  it('leaves a link to an item with no value as plain text', async () => {
    expect(await linkFrom('a.md', named('B', undefined, 'two'))).toContain('see to b');
  });

  it('leaves a link to a value whose file is not written as plain text', async () => {
    const options = { writes: (name: string) => name === 'a.md' };
    expect(await linkFrom('a.md', named('B', 'b.md', 'two'), options)).toContain('see to b');
  });

  it('updates a title in a link across files, as it does inside one', async () => {
    const items = [named('A', 'a.md', `see ${linkTo('B', 'B')}`), named('B', 'b.md', 'two')];
    const chapters = updated((format) => {
      titled(false)(format);
      layouts(format).textSection.titles = { prefix: { text: 'Ch ' } };
    });
    const [a] = (await compileFiles(await linked(items, chapters), 'targetfile')).files;
    expect(a!.text).toContain('see [Ch B](b.md)');
  });

  it('writes a link as plain text when the compile does not convert links', async () => {
    const to = linkTo('B', 'to b');
    const model = await modelOf([named('A', 'a.md', `see ${to}`), named('B', 'b.md', 'two')]);
    expect((await compileFiles(model, 'targetfile')).files[0]!.text).toContain('see to b');
  });

  it('writes a file for an item with no text', async () => {
    const items = [{ id: 'A', custom: { targetfile: 'a.md' } }];
    const project = await fixtureProject({ items, format: bare });
    const { files, unnamed } = await compileFiles(await readModel(project), 'targetfile');
    expect(files.map(({ name, text }) => [name, text])).toEqual([['a.md', '']]);
    expect(unnamed).toEqual([]);
  });

  it('counts the labels of the footnotes from 1 in each file, and through a compile to one file', async () => {
    const items = [
      named('A', 'a.md', noted('one')),
      named('B', 'b.md', noted('two')),
      named('C', 'b.md', noted('three')),
    ];
    const model = await readModel(
      await fixtureProject({
        items,
        compile: ({ projectSettings }) => {
          delete projectSettings.options.removeFootnotes;
        },
      }),
    );
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('[^cf1]: one note');
    expect(a!.text).not.toContain('two note');
    for (const words of ['two[^cf1]', '[^cf1]: two note', 'three[^cf2]', '[^cf2]: three note']) {
      expect(b!.text).toContain(words);
    }
    const whole = writeCompile(await prepareCompile(model));
    expect(whole).toContain('three[^cf3]');
    expect(whole).toContain('[^cf3]: three note');
  });

  it('writes every section as the whole compile does, on the outstanding fixture', async () => {
    const fixtures = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');
    const now = new Date(2026, 9, 31, 12);
    const model = await readModel(await heldProject(path.join(fixtures, 'outstanding.scriv')));
    const prepared = await prepareCompile(model, { now });
    const whole = writeCompile(prepared);
    const all = writeSections(prepared, prepared.sections).text;
    expect(whole.endsWith(all)).toBe(true);
  });

  it('puts each front and back matter item in the file its own value names', async () => {
    const project = await fixtureProject({
      items: [named('A', 'a.md', 'one')],
      topLevel: [
        { id: 'FM', type: 'Folder', title: 'FM', children: [named('F', 'a.md', 'front')] },
        {
          id: 'BM',
          type: 'Folder',
          title: 'BM',
          children: [named('B', 'b.md', 'two'), named('C', 'a.md', 'three'), named('D', '', 'x')],
        },
      ],
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'FM' },
          defaultBack: { add: true, folderId: 'BM' },
        };
      },
    });
    const { files, unnamed } = await compileFiles(await readModel(project), 'targetfile');
    expect(files.map(({ name, items }) => [name, items.map(({ id }) => id)])).toEqual([
      ['a.md', ['F', 'A', 'C']],
      ['b.md', ['B']],
    ]);
    expect(unnamed.map(({ id }) => id)).toEqual(['D']);
  });

  it('names the files whose names differ only by letter case, with the items each holds', async () => {
    const model = await modelOf([
      named('A', 'a.md', 'one'),
      named('B', 'A.md', 'two'),
      named('C', 'a.md', 'three'),
      named('D', 'b.md', 'four'),
      named('E', 'B.MD', 'five'),
      named('F', 'c.md', 'six'),
    ]);
    const clashes = caseClashes((await compileFiles(model, 'targetfile')).files);
    expect(clashes.map((group) => group.map(({ name }) => name))).toEqual([
      ['a.md', 'A.md'],
      ['b.md', 'B.MD'],
    ]);
    expect(await caseClashReason(clashes, model.documents.promises)).toBe(
      'scriv-tools writes nothing while file names differ only by letter case or by the form of an accented letter, because a disk can take them for one file: "a.md" (A, C) and "A.md" (B); "b.md" (D) and "B.MD" (E).',
    );
  });

  it('names the files whose names differ only by the form of a letter, as macOS takes them for one', async () => {
    const model = await modelOf([
      named('A', 'caf\u00e9.md', 'one'),
      named('B', 'cafe\u0301.md', 'two'),
      named('C', 'stra\u00dfe.md', 'three'),
      named('D', 'STRASSE.md', 'four'),
      named('E', 'cafe.md', 'five'),
    ]);
    const clashes = caseClashes((await compileFiles(model, 'targetfile')).files);
    expect(clashes.map((group) => group.map(({ items }) => items[0]!.id))).toEqual([
      ['A', 'B'],
      ['C', 'D'],
    ]);
  });

  it('names the files whose folders differ only by letter case, once for each folder', async () => {
    const model = await modelOf([
      named('A', 'Docs/a.md', 'one'),
      named('B', 'docs/b.md', 'two'),
      named('C', 'docs/Guide/c.md', 'three'),
      named('D', 'Docs/guide/d.md', 'four'),
      named('E', 'docs/Guide/e.md', 'five'),
      named('F', 'other/Docs/f.md', 'six'),
      named('G', 'docs.md', 'seven'),
    ]);
    const clashes = caseClashes((await compileFiles(model, 'targetfile')).files);
    expect(clashes.map((group) => group.map(({ name }) => name))).toEqual([
      ['Docs/a.md', 'docs/b.md'],
      ['docs/Guide/c.md', 'Docs/guide/d.md'],
    ]);
    expect(await caseClashReason(clashes, model.documents.promises)).toBe(
      'scriv-tools writes nothing while file names differ only by letter case or by the form of an accented letter, because a disk can take them for one file: "Docs/a.md" (A) and "docs/b.md" (B); "docs/Guide/c.md" (C) and "Docs/guide/d.md" (D).',
    );
  });
});
