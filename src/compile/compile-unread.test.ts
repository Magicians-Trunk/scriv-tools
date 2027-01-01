import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { named, withTargetFile } from '../../test/compile-project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadFiles } from '../../test/unread-project.ts';
import { isFailedRead } from '../project/held-files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { caseClashReason } from './case-clashes.ts';
import { compileFiles } from './compile-files.ts';
import { compileOutputs } from './compile-outputs.ts';
import { compileWithImages, readText } from './compile.ts';
import { itemCompiles } from './item-compile.ts';

/** An image in the binder, beside the Draft folder. */
const picture = (id: string, title: string): ItemSpec => ({
  id,
  title,
  type: 'Other',
  file: { extension: 'png', content: id },
});

/** Two files of a compile, one with an image, and an image that no document names. */
const PICTURED: FixtureOptions = {
  scrivx: withTargetFile,
  items: [named('A', 'a.md', 'see <$img:Pic>'), named('B', 'b.md', 'two')],
  topLevel: [picture('P', 'Pic'), picture('O', 'Other')],
};

/** The fixture's model, with each file that `left` names still held by its path alone. */
async function modelBut(options: FixtureOptions, left: (file: string) => boolean) {
  const fixture = fixtureFiles(options);
  const { files, asked, locked } = unreadFiles(fixture);
  for (const file of fixture.files.all().keys()) {
    if (!left(file)) {
      await files.promises.readFile(file);
    }
  }
  const model = await readModel(await openInMemory(fixture.dir, files));
  asked.length = 0;
  return { model, asked, locked };
}

/** The model's item of an ID. */
const itemOf = ({ project }: ScrivenerModel, id: string) =>
  findItem(indexBinder(project.binder), id);

const isPicture = (file: string) => file.endsWith('.png');

/** What a call stopped with, which must be a read that failed. */
async function failedReadOf(call: Promise<unknown>): Promise<string> {
  const failed: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(isFailedRead(failed)).toBe(true);
  return String(failed);
}

/** The image that the text names. */
const PIC = 'Files/Data/P/content.png';

describe('the images of a compile, held by their path alone', () => {
  it('reads the image that the text names, and no other', async () => {
    const { model, asked } = await modelBut(PICTURED, isPicture);
    const { images } = await compileWithImages(model);
    expect(images.map(({ file, bytes }) => [file, Buffer.from(bytes).toString()])).toEqual([
      ['Pic.png', 'P'],
    ]);
    expect(asked).toEqual([PIC]);
  });

  it('reads them for the files of a compile to many files', async () => {
    const { model, asked } = await modelBut(PICTURED, isPicture);
    const { files } = await compileFiles(model, 'targetfile');
    expect(files.map(({ name, images }) => [name, images.map(({ file }) => file)])).toEqual([
      ['a.md', ['Pic.png']],
      ['b.md', []],
    ]);
    expect(asked).toEqual([PIC]);
  });

  it('stops on an image whose read fails, which names its file', async () => {
    const { model, locked } = await modelBut(PICTURED, isPicture);
    locked.add(PIC);
    expect(await failedReadOf(compileWithImages(model))).toContain(refusalOf(PIC));
    const many = compileOutputs(model, 'docs', { field: 'targetfile' });
    expect(await failedReadOf(many)).toContain(refusalOf(PIC));
  });
});

describe('an image whose title is a path out of the output folder', () => {
  const TITLED: FixtureOptions = {
    scrivx: withTargetFile,
    items: [named('A', 'sub/a.md', 'see <$img:../../evil>')],
    topLevel: [picture('P', '../../evil')],
  };

  it('stops the compile, to one file and to many', async () => {
    const { model } = await modelBut(TITLED, () => false);
    for (const field of [undefined, 'targetfile']) {
      await expect(compileOutputs(model, 'docs/all.md', { field })).rejects.toThrow(
        'scriv-tools writes nothing while an image is outside the output folder: "../../evil.png". Give each image a name with no path.',
      );
    }
  });
});

/** The file of the text of the item with no title. */
const UNTITLED = 'Files/Data/U/content.rtf';

/** A clash of the file of a titled item with that of one with no title, neither of them read. */
async function clash() {
  const { model, ...unread } = await modelBut(
    {
      items: [
        { id: 'A', title: 'Alpha', text: 'one' },
        { id: 'U', text: 'Proper Nouns' },
      ],
    },
    (file) => file.includes('/Files/Data/'),
  );
  const fileOf = (name: string, id: string) => ({
    name,
    items: [itemOf(model, id)],
    text: '',
    images: [],
  });
  const reason = () =>
    caseClashReason([[fileOf('a.md', 'A'), fileOf('A.md', 'U')]], model.documents.promises);
  return { ...unread, reason };
}

describe('why files whose names clash are not written', () => {
  it('reads the text of the item with no title alone', async () => {
    const { reason, asked } = await clash();
    expect(await reason()).toContain('"a.md" (Alpha) and "A.md" (Proper Nouns).');
    expect(asked).toEqual([UNTITLED]);
  });

  it('stops on a read that fails, and calls no item untitled', async () => {
    const { reason, locked } = await clash();
    locked.add(UNTITLED);
    expect(await failedReadOf(reason())).toContain(refusalOf(UNTITLED));
  });
});

describe('the compile of each item, with its format held by its path alone', () => {
  it('stops on a format whose read fails, and takes it for no compile that stops', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const format = [...fixture.files.all().keys()].find((file) => file.endsWith('.scrformat'))!;
    const { files, locked } = unreadFiles(fixture);
    const project = await openInMemory(fixture.dir, files);
    const inside = path.relative(fixture.dir, format);
    locked.add(inside);
    expect(await failedReadOf(itemCompiles(project))).toContain(refusalOf(inside));
  });
});

/** The text of an item, with its table of contents as a list of pages, and what gives the list. */
async function readWith(text: string) {
  const { model } = await modelBut({ items: [{ id: 'A', title: 'A', text }] }, () => false);
  const pages = vi.fn<() => Promise<string>>(async () => '* [B](b.md)');
  const contents = { list: 'Pages' } as const;
  return { read: await readText(model, itemOf(model, 'A'), { contents }, pages), pages };
}

describe('the list of pages that the text of one item asks for', () => {
  it('asks once for a text with a <$toc>', async () => {
    const { read, pages } = await readWith('<$toc>');
    expect(read).toBe('* [B](b.md)');
    expect(pages).toHaveBeenCalledTimes(1);
  });

  it('asks for none where the text has no <$toc>', async () => {
    const { read, pages } = await readWith('one');
    expect(read).toBe('one');
    expect(pages).not.toHaveBeenCalled();
  });

  it('stops on a list whose read fails, with the error as the read gave it', async () => {
    const { model } = await modelBut(
      { items: [{ id: 'A', title: 'A', text: '<$toc>' }] },
      () => false,
    );
    const failed = new Error(refusalOf(PIC));
    const read = readText(model, itemOf(model, 'A'), { contents: { list: 'Pages' } }, async () => {
      throw failed;
    });
    await expect(read).rejects.toBe(failed);
    expect(failed.message).toBe(refusalOf(PIC));
  });
});
