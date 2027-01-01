import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { compileModel } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { openInMemory } from '../project/project.ts';
import {
  compiledChange,
  compiledPieces,
  compiledText,
  itemCompiles,
  sealOf,
} from './item-compile.ts';
import { readModel } from '../project/model.ts';
import { LINKS, linkTo, named } from '../../test/compile-project.ts';

/** The choices of a compile whose `<$toc>` lists pages. */
const PAGES = { contents: { list: 'Pages' } } as const;

const NOTE = 'one\\{\\\\Scrv_fn= a note \\\\end_Scrv_fn\\}';

/** A project whose compile writes footnotes. */
const withNotes = (items: FixtureOptions['items']) =>
  fixtureFiles({
    items,
    compile: ({ projectSettings }) => {
      delete projectSettings.options.removeFootnotes;
    },
  });

describe('item compiles', () => {
  it("cuts each item's text from the compile: its section, its footnotes and its metadata", async () => {
    const { dir, files } = withNotes([
      { id: 'M', title: 'Meta-data', text: 'Key: value' },
      { id: 'A', title: 'A', text: NOTE },
      { id: 'E', title: 'E', text: '' },
    ]);
    const compiles = await itemCompiles(await openInMemory(dir, files));
    const whole = await compileModel(await readModel(await openInMemory(dir, files)));
    expect(compiledText(compiles, 'M')).toMatchObject({ pieces: ['Key: value'] });
    const pieces = ['::: {file=""}\n\none[^cf1]\n\n:::', '[^cf1]: a note'];
    expect(compiledText(compiles, 'A')).toMatchObject({ pieces });
    for (const piece of pieces) {
      expect(whole).toContain(piece);
    }
    expect(compiledText(compiles, 'E')).toMatchObject({ pieces: ['::: {file=""}\n\n\n\n:::'] });
  });

  it("takes each item's text from its file, in a project with a TargetFile field", async () => {
    const { dir, files } = fixtureFiles({
      items: [
        named('INDEX', 'README.md', '<$toc>'),
        named('A', 'a.md', 'one'),
        named('LOOSE', undefined, '<$toc>'),
      ],
    });
    const compiles = await itemCompiles(await openInMemory(dir, files), undefined, PAGES);
    expect(compiledText(compiles, 'INDEX')).toMatchObject({
      pieces: ['::: {file="README.md"}\n\n* [A](a.md)\n\n:::'],
    });
    expect(compiledText(compiles, 'A')).toMatchObject({
      pieces: ['::: {file="a.md"}\n\none\n\n:::'],
    });
    expect(compiledText(compiles, 'LOOSE')).toEqual({ kind: 'left out' });
  });

  it('writes only the files that hold the items asked for, each as the whole compile writes it', async () => {
    const { dir, files } = fixtureFiles({
      items: [
        named('INDEX', 'README.md', '<$toc>'),
        named('A', 'a.md', `see ${linkTo('B', 'B')} ${NOTE}`),
        named('B', 'b.md', 'two'),
        named('C', 'b.md', NOTE),
      ],
      compile: (settings) => {
        delete settings.projectSettings.options.removeFootnotes;
        LINKS(settings);
      },
    });
    const project = await openInMemory(dir, files);
    const whole = (await compiledPieces(await readModel(project), PAGES)).pieces;
    const ids = new Set(['A', 'INDEX']);
    const asked = (await compiledPieces(await readModel(project), PAGES, ids)).pieces;
    expect(await itemCompiles(project, undefined, PAGES, ids)).toEqual({ pieces: asked });
    expect(asked).toEqual(
      new Map([
        ['INDEX', whole.get('INDEX')],
        ['A', whole.get('A')],
      ]),
    );
    // The file before b.md is not written, and the footnotes of b.md count from 1.
    const ofB = (await compiledPieces(await readModel(project), PAGES, new Set(['B']))).pieces;
    expect(ofB).toEqual(
      new Map([
        ['B', whole.get('B')],
        ['C', whole.get('C')],
      ]),
    );
    expect(whole.get('C')).toEqual([expect.stringContaining('one[^cf1]'), '[^cf1]: a note']);
    // Each piece is what project compile writes to the item's file, byte for byte.
    const written = (await compileFiles(await readModel(project), 'targetfile', PAGES)).files;
    const fileOf = (id: string) =>
      written.find(({ items }) => items.some((item) => item.id === id))!.text;
    expect(fileOf('INDEX')).toBe(asked.get('INDEX')!.join('\n\n'));
    expect(fileOf('A')).toBe(asked.get('A')!.join('\n\n'));
    expect(fileOf('B')).toBe([...ofB.get('B')!, ...ofB.get('C')!].join('\n\n'));
  });

  it('gives each file whole, as the compile writes it, with where each item starts', async () => {
    const { dir, files: held } = withNotes([named('A', 'a.md', NOTE), named('B', 'a.md', NOTE)]);
    const model = await readModel(await openInMemory(dir, held));
    const { pieces, files } = await compiledPieces(model);
    const [file, ...others] = files;
    expect(others).toEqual([]);
    expect(file!.name).toBe('a.md');
    expect(file!.text).toBe((await compileFiles(model, 'targetfile')).files[0]!.text);
    // Each item has its section, and then its footnote.
    expect(file!.starts.map(({ item }) => item)).toEqual(['A', 'B', 'A', 'B']);
    const [ofA, ofB] = [pieces.get('A')!, pieces.get('B')!];
    for (const [at, piece] of [ofA[0]!, ofB[0]!, ofA[1]!, ofB[1]!].entries()) {
      expect(file!.text.startsWith(piece, file!.starts[at]!.start)).toBe(true);
    }
    const alone = (await compiledPieces(model, { field: undefined })).files;
    expect(alone).toEqual([{ text: await compileModel(model), starts: expect.any(Array) }]);
  });

  it('gives the images of each item, with a label where the text names one by it', async () => {
    const { dir, files } = fixtureFiles({
      items: [
        named('A', undefined, 'In place <$img:shot>'),
        named('B', undefined, 'With a size <$img:shot;w=10;h=10>'),
        {
          id: 'shot',
          title: 'shot',
          type: 'Other',
          include: false,
          file: { extension: 'png', content: 'shot' },
        },
      ],
    });
    const { images } = await compiledPieces(await readModel(await openInMemory(dir, files)));
    const shown = (id: string) => images.get(id)!.map(({ image, label }) => [image.file, label]);
    expect(shown('A')).toEqual([
      ['shot.png', undefined],
      ['shot.png', undefined],
    ]);
    expect(shown('B')).toEqual([['shot.png', 'shot']]);
  });

  it('compiles to one file in place of the TargetFile field, when the options give no field', async () => {
    const { dir, files } = fixtureFiles({
      items: [named('A', 'a.md', 'one'), named('C', undefined, 'three')],
    });
    const model = await readModel(await openInMemory(dir, files));
    expect((await compiledPieces(model)).unfiled).toEqual(new Set(['C']));
    const { pieces, unfiled } = await compiledPieces(model, { field: undefined });
    expect(unfiled.size).toBe(0);
    expect(pieces.get('C')).toEqual([expect.stringContaining('three')]);
  });

  it('keeps the list that fills <$toc> in its item, when <$toc> ends it and the format adds nothing', async () => {
    const { dir, files } = fixtureFiles({
      items: [named('INDEX', 'README.md', 'intro\\\n\\\n<$toc>'), named('A', 'a.md', 'one')],
      format: (format) => {
        const text = format.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
        delete text.prefix;
        delete text.suffix;
      },
    });
    const pieces = ['intro\n\n* [A](a.md)'];
    const compiles = await itemCompiles(await openInMemory(dir, files), undefined, PAGES);
    expect(compiledText(compiles, 'INDEX')).toMatchObject({ pieces });
    expect(
      (await compiledPieces(await readModel(await openInMemory(dir, files)), PAGES)).pieces.get(
        'INDEX',
      ),
    ).toEqual(pieces);
  });

  it('seals the pieces, and says when an item is left out or the compile stops', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'X', title: 'X', text: 'x', include: false }],
    });
    const compiles = { pieces: new Map([['A', ['a']]]) };
    expect(compiledText(compiles, 'A')).toEqual({
      kind: 'text',
      pieces: ['a'],
      seal: sealOf(['a']),
    });
    expect(compiledText(await itemCompiles(await openInMemory(dir, files)), 'X')).toEqual({
      kind: 'left out',
    });
    expect(compiledText({ stopped: 'why' }, 'A')).toEqual({ kind: 'stopped' });
    expect(sealOf(['a'])).not.toBe(sealOf(['a ']));
  });

  it('says what stops the compile, and throws anything else', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text: 'x' }] });
    expect(await itemCompiles(project, 'No Such Format')).toMatchObject({
      stopped: expect.stringContaining('No Such Format'),
    });
    Object.defineProperty(project, 'compileSettings', {
      get() {
        throw 'not an error';
      },
    });
    expect(await itemCompiles(project)).toEqual({ stopped: 'not an error' });
    const indented = await fixtureProject({
      items: [{ id: 'A', title: 'A', text: 'x' }],
      format: (format) => {
        format.transformations!.outlineIndent!.state = 'On';
      },
    });
    expect(await itemCompiles(indented)).toMatchObject({
      stopped: expect.stringContaining('Unsupported'),
    });
    const draftAsFront = await fixtureProject({
      items: [{ id: 'A', title: 'A', text: 'x' }],
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'DRAFT' },
        };
      },
    });
    expect(await itemCompiles(draftAsFront)).toEqual({
      stopped:
        'Unsupported: the Draft folder itself as front matter. Choose another folder as the front matter',
    });
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'x' }] });
    const rtf = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const held = [...files.all()].filter(([file]) => file !== rtf);
    const opened = await openInMemory(dir, memoryFiles(held, [rtf]));
    await expect(() => itemCompiles(opened)).rejects.toThrow(
      `scriv-tools did not read in the bytes of ${rtf}.`,
    );
  });

  it('says why compiled text cannot come back: none, or not as written', () => {
    expect(compiledChange(undefined)).toContain('no compiled text');
    expect(compiledChange({ kind: 'text', pieces: ['b'], seal: sealOf(['a']) })).toContain(
      'not as export wrote it',
    );
    expect(compiledChange({ kind: 'text', pieces: ['a'], seal: sealOf(['a']) })).toBeUndefined();
    expect(compiledChange({ kind: 'left out' })).toBeUndefined();
  });
});
