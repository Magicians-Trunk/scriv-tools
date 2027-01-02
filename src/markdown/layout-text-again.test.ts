import { describe, expect, it } from 'vite-plus/test';
import { again, taken, wrapped } from '../../test/ingest-again.ts';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { compiled, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { separated } from '../../test/separators-table.ts';
import { typed, TYPED_GAPS } from '../../test/typed-sections.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { openInMemory } from '../project/project.ts';

const FILE = 'a.md';
const FENCE = { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' };
const NOTE = { titles: false, prefix: 'Note: ' };
const NUMBER = { titles: false, prefix: '<$n>. ' };
const TEXTS = ['Alpha begins.\n\nAlpha ends.', 'Beta stays.', 'Gamma begins.\n\nGamma ends.'];
const HELD = TEXTS.map((text) => text.replaceAll('\n\n', ' '));

/** The file that a project compiles to. */
const fileOf = async (project: Blank) => (await compiled(project))[FILE]!;

/**
 * Takes an edited file in, and then the same file again, which changes nothing and says the same.
 *
 * @returns What the first ingest says, what the items hold, and the compile after it.
 */
async function takenTwice(project: Blank, edit: string) {
  const first = await again(project, { [FILE]: edit });
  const texts = await itemTexts(project);
  const second = await again(project, { [FILE]: edit });
  const said = ({ leftOut, standing, writtenOtherwise }: typeof first) => ({
    leftOut,
    standing,
    writtenOtherwise,
  });
  expect({ changed: second.changedItems, made: second.newItems }).toEqual({ changed: 0, made: 0 });
  expect(await itemTexts(project)).toEqual(texts);
  expect(second.files).toEqual(first.files);
  expect(said(second)).toEqual(said(first));
  return { ...said(first), texts, file: first.files[FILE]! };
}

describe.each(TYPED_GAPS)(
  'a second ingest of an edited file, with $gap between sections',
  ({ make }) => {
    const project = (around: Partial<LayoutDesign>, texts: readonly string[] = TEXTS) =>
      typed(texts, around, make);

    describe('lines that repeat the text of a layout', () => {
      it('stay out where the last line of the layout changed above them, with one line', async () => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const edit = was.replace(
          /Gamma ends\.\n\n:::\s*$/,
          'Gamma ends.\n\n::: end\n\n::: note\n\nFresh.\n\n:::\n',
        );
        expect(edit).toContain('Fresh.');
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(texts).toEqual(HELD);
        expect(file).toBe(was);
        expect(leftOut).toEqual([
          expect.stringMatching(/^a\.md: a change beside "C" \[[^\]]+\] stays out\. /),
        ]);
        expect(leftOut[0]).toContain(
          'The file has "::: note" once more than the format writes it. So "::: end", "::: note", "Fresh." can be a new section, or text of an item, and nothing tells which. To add a section, add an item in the project.',
        );
      });

      it('stay out of the item above where they are a whole new section', async () => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const edit = was.replace('Gamma ends.\n\n:::', '$&\n\n::: note\n\nFresh.\n\n:::');
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([expect.stringContaining('Fresh.')]);
        expect(texts).toEqual(HELD);
        expect(file).toBe(was);
      });

      it('name the item below where they start the file', async () => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const { leftOut, texts, file } = await takenTwice(held, `::: note\n\n${was}`);
        expect(leftOut).toEqual([expect.stringMatching(/^a\.md: a change beside "A" \[/)]);
        expect(texts).toEqual(HELD);
        expect(file).toBe(was);
      });

      it('stay out with one line where the last line of the layout has other words below them', async () => {
        const held = await project(FENCE, ['Yes.\n\nAlpha.\n\nAlpha.', 'Beta stays.']);
        const was = await fileOf(held);
        const edit = was.replace('Alpha.\n\nAlpha.\n\n:::', '::: note\n\nAlpha.\n\nInfo.');
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([
          expect.stringMatching(/^a\.md: a change beside "A" \[.*"Info\."/),
        ]);
        expect(texts).toEqual(['Yes. Alpha. Alpha.', 'Beta stays.']);
        expect(file).toBe(was);
      });

      it('stay out of the text in an uncompile too', async () => {
        const held = await project(FENCE);
        const edit = (await fileOf(held)).replace(
          'Beta stays.\n\n:::',
          'Beta stays.\n\n::: end\n\n::: note\n\nFresh.\n\n:::',
        );
        const { leftOut } = await uncompiled(held, { [FILE]: edit });
        expect(leftOut.join()).toContain('The file has "::: note" once more');
        expect(await itemTexts(held)).toEqual(HELD);
      });

      it.each([
        [
          'new text above a line of the layout',
          FENCE,
          'Gamma ends.',
          'Gamma ends.\n\nFresh.',
          'Fresh.',
        ],
        [
          'a list in a layout that writes a number',
          NUMBER,
          'Beta stays.',
          'Beta stays.\n\nA list:\n\n1. one\n2. two',
          'one',
        ],
      ])('are no lines such as %s, which come in', async (_, around, from, to, words) => {
        const held = await project(around);
        const edit = (await fileOf(held)).replace(from, to);
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([]);
        expect(texts.join(' ')).toContain(words);
        expect(file).toBe(edit);
      });
    });

    describe('text of the format that the file lacks', () => {
      const LAYOUT =
        "The section layout writes this text. To change it, change the layout in the format's Section Layouts pane";
      const SEPARATOR =
        "The format writes this separator between two sections. To change it, change the format's Separators pane";

      it.each([
        ['text before an item', FENCE, '::: note\n\nAlpha', 'Alpha', '::: note', '"A"'],
        ['text after an item', FENCE, 'Beta stays.\n\n:::', 'Beta stays.', ':::', '"B"'],
        [
          'text on the line of an item, after it',
          { titles: false, suffix: ' (end)' },
          'Beta stays. (end)',
          'Beta stays.',
          '(end)',
          '"B"',
        ],
      ])(
        'stays, and a line says where to change it: %s',
        async (_, around, from, to, words, item) => {
          const held = await project(around);
          const was = await fileOf(held);
          const edit = was.replace(from, to);
          expect(edit).not.toBe(was);
          const { leftOut, writtenOtherwise, texts, file } = await takenTwice(held, edit);
          expect(leftOut).toEqual([]);
          expect(writtenOtherwise[0]).toContain(`a.md: the file lacks "${words}" beside ${item} [`);
          expect(writtenOtherwise[0]).toContain(`], and the compile writes it again. ${LAYOUT}`);
          expect(texts).toEqual(HELD);
          expect(file).toBe(was);
        },
      );

      it.each([
        ['with no title', false],
        ['with titles', true],
      ])('names a separator between two items, %s', async (_, titles) => {
        const held = await project({ titles });
        const opened = await openInMemory(held.dir, held.files);
        await separated(opened, { type: 'Custom', text: '\n\n* * *\n\n' }, 'all');
        const was = await fileOf(held);
        const edit = was.replace('* * *\n\n', '');
        const { leftOut, writtenOtherwise, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([]);
        expect(writtenOtherwise[0]).toMatch(
          /^a\.md: the file lacks "\* \* \*" beside "A" \[[^\]]+\] and "B" \[[^\]]+\], and the compile writes it again\. /,
        );
        expect(writtenOtherwise[0]).toContain(SEPARATOR);
        expect(texts).toEqual(HELD);
        expect(file).toBe(was);
      });

      it('is not named where it is a separator beside a section that went', async () => {
        const held = await project({ titles: false });
        const opened = await openInMemory(held.dir, held.files);
        await separated(opened, { type: 'Custom', text: '\n\n* * *\n\n' }, 'all');
        const edit = (await fileOf(held)).replace(/Beta stays\.\s*\* \* \*\s*/, '');
        const { writtenOtherwise, texts } = await takenTwice(held, edit);
        expect(writtenOtherwise.join()).not.toContain('the file lacks');
        expect(texts).toEqual(HELD);
      });

      it('is not named where its whole section went', async () => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const edit = was.replace(/::: note\n\nBeta stays\.\n\n:::\s*/, '');
        const { writtenOtherwise, texts } = await takenTwice(held, edit);
        expect(writtenOtherwise.join()).not.toContain('the file lacks');
        expect(texts).toEqual(HELD);
      });
    });

    describe('an edit under a layout that writes a number and a full stop', () => {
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

    it('takes in each edit at once: one in two items, and a line below the last one', async () => {
      const texts = '# A\n\nFirst.\n\n# B\n\nSecond.\n\n# C\n\nThird.\n';
      const held = await taken({ [FILE]: texts }, titledTexts, make);
      await wrapped(await openInMemory(held.dir, held.files), NOTE);
      const edit = (await fileOf(held))
        .replace('Second.', '2nd.')
        .replace('Third.', '3rd.')
        .replace(/\s*$/, '  \nC2.');
      const { leftOut, texts: now } = await takenTwice(held, edit);
      expect({ leftOut, now }).toEqual({ leftOut: [], now: ['First.', '2nd.', '3rd. C2.'] });
    });
  },
);
