import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { FIXTURE_FOLDER, MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { imagesRead } from './compile.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';

/** An embedded picture with a file name, which the compile reads from the RTF, not a file. */
const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename shot_1}\picw1\pich1\jpegblip ffd8}}`;

/** The images outside the project that a compile of one document with `text` reads. */
async function readFor(text: string, held: readonly string[] = []): Promise<string[]> {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  for (const file of held) {
    await files.writeAll([[file, new Uint8Array()]]);
  }
  return await imagesRead(await readModel(await openInMemory(dir, files)));
}

describe('imagesRead', () => {
  it('names each image file that a placeholder names outside the project, there or not', async () => {
    const there = path.join(MEMORY_FOLDER, 'art', 'There.png');
    const gone = path.join(MEMORY_FOLDER, 'art', 'Gone.png');
    expect(
      await readFor('<$img:art/There.png> <$img:art/Gone.png> <$img:art/notes.txt>', [there]),
    ).toEqual([there, gone]);
  });

  it('names an image with one side alone, whose file is not here to give the other', async () => {
    const chart = path.join(MEMORY_FOLDER, 'Chart.png');
    const text = '<$img:Chart.png;w=40> <$img:Chart.png;w=40;h=20>';
    expect(await readFor(text)).toEqual([chart]);
    expect(await readFor(text, [chart])).toEqual([chart]);
  });

  it('names the file of a linked image outside the project, and no image inside it', async () => {
    const outside = path.join(MEMORY_FOLDER, 'elsewhere', 'linked.png');
    const inside = path.join(FIXTURE_FOLDER, 'inside.png');
    const text = `\\{$SCRImageLink[]=${outside}\\} \\{$SCRImageLink[]=${inside}\\} <$img:Fixture.scriv/inside.png>`;
    expect(await readFor(text, [outside, inside])).toEqual([outside]);
  });

  it.each(['drawing.svg', 'photo.webp', 'scan'])(
    'names the file of a linked image of any type, as %s',
    async (name) => {
      const outside = path.join(MEMORY_FOLDER, 'elsewhere', name);
      expect(await readFor(`\\{$SCRImageLink[]=${outside}\\}`)).toEqual([outside]);
    },
  );

  it('counts a file in the project whose name starts with two dots as inside it', async () => {
    const inside = path.join(FIXTURE_FOLDER, '..x.png');
    expect(await readFor(`\\{$SCRImageLink[]=${inside}\\}`, [inside])).toEqual([]);
  });

  it('names no file for a picture that the document itself holds', async () => {
    expect(await readFor(`one ${PICTURE}`)).toEqual([]);
  });
});
