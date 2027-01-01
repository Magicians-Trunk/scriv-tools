import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { layouts, linkTo } from '../../test/compile-project.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { refusalOf, unreadFiles } from '../../test/unread-project.ts';
import { isFailedRead } from '../project/held-files.ts';
import { compileInput, readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { compileContentsAsync } from './compile-contents.ts';
import { preparedOf, stepText } from './compile-evaluate.ts';
import { compileFiles } from './compile-files.ts';
import { renderedSections } from './compile-render.ts';
import { runSteps } from './compile-steps.ts';
import { compileModel, imagesRead, readText } from './compile.ts';
import type { CompileOptions } from './compile.ts';

/** A time that stays the same. */
const OPTIONS: CompileOptions = { author: 'Ada', now: new Date(0) };

/** The file of an item's text, or of another of its parts. */
const fileOf = (id: string, name = 'content.rtf') => `Files/Data/${id}/${name}`;

/** The fixture's model, with each of its documents held by its path alone. */
async function unreadModel(options: FixtureOptions) {
  const fixture = fixtureFiles(options);
  const unread = unreadFiles(fixture);
  const model = await readModel(await openInMemory(fixture.dir, unread.files));
  unread.asked.length = 0;
  return { model, ...unread };
}

/** The fixture's model, with every file read. */
async function wholeModel(options: FixtureOptions): Promise<ScrivenerModel> {
  const { dir, files } = fixtureFiles(options);
  return await readModel(await openInMemory(dir, files));
}

/** What a call stopped with, which must be a read that failed. */
async function failedReadOf(call: Promise<unknown>): Promise<string> {
  const failed: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(isFailedRead(failed)).toBe(true);
  return String(failed);
}

/**
 * A metadata document, two documents that count and have a footnote, one that names its parent and
 * includes two more, one that the compile leaves out, and two outside the Draft folder.
 */
const PROJECT: FixtureOptions = {
  items: [
    { id: 'M', title: 'Metadata', text: 'Kind: <$synopsis>', synopsis: 'a manual' },
    { id: 'A', title: 'Alpha', text: `<$n> ${footnote('Note <$n>.')}`, notes: 'never compiled' },
    { id: 'U', type: 'Folder', text: `Named here <$n> ${footnote('Note <$n>.')}` },
    {
      id: 'P',
      type: 'Folder',
      text: 'Parent',
      children: [
        {
          id: 'B',
          title: 'Beta',
          text: `<$parenttitle> ${linkTo('OUT', '<$include>')} <$include:Named>`,
        },
      ],
    },
    { id: 'X', title: 'Left out', text: 'never compiled', include: false },
  ],
  topLevel: [
    { id: 'OUT', title: 'Outside', text: 'from outside' },
    { id: 'NAMED', title: 'Named', text: 'by its title' },
    { id: 'Y', title: 'Other', text: 'never read' },
  ],
  compile: (settings) => void (settings.projectSettings.options.removeFootnotes = false),
};

describe('a compile of documents held by their path alone', () => {
  it('writes what it writes with every file read', async () => {
    const { model } = await unreadModel(PROJECT);
    const text = await compileModel(model, OPTIONS);
    expect(text).toBe(await compileModel(await wholeModel(PROJECT), OPTIONS));
    expect(text).toContain('Parent from outside by its title');
    expect(text).toContain('Kind: a manual');
  });

  it('reads each document as it comes to it, once, and none that it has no use for', async () => {
    const { model, asked } = await unreadModel(PROJECT);
    await compileModel(model, OPTIONS);
    expect(asked).toEqual([
      fileOf('A'),
      fileOf('U'),
      fileOf('P'),
      fileOf('B'),
      fileOf('OUT'),
      fileOf('NAMED'),
      fileOf('M'),
      fileOf('M', 'synopsis.txt'),
    ]);
  });

  it('reads the parts of an item that its layout includes', async () => {
    const { model, asked } = await unreadModel({
      items: [{ id: 'A', title: 'Alpha', text: 'text', notes: 'notes', synopsis: 'synopsis' }],
      format: (format) =>
        void (layouts(format).textSection.include = { synopses: true, notes: true, text: true }),
    });
    const text = await compileModel(model, OPTIONS);
    expect(asked.toSorted()).toEqual(
      ['content.rtf', 'notes.rtf', 'synopsis.txt'].map((name) => fileOf('A', name)),
    );
    expect(text).toMatch(/synopsis[^]*(?:text[^]*notes|notes[^]*text)/u);
  });

  it('reads the text of one document, and no other', async () => {
    const { model, asked } = await unreadModel(PROJECT);
    const item = findItem(indexBinder(model.project.binder), 'A');
    expect(await readText(model, item, OPTIONS)).toContain('[^cf1]: Note 1.');
    expect(asked).toEqual([fileOf('A')]);
  });

  it.each([
    ['a document that it compiles', fileOf('A')],
    ['a document that a link includes', fileOf('OUT')],
    ['a document that a placeholder includes', fileOf('NAMED')],
    ['the metadata document', fileOf('M')],
    ['a synopsis that a placeholder writes', fileOf('M', 'synopsis.txt')],
    ['a document that gives a title', fileOf('P')],
  ])('stops on a read of %s that fails, which names its file', async (_which, file) => {
    const { model, locked } = await unreadModel(PROJECT);
    locked.add(file);
    expect(await failedReadOf(compileModel(model, OPTIONS))).toContain(refusalOf(file));
  });

  it('stops on it in a compile to many files too', async () => {
    const { model, locked } = await unreadModel(PROJECT);
    locked.add(fileOf('U'));
    const many = compileFiles(model, 'targetfile', OPTIONS);
    expect(await failedReadOf(many)).toContain(refusalOf(fileOf('U')));
  });

  it('reads the document with no title that holds a placeholder left as written, to name it', async () => {
    const { model, asked } = await unreadModel({ items: [{ id: 'U', text: '<$nope>' }] });
    const heard: unknown[] = [];
    const onLeftAsWritten = (...left: unknown[]) => heard.push(left);
    await compileModel(model, { ...OPTIONS, onLeftAsWritten });
    expect(heard).toEqual([['<$nope>', '<$nope>']]);
    expect(asked).toEqual([fileOf('U')]);
  });
});

/** The state of the last step, whose plan the previews render. */
async function lastState() {
  const unread = await unreadModel(PROJECT);
  const { state } = (await runSteps(unread.model, OPTIONS)).at(-1)!;
  return { state, ...unread };
}

describe('the render of a plan', () => {
  it('is one render for two previews at the same time', async () => {
    const { state } = await lastState();
    const [one, other] = [renderedSections(state.plan), renderedSections(state.plan)];
    expect(other).toBe(one);
    expect(await Promise.all([stepText(state), stepText(state)])).toEqual([
      await stepText(state),
      await compileModel(await wholeModel(PROJECT), OPTIONS),
    ]);
    expect(await renderedSections(state.plan)).toBe(await one);
  });

  it('keeps nothing where it fails, and the next call renders again', async () => {
    const { state, locked } = await lastState();
    locked.add(fileOf('U'));
    const stopped = await Promise.allSettled([stepText(state), preparedOf(state)]);
    expect(stopped.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    locked.clear();
    expect(await stepText(state)).toBe(await compileModel(await wholeModel(PROJECT), OPTIONS));
  });
});

describe('a matter folder inside the Draft with no title, held by its path alone', () => {
  it('is read to name it where the caller hears the warning', async () => {
    const { model, asked } = await unreadModel({
      items: [{ id: 'U', type: 'Folder', text: 'Proper Nouns', children: [{ id: 'B' }] }],
      compile: (settings) =>
        void (settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'U' },
          defaultBack: { folderId: '' },
        }),
    });
    const warn = vi.fn<NonNullable<CompileOptions['onWarning']>>();
    await compileContentsAsync(compileInput(model), { onWarning: warn });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0].message).toContain('Proper Nouns');
    expect(asked).toEqual([fileOf('U')]);
  });
});

/** The path of an image beside the project. */
const IMAGE = path.join(MEMORY_FOLDER, 'art', 'there.png');

/** A model of one document, whose look for the image is refused, as a system refuses it. */
async function refusedLook(text: string) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'Alpha', text }] });
  const model = await readModel(await openInMemory(dir, files));
  const { promises } = files;
  const refused = Object.create(promises, {
    stat: {
      value: async (file: string) => {
        if (file === IMAGE) {
          throw Object.assign(new Error(refusalOf(IMAGE)), { code: 'EACCES' });
        }
        return await promises.stat(file);
      },
    },
  });
  return { ...model, project: { ...model.project, files: { ...files, promises: refused } } };
}

describe('the look for an image', () => {
  it.each([
    ['a placeholder names', '<$img:art/there.png>'],
    ['a document links', `\\{$SCRImageLink[]=${IMAGE}\\}`],
  ])('stops the compile where it fails, for one that %s', async (_which, text) => {
    await expect(compileModel(await refusedLook(text), OPTIONS)).rejects.toThrow(refusalOf(IMAGE));
  });

  it('finds none where a file is in the place of a folder, or the path is a folder', async () => {
    const fixture = fixtureFiles({
      items: [
        {
          id: 'A',
          title: 'Alpha',
          text: `<$img:art/there.png/in.png> <$img:folder.png> \\{$SCRImageLink[]=${IMAGE}/in.png\\}`,
        },
      ],
    });
    await fixture.files.writeAll([[IMAGE, new Uint8Array()]]);
    await fixture.files.writeAll([
      [path.join(MEMORY_FOLDER, 'folder.png', 'a.txt'), new Uint8Array()],
    ]);
    const model = await readModel(await openInMemory(fixture.dir, fixture.files));
    expect(await compileModel(model, OPTIONS)).toContain(
      `<$img:art/there.png/in.png> <$img:folder.png> MISSING_IMAGE:${IMAGE}/in.png`,
    );
  });

  it('names the images outside the project for a dry run too', async () => {
    const { dir, files } = fixtureFiles({
      items: [
        {
          id: 'A',
          title: 'Alpha',
          text: '<$img:art/there.png> <$img:Fixture.scriv/in.png> <$img:Fixture.scriv/none.png>',
        },
      ],
    });
    await files.writeAll([[path.join(dir, 'in.png'), new Uint8Array()]]);
    const project = { ...(await openInMemory(dir, files)), files: files.copy() };
    expect(await imagesRead(await readModel(project), OPTIONS)).toEqual([IMAGE]);
  });
});
