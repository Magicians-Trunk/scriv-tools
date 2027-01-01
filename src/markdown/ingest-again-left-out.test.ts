import { describe, expect, it } from 'vite-plus/test';
import {
  again,
  changeLast,
  exclude,
  SECTION_GAPS,
  SECTIONS,
  taken,
  trash,
  wrapped,
} from '../../test/ingest-again.ts';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { compiled, titledTexts } from '../../test/ingested-folder.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

describe.each(SECTION_GAPS)(
  'ingestByRules again: items that the compile leaves out, with $gap between sections',
  ({ gap, make }) => {
    it.each([
      ['excluded from the compile', exclude, undefined],
      ['in the Trash', trash, undefined],
      ['excluded from the compile', exclude, titledTexts],
      ['in the Trash', trash, titledTexts],
    ])('adds no text again that an item holds that is %s', async (where, change, layouts) => {
      const project = await taken({ 'a.md': SECTIONS }, layouts, make);
      const id = await changeLast(project, change);
      const result = await again(project);
      expect(result).toMatchObject({ newItems: 0, changedItems: 0, leftOut: [] });
      expect(result.files).toEqual({ 'a.md': '# A\n\nFirst words.\n' });
      expect(result.standing).toEqual([
        `a.md: it holds the text of "${layouts ? 'B' : ''}" [${id}], which is ${where}. So the ingest does not add that text again.`,
      ]);
    });

    const OTHER = 'which stay out too: ';
    // With no title, other words in the paragraph are text of the item before it. A single return joins them.
    const BESIDE =
      gap === 'a single return'
        ? 'a project can\'t keep "Note: New words." apart'
        : 'the text of "A"';
    it.each<[string, Partial<LayoutDesign>, string]>([
      [
        'a title before the text, in its paragraph',
        { titles: false, prefix: '**<$title>**\n' },
        `${OTHER}"B New words."`,
      ],
      [
        'text before and after it',
        { prefix: '::: note\n\n', suffix: '\n\n:::' },
        `${OTHER}"New words."`,
      ],
      ['words before the text alone', { titles: false, prefix: 'Note: ' }, BESIDE],
    ])('adds no text again of such an item whose layout writes %s', async (_, around, named) => {
      const project = await taken({ 'a.md': SECTIONS }, titledTexts, make);
      await wrapped(await openInMemory(project.dir, project.files), around);
      const full = (await compiled(project))['a.md']!;
      const id = await changeLast(project, exclude);
      const files = await compiled(project);
      const same = await again(project, { 'a.md': full });
      expect(same).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files });
      expect(same.standing).toEqual([expect.stringContaining(`[${id}], which is excluded`)]);
      const other = await again(project, { 'a.md': full.replace('Second', 'New') });
      expect(other).toMatchObject({ standing: [], newItems: 0, changedItems: 0, files });
      expect(other.leftOut).toEqual([expect.stringContaining(named)]);
    });

    it.each([
      ['bold text and code', 'Second **words** and `code`.'],
      ['a hard line break', 'Second  \nwords.'],
      ['a picture', 'Second ![words](https://example.com/a.png).'],
      ['HTML', 'Second <b>words</b>.'],
    ])(
      'adds no text again of such an item with %s beside the words of its layout',
      async (_, text) => {
        const project = await taken(
          { 'a.md': SECTIONS.replace('Second words.', text) },
          titledTexts,
          make,
        );
        const around = { titles: false, prefix: 'Note: ' };
        await wrapped(await openInMemory(project.dir, project.files), around);
        const full = (await compiled(project))['a.md']!;
        await changeLast(project, exclude);
        const files = await compiled(project);
        const result = await again(project, { 'a.md': full });
        expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files });
        expect(result.standing).toHaveLength(1);
      },
    );

    it.each<[string, Partial<LayoutDesign>]>([
      ['no words', { titles: false }],
      ['words around the text', { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' }],
    ])(
      'names each of two such items side by side where the layout writes %s',
      async (_, around) => {
        const text = `${SECTIONS}\n# C\n\nThird words.\n`;
        const project = await taken({ 'a.md': text }, titledTexts, make);
        await wrapped(await openInMemory(project.dir, project.files), around);
        const full = (await compiled(project))['a.md']!;
        const id = await changeLast(project, (item, binder) => {
          exclude(item);
          exclude(flatten(binder).find(({ title }) => title === 'B')!);
        });
        const files = await compiled(project);
        expect(files['a.md']).not.toContain('Second');
        const result = await again(project, { 'a.md': full });
        expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files });
        expect(result.standing).toEqual([
          expect.stringContaining('the text of "B"'),
          expect.stringContaining(`the text of "C" [${id}]`),
        ]);
      },
    );

    it('adds no heading again that is the title of such an item where the layout writes none', async () => {
      const project = await taken({ 'a.md': SECTIONS }, titledTexts, make);
      const id = await changeLast(project, exclude);
      await wrapped(await openInMemory(project.dir, project.files), { titles: false });
      const result = await again(project, { 'a.md': 'First words.\n\n# B\n\nSecond words.\n' });
      expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
      expect(result.standing).toEqual([expect.stringContaining(`the text of "B" [${id}]`)]);
    });

    it('names a change where a new replacement runs across the edge of a layout', async () => {
      const project = await taken({ 'a.md': SECTIONS }, titledTexts, make);
      const opened = await openInMemory(project.dir, project.files);
      opened.compileSettings!.projectSettings.replacements = [{ replace: '\n\nF', with: 'Z' }];
      await saveProject(opened, {});
      const before = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': `${SECTIONS}\nMore.\n` });
      expect(result).toMatchObject({ newItems: 0, changedItems: 1 });
      expect(result.files).toEqual({ 'a.md': `${before}\nMore.\n` });
      expect(result.leftOut).toEqual([
        expect.stringContaining("a change to the layout's text"),
        expect.stringContaining('a change to the title of "A"'),
      ]);
    });

    it('takes new text in that has the words of such an item elsewhere in the file', async () => {
      const text = `${SECTIONS}\nYes.\n\n# C\n\nThird words.\n`;
      const project = await taken({ 'a.md': text }, titledTexts, make);
      await changeLast(project, (_item, binder) => {
        exclude(flatten(binder).find(({ title }) => title === 'B')!);
      });
      const now = text.replace('First words.\n', 'First words.\n\nYes.\n\nNew words.\n');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
      expect(result.standing).toEqual([expect.stringContaining('the text of "B"')]);
      expect(result.files['a.md']).toMatch(/First words\.\n\nYes\.\n\nNew words\.\n+# C/);
    });

    it('takes a paragraph in that has a few of the words of such an item alone', async () => {
      const project = await taken({ 'a.md': `${SECTIONS}\nYes.\n\nNo.\n` }, titledTexts, make);
      await changeLast(project, exclude);
      const result = await again(project, { 'a.md': '# A\n\nFirst words.\n\nYes.\n' });
      expect(result).toMatchObject({ leftOut: [], standing: [], changedItems: 1 });
      expect(result.files).toEqual({ 'a.md': '# A\n\nFirst words.\n\nYes.\n' });
    });

    it('adds no footnote again that such an item holds', async () => {
      const project = await taken(
        { 'a.md': `${SECTIONS}\nNoted[^a].\n\n[^a]: A note.\n` },
        undefined,
        make,
      );
      const id = await changeLast(project, exclude);
      const result = await again(project);
      expect(result).toMatchObject({ newItems: 0, changedItems: 0, leftOut: [] });
      expect(result.standing).toEqual([expect.stringContaining(`it holds the text of "" [${id}]`)]);
    });

    it('names the other words that the file has in such a part', async () => {
      const project = await taken({ 'a.md': SECTIONS }, undefined, make);
      await changeLast(project, exclude);
      const result = await again(project, { 'a.md': `${SECTIONS}\nMore words.\n` });
      expect(result).toMatchObject({ newItems: 0, changedItems: 0, standing: [] });
      expect(result.leftOut).toEqual([
        expect.stringContaining(
          'The file has other words there, which stay out too: "More words.".',
        ),
      ]);
    });

    it('names the words that went from such a part, and keeps them in the item', async () => {
      const project = await taken({ 'a.md': `${SECTIONS}\nMore words.\n` }, undefined, make);
      await changeLast(project, exclude);
      const result = await again(project, { 'a.md': SECTIONS });
      expect(result).toMatchObject({ newItems: 0, changedItems: 0, standing: [] });
      expect(result.leftOut).toEqual([
        expect.stringContaining(
          'The file lacks these words of the item, which the item keeps: "More words.".',
        ),
      ]);
    });

    it('says nothing of such a part that the file lacks too', async () => {
      const project = await taken({ 'a.md': SECTIONS }, undefined, make);
      await changeLast(project, exclude);
      const result = await again(project, { 'a.md': '# A\n\nOther words.\n' });
      expect(result).toMatchObject({
        leftOut: [],
        standing: [],
        files: { 'a.md': '# A\n\nOther words.\n' },
      });
    });

    it('keeps such a part between two that stay apart from them', async () => {
      const project = await taken({ 'a.md': SECTIONS }, titledTexts, make);
      const id = await changeLast(project, exclude);
      const result = await again(project, { 'a.md': `${SECTIONS}\n# C\n\nThird words.\n` });
      expect(result.standing).toEqual([expect.stringContaining(`[${id}], which is excluded`)]);
      expect(result.files).toEqual({ 'a.md': '# A\n\nFirst words.\n' });
    });

    it('brings a change beside such a part back', async () => {
      const project = await taken({ 'a.md': SECTIONS }, undefined, make);
      await changeLast(project, exclude);
      const result = await again(project, { 'a.md': SECTIONS.replace('First', 'Other') });
      expect(result.files).toEqual({ 'a.md': '# A\n\nOther words.\n' });
      expect(result.leftOut).toEqual([]);
      expect(result.standing).toHaveLength(1);
    });
  },
);
