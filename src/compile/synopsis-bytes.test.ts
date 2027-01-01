import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { named } from '../../test/compile-project.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { compileModel } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import type { Scrformat } from './scrformat.ts';

/** `In sh`, a byte that is never UTF-8, and `ort.` */
const BAD = Uint8Array.from([0x49, 0x6e, 0x20, 0x73, 0x68, 0xff, 0x6f, 0x72, 0x74, 0x2e]);

const STOP =
  'Unsupported: the synopsis file Files/Data/A/synopsis.txt with bytes that are not UTF-8';

/** Puts the synopsis into each layout of a format. */
function withSynopses({ sectionLayouts }: Scrformat): void {
  for (const { include } of sectionLayouts) {
    Object.assign(include!, { synopses: true });
  }
}

/** Compiles a project of one item whose synopsis file holds a byte that is not UTF-8. */
async function compiled(options: Partial<FixtureOptions> = {}): Promise<string> {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'Chapter', text: 'Words.' }],
    ...options,
  });
  await files.writeAll([[path.join(dir, 'Files/Data/A/synopsis.txt'), BAD]]);
  return await compileModel(await readModel(await openInMemory(dir, files)), {});
}

describe('a synopsis file that holds bytes that are not UTF-8', () => {
  it('stops a compile whose layout puts the synopsis in, and names the item', async () => {
    await expect(compiled({ format: withSynopses })).rejects.toThrow(
      `${STOP} in "Chapter" (A). Save the file in UTF-8`,
    );
  });

  it('stops a compile whose text puts the synopsis in with a placeholder', async () => {
    const items = [{ id: 'A', title: 'Chapter', text: 'Now <$synopsis>' }];
    await expect(compiled({ items })).rejects.toThrow(STOP);
  });

  it('stops a compile that takes the title of an untitled item from it', async () => {
    const items = [{ id: 'A', title: '', text: 'Now <$title>' }];
    await expect(compiled({ items })).rejects.toThrow(STOP);
  });

  it('stops a compile that names the file of an untitled item by it', async () => {
    const untitled = { ...named('A', 'docs', 'Words.'), title: '' };
    const { dir, files } = fixtureFiles({ items: [untitled, named('B', 'docs', 'More.')] });
    await files.writeAll([[path.join(dir, 'Files/Data/A/synopsis.txt'), BAD]]);
    const model = await readModel(await openInMemory(dir, files));
    await expect(compileFiles(model, 'targetfile')).rejects.toThrow(STOP);
  });

  it('stops no compile that puts no synopsis in', async () => {
    expect(await compiled()).toContain('Words.');
  });
});
