import { describe, expect, it } from 'vite-plus/test';
import { taken, wrapped } from '../../test/ingest-again.ts';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { titledTexts } from '../../test/ingested-folder.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { separated } from '../../test/separators-table.ts';
import { fileOf, takenTwice } from '../../test/taken-twice.ts';
import { typed, TYPED_GAPS } from '../../test/typed-sections.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { openInMemory } from '../project/project.ts';

const FILE = 'a.md';
const FENCE = { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' };
const ABOVE_TITLE = { ...FENCE, titles: true };
const BELOW_TITLE = { ...ABOVE_TITLE, prefixAfterTitle: true };
const LAST = { titles: false, suffix: '\n\n:::' };
const RULED = { titles: false, prefix: '+++\n\n', suffix: '\n\n+++' };
const NOTE = { titles: false, prefix: 'Note: ' };
const NUMBER = { titles: false, prefix: '<$n>. ' };
const TEXTS = ['Alpha begins.\n\nAlpha ends.', 'Beta stays.', 'Gamma begins.\n\nGamma ends.'];
const HELD = TEXTS.map((text) => text.replaceAll('\n\n', ' '));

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

      it.each([
        ['a heading in it', '::: note\n\n# New\n\nFresh.\n\n:::', FENCE],
        ['a title above the layout', '# New\n\n::: note\n\nFresh.\n\n:::', BELOW_TITLE],
        [
          'a title below the first line of the layout',
          '::: note\n\n# New\n\nFresh.\n\n:::',
          ABOVE_TITLE,
        ],
      ])(
        'stay out with one line of each new word: a new section with %s',
        async (_, added, around) => {
          const held = await project(around);
          const was = await fileOf(held);
          for (const last of [':::', '::: end']) {
            const edit = was.replace(
              /Gamma ends\.\n\n:::\s*$/,
              `Gamma ends.\n\n${last}\n\n${added}\n`,
            );
            const { leftOut, texts, file } = await takenTwice(held, edit);
            expect({ texts, file }).toEqual({ texts: HELD, file: was });
            expect(leftOut).toEqual([
              expect.stringMatching(/^a\.md: a change beside "C" \[[^\]]+\] stays out\. /),
            ]);
            expect(leftOut[0]).toContain('"# New"');
            expect(leftOut[0]).toContain('"Fresh."');
            expect(leftOut[0]).toContain('To add a section, add an item in the project.');
          }
        },
      );

      const TIP = '::: tip\n\nMine.\n\n:::';
      const SAME = '::: note\n\nMine.\n\n:::';
      it.each([
        ['between two paragraphs', FENCE, 'Alpha begins.', `Alpha begins.\n\n${TIP}`],
        ['below the last paragraph', FENCE, 'Gamma ends.', `Gamma ends.\n\n${TIP}`],
        ['above the first paragraph', FENCE, 'Beta stays.', `${TIP}\n\nBeta stays.`],
        ['with no empty lines', FENCE, 'Alpha begins.', 'Alpha begins.\n\n::: tip\nMine.\n:::'],
        [
          'with a heading in it',
          FENCE,
          'Alpha begins.',
          `Alpha begins.\n\n${TIP.replace('Mine.', '#### Head\n\nMine.')}`,
        ],
        ['with the words of the layout', FENCE, 'Alpha begins.', `Alpha begins.\n\n${SAME}`],
        ['like the layout, at the end of an item', FENCE, 'Beta stays.', `Beta stays.\n\n${SAME}`],
        [
          'in a layout that writes only the last line',
          LAST,
          'Alpha begins.',
          `Alpha begins.\n\n${TIP}`,
        ],
      ])("are no block of the person's own, which comes in: %s", async (_, around, from, to) => {
        const held = await project(around);
        const edit = (await fileOf(held))
          .replace(from, to)
          .replace('Gamma begins.', 'Gamma begins.\n\nNew beside it.');
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([]);
        expect(texts.join(' ')).toContain('Mine.');
        expect(texts[2]).toContain('New beside it.');
        expect(file).toBe(edit);
      });

      it.each([
        ['a split of an item', FENCE, 'Alpha begins.\n\n:::\n\n::: note'],
        ['a last line alone', FENCE, 'Alpha begins.\n\n:::'],
        ['a first line alone', FENCE, 'Alpha begins.\n\n::: note'],
        [
          'a line that the layout writes above and below',
          RULED,
          'Alpha begins.\n\n+++\n\nMine.\n\n+++',
        ],
      ])('stay out between two paragraphs of an item: %s', async (_, around, to) => {
        const held = await project(around);
        const was = await fileOf(held);
        const { leftOut, texts, file } = await takenTwice(held, was.replace('Alpha begins.', to));
        expect(leftOut).toEqual([expect.stringContaining('once more than the format writes it')]);
        expect({ texts, file }).toEqual({ texts: HELD, file: was });
      });

      it.each([
        ['the same line once more', ':::', '":::" can be'],
        ['a new section', ':::\n\n::: note\n\nFresh.\n\n:::', '"Fresh." can be'],
      ])('are a whole block of an item above %s, which stays out', async (_, after, said) => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const edit = was.replace('Beta stays.\n\n:::', `Beta stays.\n\n${TIP}\n\n:::\n\n${after}`);
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([expect.stringMatching(/^a\.md: a change beside "B" /)]);
        expect(leftOut[0]).toContain(said);
        expect(leftOut[0]).not.toContain('Mine.');
        expect(texts).toEqual([HELD[0], 'Beta stays. ::: tip Mine. :::', HELD[2]]);
        expect(file).toBe(was.replace('Beta stays.', `Beta stays.\n\n${TIP}`));
      });

      it('are a whole block of an item, or none of it, above new text between two sections', async () => {
        for (const gap of ['\n\n', '\n']) {
          const held = await project(FENCE);
          const edit = (await fileOf(held)).replace(
            /Beta stays\.\n\n:::\s+/,
            `Beta stays.\n\n${TIP}\n\n:::\n\nFresh.${gap}`,
          );
          expect(edit).toContain('Fresh.');
          const { leftOut, texts } = await takenTwice(held, edit);
          expect(leftOut).not.toEqual([]);
          expect(['Beta stays.', 'Beta stays. ::: tip Mine. :::']).toContain(texts[1]);
        }
      });

      it('are a block of an item beside one with no text', async () => {
        const held = await project(FENCE, ['Alpha begins.\n\nAlpha ends.', '', 'Gamma ends.']);
        const edit = (await fileOf(held)).replace('Alpha begins.', `Alpha begins.\n\n${TIP}`);
        const { leftOut, file } = await takenTwice(held, edit);
        expect({ leftOut, file }).toEqual({ leftOut: [], file: edit });
      });

      it('can start a section below a heading, also between two paragraphs of an item', async () => {
        const held = await project(FENCE);
        const was = await fileOf(held);
        const edit = was.replace('Alpha begins.', `Alpha begins.\n\n# New\n\n${SAME}`);
        const { leftOut, texts, file } = await takenTwice(held, edit);
        expect(leftOut).toEqual([expect.stringContaining('"# New", "::: note", "Mine."')]);
        expect({ texts, file }).toEqual({ texts: HELD, file: was });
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
