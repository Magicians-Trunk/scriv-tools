import { describe, expect, it } from 'vite-plus/test';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { fileOf, takenTwice } from '../../test/taken-twice.ts';
import { typed, TYPED_GAPS } from '../../test/typed-sections.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const FILE = 'a.md';
const NUMBER = { titles: false, prefix: '<$n>. ' };
const TEXTS = ['Alpha ends.', 'Beta stays.', 'Gamma ends.'];

describe.each(TYPED_GAPS)(
  'a file under a layout that writes a number and a full stop, with $gap between sections',
  ({ make }) => {
    const project = (around: Partial<LayoutDesign>, texts: readonly string[]) =>
      typed(texts, around, make);

    describe('an edit', () => {
      const LISTED = ['First one.', 'Second one.\n\nMore here.', 'Third one.'];
      it.each([
        ['a paragraph below the first item', 'First one.', 'First one.\n\nNew.', 0],
        ['a paragraph in the middle one', 'More here.', 'More here.\n\nNew.', 1],
        ['a paragraph below the first of the middle one', 'Second one.', 'Second one.\n\nNew.', 1],
        ['a paragraph at the end', 'Third one.', 'Third one.\n\nNew.', 2],
        ['other words in the first item', 'First one.', 'First new one.', 0],
        ['other words in the last item', 'Third one.', 'Third new one.', 2],
      ])('comes in to its own item: %s', async (_, from, to, at) => {
        const held = await project(NUMBER, LISTED);
        const edit = (await fileOf(held)).replace(from, to);
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([]);
        const right = LISTED.toSpliced(at, 1, LISTED[at]!.replace(from, to));
        expect(texts).toEqual(right.map((text) => text.replaceAll('\n\n', ' ')));
        expect(file).toBe(edit);
      });
    });

    it.each([
      ['in the middle item', 'Beta stays.', 1],
      ['in the last item', 'Gamma ends.', 2],
      ['in the first item', 'Alpha ends.', 0],
    ])(
      "takes in a person's own list right below a number of the layout: %s",
      async (_, line, at) => {
        const held = await project(NUMBER, TEXTS);
        const end = line === 'Gamma ends.' ? '\n' : '';
        const edit = (await fileOf(held)).replace(line, `${line}\n\n1. x\n2. y${end}`);
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([]);
        expect(texts[at]).toBe(`${line} x y`);
        expect(file).toBe(edit);
      },
    );

    it("takes in a person's own list right below a bullet of the layout", async () => {
      const held = await project({ titles: false, prefix: '* ' }, [
        'Alpha ends.',
        'Beta stays.',
        'Gamma ends.',
      ]);
      const edit = (await fileOf(held)).replace('Beta stays.', 'Beta stays.\n\n* x\n* y');
      const { leftOut, texts, file } = await takenTwice(held, edit);
      expect({ leftOut, file }).toEqual({ leftOut: [], file: edit });
      expect(texts).toEqual(['Alpha ends.', 'Beta stays. x y', 'Gamma ends.']);
    });

    it('says nothing of other numbers of such a list in an uncompile', async () => {
      const held = await project(NUMBER, ['Alpha ends.', 'Beta stays.']);
      const edit = (await fileOf(held)).replace('Beta stays.', 'Beta stays.\n\n1. x\n2. y');
      const { leftOut, otherwise } = await uncompiled(held, { [FILE]: edit });
      expect({ leftOut, otherwise }).toEqual({ leftOut: [], otherwise: [] });
      expect(await itemTexts(held)).toEqual(['Alpha ends.', 'Beta stays. x y']);
    });

    it('gives no step for the number of the layout where a list of that item stays out', async () => {
      const held = await project(NUMBER, ['Alpha ends.', 'Beta stays.']);
      const was = await fileOf(held);
      const edit = was.replace('Beta stays.', 'Beta stays.\n\n5. x\n6. y\n');
      const { leftOut, texts, file } = await takenTwice(held, edit);
      expect(leftOut).toEqual([expect.stringContaining('To bring it in, start it from 1.')]);
      expect({ texts, file }).toEqual({ texts: ['Alpha ends.', 'Beta stays.'], file: was });
      const { leftOut: now, file: after } = await takenTwice(
        held,
        edit.replace('5. x\n6.', '1. x\n2.'),
      );
      expect({ now, after }).toEqual({ now: [], after: edit.replace('5. x\n6.', '1. x\n2.') });
    });
  },
);
