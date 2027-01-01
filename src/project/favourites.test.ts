import { describe, expect, it } from 'vite-plus/test';
import { textBytes, utf8Text } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import { readFavourites, useFavourite } from './favourites.ts';
import { UnsupportedError } from './unsupported.ts';
import { dateStamp } from '../xml/dates.ts';

const FILE = '/p.scriv/Settings/favorites.xml';

const HELD = `<?xml version="1.0" encoding="UTF-8"?>
<Favorites Version="1.0">
    <MoveTo>
        <Recent>
            <UUID Date="2020-01-01 10:00:00 +0000">M</UUID>
        </Recent>
        <Popular>
            <UUID Used="3" Date="2020-01-01 10:00:00 +0000">M</UUID>
        </Popular>
    </MoveTo>
    <Append>
        <Recent>
            <UUID Date="2020-02-01 10:00:00 +0000">B</UUID>
            <UUID Date="2020-01-01 10:00:00 +0000">A</UUID>
        </Recent>
        <Popular>
            <UUID Used="2" Date="2020-01-01 10:00:00 +0000">A</UUID>
            <UUID Used="1" Date="2020-02-01 10:00:00 +0000">B</UUID>
            <UUID Date="2019-01-01 10:00:00 +0000">C</UUID>
        </Popular>
    </Append>
</Favorites>`;

const filesHolding = (text?: string) =>
  memoryFiles(text === undefined ? [] : [[FILE, textBytes(text)]]);

const textOf = async (files: ReturnType<typeof memoryFiles>) =>
  utf8Text(await files.promises.readFile(FILE)).text;

const NOW = new Date(2026, 10, 16, 9, 30, 0);

describe('readFavourites', () => {
  it('gives a menu its items, the most used first, one with no count used once', async () => {
    expect(await readFavourites('/p.scriv', filesHolding(HELD).promises, 'append')).toEqual([
      { id: 'A', used: 2 },
      { id: 'B', used: 1 },
      { id: 'C', used: 1 },
    ]);
  });

  it('gives none for a project without the file, or a menu the file has none for', async () => {
    expect(await readFavourites('/p.scriv', filesHolding().promises, 'append')).toEqual([]);
    const moveOnly = HELD.replace(/ {4}<Append>[\s\S]*<\/Append>\n/u, '');
    expect(await readFavourites('/p.scriv', filesHolding(moveOnly).promises, 'append')).toEqual([]);
  });
});

describe('useFavourite', () => {
  it('makes an item used for the first time the one used last, used once', async () => {
    const files = filesHolding(HELD);
    await useFavourite('/p.scriv', files.promises, 'append', 'D', NOW);
    expect(
      (await readFavourites('/p.scriv', files.promises, 'append')).map(({ id }) => id),
    ).toEqual(['A', 'D', 'B', 'C']);
    const stamp = dateStamp(NOW);
    expect(await textOf(files)).toContain(`<Recent>
            <UUID Date="${stamp}">D</UUID>
            <UUID Date="2020-02-01 10:00:00 +0000">B</UUID>`);
  });

  it('counts one more use of an item, which moves it up, and leaves the other menu as it was', async () => {
    const files = filesHolding(HELD);
    await useFavourite('/p.scriv', files.promises, 'append', 'B', NOW);
    await useFavourite('/p.scriv', files.promises, 'append', 'B', NOW);
    expect(await readFavourites('/p.scriv', files.promises, 'append')).toEqual([
      { id: 'B', used: 3 },
      { id: 'A', used: 2 },
      { id: 'C', used: 1 },
    ]);
    expect((await textOf(files)).match(/>B</gu)).toHaveLength(2);
    expect(await textOf(files)).toContain(
      '<UUID Used="1" Date="2019-01-01 10:00:00 +0000">C</UUID>',
    );
    expect(await readFavourites('/p.scriv', files.promises, 'moveTo')).toEqual([
      { id: 'M', used: 3 },
    ]);
  });

  it('counts each of two uses made at once', async () => {
    const files = filesHolding(HELD);
    const use = (id: string) => useFavourite('/p.scriv', files.promises, 'append', id, NOW);
    await Promise.all([use('A'), use('B')]);
    expect(await readFavourites('/p.scriv', files.promises, 'append')).toEqual([
      { id: 'A', used: 3 },
      { id: 'B', used: 2 },
      { id: 'C', used: 1 },
    ]);
  });

  it('counts an item with no count as used once before', async () => {
    const files = filesHolding(HELD);
    await useFavourite('/p.scriv', files.promises, 'append', 'C', NOW);
    expect((await readFavourites('/p.scriv', files.promises, 'append'))[0]).toEqual({
      id: 'C',
      used: 2,
    });
  });

  it('makes the file for a project without one', async () => {
    const files = filesHolding();
    await useFavourite('/p.scriv', files.promises, 'append', 'A', NOW);
    expect(await textOf(files)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<Favorites Version="1.0">
    <Append>
        <Recent>
            <UUID Date="${dateStamp(NOW)}">A</UUID>
        </Recent>
        <Popular>
            <UUID Used="1" Date="${dateStamp(NOW)}">A</UUID>
        </Popular>
    </Append>
</Favorites>`);
  });

  it('writes nothing over a file holding what its model does not know', async () => {
    const strange = HELD.replace('<Append>', '<Append Odd="yes">');
    const files = filesHolding(strange);
    await expect(() =>
      useFavourite('/p.scriv', files.promises, 'append', 'A', NOW),
    ).rejects.toThrow(UnsupportedError);
    expect(await textOf(files)).toBe(strange);
  });
});
