import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { compileInput, readModel } from '../project/model.ts';
import { findItem } from '../project/project.ts';
import { NO_WAY_PAST } from '../project/unsupported.ts';
import { itemValue, notImplemented, WHOLE_COMPILE } from './item-placeholders.ts';
import { settingLabel } from './register/setting-stop.ts';

const input = compileInput(
  await readModel(
    await fixtureProject({
      items: [
        {
          id: 'PART',
          type: 'Folder',
          title: 'Big Part',
          children: [{ id: 'CHAPTER', title: 'A Chapter', children: [{ id: 'SCENE' }] }],
        },
      ],
    }),
  ),
);
const chapter = findItem(input.index, 'CHAPTER');
const compile = {
  numbers: new Map([['CHAPTER', '1.1']]),
  positions: new Map([['CHAPTER', 2]]),
  documents: 2,
  now: new Date(0),
};
/** A placeholder's value for the chapter, in the last pass of a whole compile. */
const value = (name: string, argument = '') =>
  itemValue(input, compile, name, argument, 'final', chapter);

/** What the compile writes for a Date field of a format. */
async function dateIn(dateType: string) {
  const dated = compileInput(
    await readModel(
      await fixtureProject({
        items: [{ id: 'DUE', custom: { due: '2026-10-05 15:02:00.00000' } }],
        scrivx: ({ customFields }) =>
          void customFields.push({ id: 'due', type: 'Date', title: 'Due', dateType }),
      }),
    ),
  );
  return itemValue(dated, compile, 'custom', 'Due', 'final', findItem(dated.index, 'DUE'));
}

describe('itemValue', () => {
  it("gives the item's titles and positions", async () => {
    expect(await value('title')).toBe('A Chapter');
    expect(await value('parenttitle_no_spaces')).toBe('BigPart');
    expect(await value('level1_title')).toBe('Big Part');
    expect(await value('position')).toBe('1');
    expect(await value('subDocCount')).toBe('1');
    expect(await value('descendantCount')).toBe('1');
  });

  it("gives the document's own title past its own level", async () => {
    expect(await value('level9_title')).toBe('A Chapter');
    expect(await value('level9_title_no_spaces')).toBe('AChapter');
  });

  it('stops on a number past the levels that its placeholder numbers, on its setting', async () => {
    const scene = findItem(input.index, 'SCENE');
    const unnumbered = (name: string) => itemValue(input, compile, name, '', 'final', scene);
    expect(await unnumbered('aon')).toMatchObject({ setting: 'placeholders-numbers/aon' });
    expect(await unnumbered('hn_level2')).toMatchObject({
      setting: 'placeholders-numbers/hn-level',
    });
    expect(await unnumbered('hn')).toBe('??');
  });

  it('stops on a field of a date pattern that it does not write, on the pattern of that date', async () => {
    for (const which of ['created', 'modified'] as const) {
      await expect(() => value(`${which}Date`, 'VV')).rejects.toThrow(
        `Unsupported: ${settingLabel(`placeholders-items/${which}-date-pattern`)}: date pattern VV.`,
      );
    }
  });

  it('gives the numbers a whole compile gives, and stops outside one', async () => {
    expect(await value('hn')).toBe('1.1');
    expect(await value('linkID')).toBe('2');
    expect(await itemValue(input, undefined, 'hn', '', 'final', chapter)).toEqual({
      unsupported: '<$hn> outside a whole compile',
      correction: WHOLE_COMPILE,
    });
  });

  it("gives the item's dates by their size, or by a pattern", async () => {
    expect(await value('createdDate', 'yyyy')).toBe('2026');
    expect(await value('longModifiedTime')).toMatch(/^1:13:04\u202FAM /);
  });

  it('writes a Date field in its format, and stops on a format that it does not know', async () => {
    expect(await dateIn('Medium')).toBe('Oct 5, 2026');
    expect(await dateIn('Lunar')).toMatchObject({ setting: 'placeholders-items/custom-date' });
  });

  it('gives a custom field the project lacks as empty, and waits for it between passes', async () => {
    expect(await value('custom', 'Nothing')).toBe('');
    expect(
      await itemValue(input, compile, 'custom', 'Nothing', 'between', chapter),
    ).toBeUndefined();
  });
});

describe('notImplemented', () => {
  it('stops on a documented placeholder and leaves any other as written', () => {
    expect(notImplemented('author')).toEqual({
      unsupported: 'placeholder <$author>',
      correction: NO_WAY_PAST,
    });
    expect(notImplemented('nothing-of-the-kind')).toBeUndefined();
  });
});
