import { describe, expect, it } from 'vite-plus/test';
import { countAlike, joinsList, listShape, startsAlike } from './edit-lists.ts';
import { insertParagraphs, removeParagraphs, setParagraphStyle } from './edit.ts';
import type { DocumentText } from '../document/document.ts';
import { styled, withMarker, unsaved } from '../../test/edit-project.ts';

/** The item that `insertParagraphs` put after the first paragraph, at a level of its list. */
function itemAt(document: DocumentText, level: number) {
  const item = document.paragraphs[1]!;
  item.format.list!.level = level;
  return { document, item };
}

describe('lists', () => {
  it('starts a list, then goes on with it', async () => {
    const out = await styled(`one`, [], async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      const lists = document.lists.length;
      await insertParagraphs(project, document, 1, [
        { style: 'Bullet List', text: 'a' },
        { style: 'Bullet List', text: 'b' },
      ]);
      expect(document.lists).toHaveLength(lists + 1);
      expect(document.paragraphs[2]?.marker?.[0]?.text).toBe('\t•\t');
    });
    expect(out).toContain('* a\n* b');
  });

  it('starts a list after a paragraph with the mark of an item and no list', async () => {
    await unsaved(async (project, document) => {
      document.paragraphs[0]!.marker = [{ text: '•', format: {} }];
      const lists = document.lists.length;
      await insertParagraphs(project, document, 1, [
        { text: 'a', list: { ordered: false, level: 0 } },
      ]);
      expect(document.lists).toHaveLength(lists + 1);
      expect(document.paragraphs[1]?.format.list?.level).toBe(0);
    });
  });

  it('numbers a list from its marker, and joins the list after it', async () => {
    const out = await styled(`one`, [], async (project, document) => {
      withMarker(project, 'Bullet List', '{decimal}.');
      const lists = document.lists.length;
      await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'b' }]);
      await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'a' }]);
      expect(document.lists).toHaveLength(lists + 1);
      expect(document.paragraphs[2]?.marker?.[0]?.text).toBe('\t2.\t');
    });
    expect(out).toContain('1. a\n2. b');
  });

  it('numbers a list again when an item goes', async () => {
    await styled(`one`, [], async (project, document) => {
      withMarker(project, 'Bullet List', '{decimal}.');
      await insertParagraphs(project, document, 1, [
        { style: 'Bullet List', text: 'a' },
        { style: 'Bullet List', text: 'b' },
      ]);
      removeParagraphs(document, 1, 1);
      expect(document.paragraphs[1]?.marker?.[0]?.text).toBe('\t1.\t');
    });
  });

  it('numbers only the top level, past items with no marker', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{decimal}.');
      await insertParagraphs(project, document, 1, [
        { style: 'Bullet List', text: 'a' },
        { style: 'Bullet List', text: 'b' },
        { style: 'Bullet List', text: 'c' },
      ]);
      const [, a, b, c] = document.paragraphs;
      const { list } = a!.format;
      delete b!.marker;
      c!.format = { ...c!.format, list: { override: list!.override, level: 1 } };
      c!.marker = [{ text: '\ta.\t', format: {} }];
      removeParagraphs(document, 1, 1);
      await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'z' }]);
      expect(document.paragraphs[3]?.marker?.[0]?.text).toBe('\ta.\t');
    });
  });

  it('leaves a list item alone when it is given the style it has', async () => {
    await unsaved((project, document) => {
      const [first] = document.paragraphs;
      first!.marker = [{ text: '\t•\t', format: {} }];
      setParagraphStyle(project, document, 0, undefined);
      expect(document.paragraphs[0]?.marker).toBeDefined();
    });
  });

  it('writes every number format it knows', async () => {
    for (const [marker, second] of [
      ['{upper-roman}.', 'II.'],
      ['{lower-roman}.', 'ii.'],
      ['{upper-alpha}.', 'B.'],
      ['{lower-alpha})', 'b)'],
      ['({decimal})', '(2)'],
    ] as const) {
      await unsaved(async (project, document) => {
        withMarker(project, 'Bullet List', marker);
        const item = { style: 'Bullet List', text: 'x' };
        await insertParagraphs(project, document, 1, [item, item]);
        expect(document.paragraphs[2]?.marker?.[0]?.text).toBe(`\t${second}\t`);
      });
    }
  });

  it('counts from where a list starts, or from 1 when it does not say', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{decimal}.');
      const item = { style: 'Bullet List', text: 'x' };
      await insertParagraphs(project, document, 1, [item]);
      // An edit gives the document its lists anew.
      const level = () => document.lists.at(-1)!.levels[0]!;
      level().startAt = 5;
      await insertParagraphs(project, document, 2, [item]);
      expect(document.paragraphs[2]?.marker?.[0]?.text).toBe('\t6.\t');
      delete level().startAt;
      await insertParagraphs(project, document, 3, [item]);
      expect(document.paragraphs[3]?.marker?.[0]?.text).toBe('\t3.\t');
    });
  });

  it('stops on a marker with no name', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', 'plain');
      await expect(
        insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'x' }]),
      ).rejects.toThrow('a list marked plain');
    });
  });

  it('counts past the first letters and tens', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{lower-alpha}.');
      const items = Array.from({ length: 28 }, () => ({ style: 'Bullet List', text: 'x' }));
      await insertParagraphs(project, document, 1, items);
      expect(document.paragraphs[28]?.marker?.[0]?.text).toBe('\tab.\t');
    });
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{upper-roman}.');
      const items = Array.from({ length: 14 }, () => ({ style: 'Bullet List', text: 'x' }));
      await insertParagraphs(project, document, 1, items);
      expect(document.paragraphs[14]?.marker?.[0]?.text).toBe('\tXIV.\t');
    });
  });

  it.each([
    {
      ordered: true,
      markers: ['{decimal}.', '{decimal}.', '{decimal}.'],
      drawn: ['1.', '1.', '2.'],
    },
    { ordered: false, markers: ['{disc}', '{hyphen}', '{hyphen}'], drawn: ['•', '⁃', '•'] },
  ])(
    'adds levels of the kind of the list, each set further in: ordered $ordered',
    async ({ ordered, markers, drawn }) => {
      await unsaved(async (project, document) => {
        await insertParagraphs(project, document, 1, [
          { text: 'a', list: { ordered, level: 0 } },
          { text: 'b', list: { ordered, level: 1 } },
          { text: 'c', list: { ordered, level: 2 } },
          { text: 'd', list: { ordered, level: 0 } },
        ]);
        const [, a, b, c, d] = document.paragraphs;
        const list = document.lists.at(-1)!;
        expect(list.levels.map(({ marker }) => marker)).toEqual(markers);
        expect(list.levels[2]?.text.templateId).toBe((list.id - 1) * 100 + 3);
        expect([a, b, d].map((item) => item?.marker?.[0]?.text)).toEqual(
          drawn.map((mark) => `\t${mark}\t`),
        );
        expect(c?.format).toMatchObject({
          leftIndent: 2160,
          firstIndent: -2160,
          tabs: [{ position: 1660 }, { position: 2160 }],
          list: { level: 2 },
        });
      });
    },
  );

  it('starts a new list when a list of the other kind is beside it', async () => {
    await unsaved(async (project, document) => {
      await insertParagraphs(project, document, 1, [
        { text: 'a', list: { ordered: false, level: 0 } },
        { text: 'b', list: { ordered: true, level: 0 } },
      ]);
      const [, a, b] = document.paragraphs;
      expect(a?.format.list?.override).not.toBe(b?.format.list?.override);
      expect(b?.marker?.[0]?.text).toBe('\t1.\t');
    });
  });

  it('turns a list item into a paragraph, and back, whatever its style', async () => {
    await unsaved(async (project, document) => {
      await insertParagraphs(project, document, 1, [
        { text: 'a', list: { ordered: false, level: 0 } },
      ]);
      setParagraphStyle(project, document, 1, undefined, null);
      expect(document.paragraphs[1]?.marker).toBeUndefined();
      setParagraphStyle(project, document, 1, undefined, { ordered: false, level: 0 });
      expect(document.paragraphs[1]?.marker?.[0]?.text).toBe('\t•\t');
    });
  });

  it('stops on a marker it cannot write', async () => {
    await expect(
      styled(`one`, [], async (project, document) => {
        withMarker(project, 'Bullet List', '{mystery}');
        await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'a' }]);
      }),
    ).rejects.toThrow(
      'a list marked {mystery}. No change to the project or its settings gets past this stop',
    );
  });
});

/** A document's one item, at a level of a numbered list whose one level says no start. */
const withItem = (check: (at: (level: number) => ReturnType<typeof itemAt>) => void) =>
  unsaved(async (project, document) => {
    await insertParagraphs(project, document, 1, [
      { text: 'a', list: { ordered: true, level: 0 } },
    ]);
    delete document.lists.at(-1)!.levels[0]!.startAt;
    check((level) => itemAt(document, level));
  });

describe('a list whose levels say little', () => {
  it('starts at 1, as one that says so', async () => {
    await withItem((at) => {
      const { document, item } = at(0);
      const { override } = item.format.list!;
      const said = structuredClone(document);
      said.lists.at(-1)!.levels[0]!.startAt = 1;
      expect(listShape(document, item)).toEqual({ ordered: true, level: 0 });
      expect(countAlike({ document, override }, { document: said, override })).toBe(true);
      expect(startsAlike(document, item, { ordered: true, level: 0 })).toBe(true);
    });
  });

  it('numbers an item below its levels as the outer one does', async () => {
    await withItem((at) => {
      const { document, item } = at(2);
      expect(listShape(document, item)).toEqual({ ordered: true, level: 2 });
      expect(startsAlike(document, item, { ordered: true, level: 2, start: 3 })).toBe(false);
    });
  });

  it('counts as any other where the document does not have it', async () => {
    await withItem((at) => {
      const { document, item } = at(0);
      const [own, gone] = [
        { document, override: item.format.list!.override },
        { document, override: 99 },
      ];
      expect(countAlike(gone, own)).toBe(true);
      expect(countAlike(own, gone)).toBe(true);
    });
  });

  it('takes the first item under another where both start at 1', async () => {
    await withItem((at) => {
      const { document, item } = at(0);
      const { levels } = document.lists.at(-1)!;
      levels.push(structuredClone(levels[0]!));
      expect(joinsList(document, item, { ordered: true, level: 1 })).toBe(true);
      expect(joinsList(document, item, { ordered: true, level: 1, start: 2 })).toBe(false);
    });
  });
});
