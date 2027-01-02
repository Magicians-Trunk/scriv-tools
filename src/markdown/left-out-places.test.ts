import { describe, expect, it } from 'vite-plus/test';
import { filtered } from '../../test/compile-project.ts';
import { again, exclude, itemsOf, taken, trash, wrapped } from '../../test/ingest-again.ts';
import type { LayoutDesign, Leaves } from '../../test/ingest-again.ts';
import { compiled, inUse, titledTexts } from '../../test/ingested-folder.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { typed, TYPED_GAPS, without } from '../../test/typed-sections.ts';
import { draftFolder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

const THREE = ['First.', 'Second.', 'Third.'];

describe('an item that the compile leaves out, which a line break joins to the text beside it', () => {
  it.each<[string, string[], number[], string]>([
    ['the last one', ['First.', 'Second.'], [1], 'First.'],
    ['one between two', THREE, [1], 'First.  \nThird.'],
    ['the first one', THREE, [0], 'Second.  \nThird.'],
    ['two side by side', THREE, [0, 1], 'Third.'],
    ['each one but the one between', THREE, [0, 2], 'Second.'],
    ['one of two lines', ['First.', 'a\nb', 'Third.'], [1], 'First.  \nThird.'],
    ['one of two paragraphs', ['First.', 'a\n\nb', 'Third.'], [1], 'First.  \nThird.'],
    ['one of three paragraphs', ['First.', 'a\n\nb\n\nc', 'Third.'], [1], 'First.  \nThird.'],
  ])('is not added again: %s', async (_, texts, out, now) => {
    const project = await typed(texts);
    const full = (await compiled(project))['a.md']!;
    expect(full).toContain('  \n');
    expect(await without(project, out)).toBe(now);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': now }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(out.length);
    expect(result.standing.join()).toContain('is excluded from the compile');
  });

  it('stays out beside an edit, which comes in', async () => {
    const project = await typed(THREE);
    const full = (await compiled(project))['a.md']!;
    await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace('First', 'Other') });
    const files = { 'a.md': 'Other.  \nThird.' };
    expect(result).toMatchObject({ files, leftOut: [], changedItems: 1 });
    expect(result.standing).toHaveLength(1);
    expect(await again(project)).toMatchObject({ files, leftOut: [], changedItems: 0 });
  });

  it('stays out beside edits on both sides of it', async () => {
    const project = await typed(THREE);
    const full = (await compiled(project))['a.md']!;
    await without(project, [1]);
    const now = full.replace('First', 'Other').replace('Third', 'Last');
    const result = await again(project, { 'a.md': now });
    expect(result.files).toEqual({ 'a.md': 'Other.  \nLast.' });
    expect(result.standing).toHaveLength(1);
  });

  it.each([
    ['the last paragraph', 'b'],
    ['the first paragraph', 'a'],
  ])('names the item and the words where the file has others for %s', async (_, gone) => {
    const project = await typed(['First.', 'a\n\nb', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    const was = await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace(gone, 'New.') });
    expect(result).toMatchObject({ files: { 'a.md': was }, changedItems: 0, standing: [] });
    expect(result.leftOut).toEqual([expect.stringContaining('the text of "B"')]);
    expect(result.leftOut[0]).toContain(
      `stay out too: "New.". The file lacks these words of the item, which the item keeps: "${gone}".`,
    );
  });

  it('names the paragraph that the file lacks at its end', async () => {
    const project = await typed(['First.', 'a\n\nb']);
    expect(await compiled(project)).toEqual({ 'a.md': 'First.  \na\n\nb' });
    await without(project, [1]);
    const result = await again(project, { 'a.md': 'First.  \na' });
    expect(result).toMatchObject({ files: { 'a.md': 'First.' }, changedItems: 0 });
    expect(result.leftOut).toEqual([expect.stringContaining('which the item keeps: "b".')]);
  });

  it.each([
    ['in another line', (file: string) => file.replace('Third', 'The third')],
    ['in the line above', (file: string) => file.replace('Hi', 'Hey')],
  ])('keeps the same words of another item, with an edit %s', async (_, edit) => {
    const project = await typed(['Hi.  \nYes.', 'Yes.', 'Third.']);
    const was = await without(project, [1]);
    const now = edit(was);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ files: { 'a.md': now }, leftOut: [], standing: [] });
  });

  it('takes the words of the item out, and not the same words of another item', async () => {
    const project = await typed(['Hi.  \nYes.', 'Yes.', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    const was = await without(project, [1]);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': was }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(1);
  });

  it('takes the words out where the item had them, after the same words of another item', async () => {
    const project = await typed(['Hi.  \nYes.', 'Third.', 'Yes.']);
    const full = (await compiled(project))['a.md']!;
    expect(full).toBe('Hi.  \nYes.  \nThird.  \nYes.');
    const was = await without(project, [2]);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': was }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(1);
  });

  it('says nothing of an item with no words', async () => {
    const project = await typed(['First.  \nmore', '', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    expect(await without(project, [1])).toBe(full);
    const now = full.replace('First', 'Other');
    expect(await again(project, { 'a.md': now })).toMatchObject({
      files: { 'a.md': now },
      leftOut: [],
      standing: [],
    });
  });

  it('is not added again between two whose layout writes words before the text', async () => {
    const project = await typed(THREE, { prefix: 'Note: ' });
    const full = (await compiled(project))['a.md']!;
    expect(full).toBe('Note: First.  \nNote: Second.  \nNote: Third.');
    await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace('First', 'Other') });
    const files = { 'a.md': 'Note: Other.  \nNote: Third.' };
    expect(result).toMatchObject({ files, leftOut: [], changedItems: 1 });
    expect(result.standing).toHaveLength(1);
  });

  it('takes a new line in that starts as the layout starts a section, as the file has it', async () => {
    const project = await typed(['First.'], { prefix: 'Note: ' });
    const files = { 'a.md': 'Note: First.  \nNote: New.' };
    expect(await again(project, files)).toMatchObject({ files, leftOut: [], changedItems: 1 });
    expect(await again(project)).toMatchObject({ files, leftOut: [], changedItems: 0 });
  });
});

describe('a new paragraph beside new words for the next section', () => {
  it('comes in with them, where a line break tells the two sections apart', async () => {
    const project = await typed(THREE);
    const now = 'First.\n\nNew.  \nOther.  \nThird.';
    expect(await again(project, { 'a.md': now })).toMatchObject({ changedItems: 2, leftOut: [] });
    expect(await itemTexts(project)).toEqual(['First. New.', 'Other.', 'Third.']);
    expect(await again(project, { 'a.md': now })).toMatchObject({ changedItems: 0, leftOut: [] });
  });

  it('stays out with them where nothing does, and no item loses its words', async () => {
    const project = await typed(THREE, {}, inUse);
    const now = 'First.\n\nNew.\n\nOther.\n\nThird.';
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ changedItems: 0 });
    expect(result.leftOut).toEqual([
      expect.stringMatching(/The words can be of \[.*\] or of \[.*\], and nothing tells which\./),
    ]);
    expect(await itemTexts(project)).toEqual(THREE);
  });
});

/** The file with other words for the second item. */
const otherSecond = (file: string) => file.replace('Second.', 'Other.');

/** The file with more words in the third item. */
const moreThird = (file: string) => file.replace('Third.', 'Third. More.');

describe.each(TYPED_GAPS)(
  'a change beside an item that the compile leaves out, with $gap between sections',
  ({ make, between }) => {
    /** A project of typed texts, and what an ingest of a file does, which a second one does not change. */
    async function changing(
      texts: readonly string[],
      out: readonly number[],
      edit: string | ((file: string) => string),
      around: Partial<LayoutDesign> = {},
      leave: Leaves = exclude,
    ) {
      const project = await typed(texts, around, make);
      const full = (await compiled(project))['a.md']!;
      const was = await without(project, out, leave);
      const now = typeof edit === 'string' ? edit : edit(full);
      const result = await again(project, { 'a.md': now });
      const next = await again(project, { 'a.md': now });
      expect(next).toMatchObject({ changedItems: 0, files: result.files, leftOut: result.leftOut });
      return { ...result, was };
    }
    const NOTE = { prefix: 'Note: ' };
    const joined = (...lines: string[]) => lines.join(between);

    it.each([
      ['an edit below the last one', 'Third.', 'Third. More.', 0, 'Note: Second.'],
      ['an edit right beside one', 'Second.', 'Second. More.', 0, 'Note: Third.'],
      ['an edit above the last one', 'First.', 'First. More.', 2, 'Note: Second.'],
    ])('goes to its own item: %s', async (_, was, now, out, other) => {
      const result = await changing(THREE, [out], (file) => file.replace(was, now), NOTE);
      expect(result).toMatchObject({ changedItems: 1, leftOut: [] });
      expect(result.files).toEqual({ 'a.md': result.was.replace(was, now) });
      expect(result.files['a.md']).toContain(other);
      expect(result.standing).toHaveLength(1);
    });

    it('comes in where the file holds no line of the item, and a line names both', async () => {
      const result = await changing(THREE, [1], otherSecond);
      const files = { 'a.md': joined('First.', 'Other.', 'Third.') };
      expect(result).toMatchObject({ changedItems: 1, files, leftOut: [] });
      expect(result.standing).toEqual([
        expect.stringMatching(
          /^a\.md: "Other\." counts as text of "A" \[.*\]\. The file holds no line of "B" \[.*\], which is excluded from the compile\. If it is other words of that item, move it there in the project\.$/,
        ),
        expect.stringMatching(
          /^a\.md: "Other\." can be the end of "A" \[.*\] or the start of "C" /,
        ),
      ]);
    });

    it('stays out where the layout tells that it is in the item that is left out', async () => {
      const result = await changing(THREE, [1], otherSecond, NOTE);
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': result.was } });
      expect(result.leftOut).toEqual([expect.stringContaining('stay out too: "Note: Other."')]);
    });

    it('stays out right above the line of the item that is left out, and names both', async () => {
      const edit = joined('First.', 'New.', 'Second.', 'Third.');
      const result = await changing(THREE, [1], edit);
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': result.was } });
      expect(result.leftOut).toEqual([
        expect.stringMatching(
          /^a\.md: "New\." stays out\. Nothing tells whether it is new text of "A" /,
        ),
      ]);
      expect(result.standing).toEqual([expect.stringContaining('the text of "B"')]);
    });

    it('comes in above the first item that compiles, and a line names each that it can be of', async () => {
      const edit = joined('New.', 'Other.', 'Third.');
      const result = await changing(THREE, [0, 1], edit);
      expect(result).toMatchObject({ changedItems: 1, files: { 'a.md': edit }, leftOut: [] });
      expect(result.standing).toEqual([
        expect.stringMatching(
          /^a\.md: "New\.", "Other\." count as text of "C" \[.*\]\. The file holds no line of "A" \[.*\], which is .*, or of "B" \[/,
        ),
      ]);
    });

    it('comes in where it takes the place of each line beside the item, which a line names', async () => {
      const result = await changing(THREE, [1], joined('1st.', '3rd.'));
      const files = { 'a.md': joined('1st.', '3rd.') };
      expect(result).toMatchObject({ files, changedItems: 2, leftOut: [] });
      expect(result.standing).toEqual([
        expect.stringMatching(/^a\.md: "1st\.", "3rd\." count as text of "A" /),
      ]);
    });

    it.each<[string, Leaves, string[], string[]]>([
      ['one paragraph', trash, ['Second.'], ['Second.']],
      ['several paragraphs', exclude, ['a\n\nb\n\nc'], ['b', 'c']],
    ])(
      'stays out where the layout tells that it is in the place of %s',
      async (_, leave, [second], lacks) => {
        const edit = joined('Note: First.', 'Note: Other.', 'Note: Third.');
        const texts = ['First.', second!, 'Third.'];
        const result = await changing(texts, [1], edit, NOTE, leave);
        expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': result.was } });
        expect(result.leftOut).toEqual([expect.stringContaining('stay out too: "Note: Other."')]);
        expect(result.leftOut[0]).toContain(lacks.map((words) => `"${words}"`).join(', '));
      },
    );

    it('stays out as one line in the place of six paragraphs, beside another item left out', async () => {
      const texts = ['First.', 'a\n\nb\n\nc\n\nd\n\ne\n\nf', 'Third.'];
      const edit = joined('Note: First.', 'Note: Other.', 'Note: Third.');
      const result = await changing(texts, [1, 2], edit, NOTE);
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': result.was } });
      expect(result.leftOut).toEqual([expect.stringContaining('stay out too: "Note: Other."')]);
      expect(result.standing).toEqual([expect.stringContaining('the text of "C"')]);
    });

    it('comes in beside other new lines there, and a line names the item', async () => {
      const edit = joined('Xx.', 'Yy.', 'Zz.');
      const result = await changing(THREE, [1], edit);
      expect(result).toMatchObject({ changedItems: 2, files: { 'a.md': edit }, leftOut: [] });
      expect(result.standing[0]).toContain('The file holds no line of "B"');
    });

    it('stays out where the one item that compiles has no words', async () => {
      const result = await changing(['', 'Second.'], [1], 'New.');
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': result.was } });
      expect(result.leftOut).toEqual([
        expect.stringContaining('it belongs to no item. To keep the'),
      ]);
    });

    it('takes the place of the first item, whose layout writes words, as the file has it', async () => {
      const project = await typed(THREE, NOTE, make);
      const was = (await compiled(project))['a.md']!;
      const now = joined('New.', 'Note: Second.', 'Note: Third.');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': was } });
    });

    it('goes to the item whose layout writes words before and after its text', async () => {
      const project = await typed(THREE, { prefix: 'Say ', suffix: ' so.' }, make);
      const now = (await compiled(project))['a.md']!.replace('Second', '2nd');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ files: { 'a.md': now }, changedItems: 1, leftOut: [] });
    });

    it.each([
      ['right below the item above', []],
      ['with new text above it, which a line names', ['New.']],
    ])('comes in %s, as a new section in the place of the item', async (_, above) => {
      const own = ['First.', ...above].join(between);
      const edit = joined(`${own}\n\n# D\n\nMore.`, 'Third.');
      const result = await changing(THREE, [1], edit);
      expect(result).toMatchObject({ files: { 'a.md': edit }, leftOut: [] });
      expect(result.standing.join()).toContain(above.map(() => '"New." counts as').join());
    });

    it('goes to its own item beside one in the Trash whose title has its number', async () => {
      const text = '# A\n\nFirst.\n\n# B\n\nSecond.\n\n# C\n\nThird.\n';
      const project = await taken({ 'a.md': text }, titledTexts, make);
      await wrapped(await openInMemory(project.dir, project.files), { titlePrefix: '<$hn> ' });
      const full = (await compiled(project))['a.md']!;
      const was = await without(project, [2], trash);
      const result = await again(project, { 'a.md': full.replace('Second', '2nd') });
      expect(result).toMatchObject({
        leftOut: [],
        files: { 'a.md': was.replace('Second', '2nd') },
      });
      expect(result.standing).toEqual([expect.stringContaining('which is in the Trash')]);
    });

    it('says nothing of an item in the Trash that the file has no more', async () => {
      const text = '# A\n\nFirst.\n\n# B\n\nSecond.\n';
      const project = await taken({ 'a.md': text }, titledTexts, make);
      const was = await without(project, [1], trash);
      const now = was.replace('First', '1st');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ files: { 'a.md': now }, leftOut: [], standing: [] });
    });

    it('goes to its own item beside two in the Trash', async () => {
      const edit = joined('First. More.', 'Second.', 'Third.');
      const result = await changing(THREE, [1, 2], edit, {}, trash);
      expect(result).toMatchObject({ files: { 'a.md': 'First. More.' }, leftOut: [] });
      expect(result.standing).toHaveLength(2);
    });

    it('takes no text in of an item in the Trash that the file has first', async () => {
      const edit = joined('Second.', 'First.', 'Third.');
      const result = await changing(THREE, [1], edit, {}, trash);
      expect(result).toMatchObject({ files: { 'a.md': result.was }, leftOut: [] });
      expect(result.standing).toEqual([expect.stringContaining('which is in the Trash')]);
    });

    it('stays out where one line has the place of two whole items, and names both', async () => {
      const project = await typed(THREE, {}, make);
      const was = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': joined('Other.', 'Third.') });
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': was } });
      expect(result.leftOut[0]).toMatch(/The words can be of \[.*\] or of \[.*\], and nothing/);
    });

    it('goes to the item between its text and what its layout writes above it', async () => {
      const project = await typed(THREE, { prefix: '::: note\n\n' }, make);
      const was = (await compiled(project))['a.md']!;
      const now = was.replace('::: note', '::: note\n\nNew.');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ files: { 'a.md': now }, changedItems: 1, leftOut: [] });
      expect(await itemTexts(project)).toEqual(['New. First.', 'Second.', 'Third.']);
    });

    it('goes to the item whose layout writes lines around its text, in one paragraph', async () => {
      const project = await typed(THREE, { prefix: 'Say\n', suffix: '\nEnd.' }, make);
      const was = (await compiled(project))['a.md']!;
      const now = was.replace('Second.', '2nd.');
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ files: { 'a.md': now }, changedItems: 1, leftOut: [] });
      expect(await itemTexts(project)).toEqual(['First.', '2nd.', 'Third.']);
    });

    it('takes no words out of an item whose footnote alone the file has still', async () => {
      const text = '# A\n\nSee here.\n\n# B\n\nGo there[^b].\n\n# C\n\nThird.\n\n[^b]: Note b.\n';
      const project = await taken({ 'a.md': text }, titledTexts, make);
      await wrapped(await openInMemory(project.dir, project.files), { titles: false });
      const was = await without(project, [1]);
      const before = await itemTexts(project);
      const now = `${was.trimEnd()}\n\n[^b]: Note b.\n`;
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': was } });
      expect(await itemTexts(project)).toEqual(before);
    });

    it('goes to its own item beside one in the Trash', async () => {
      const result = await changing(THREE, [1], moreThird, {}, trash);
      const files = { 'a.md': joined('First.', 'Third. More.') };
      expect(result).toMatchObject({ files, leftOut: [] });
      expect(result.standing).toEqual([expect.stringContaining('which is in the Trash')]);
    });

    it('goes to the last of the items with the same words, and not to the one left out', async () => {
      const texts = ['First.', 'Yes.', 'Third.', 'Yes.'];
      const result = await changing(texts, [1], (file) => file.replace(/Yes\.$/, 'Yes. More.'));
      expect(result.files).toEqual({ 'a.md': joined('First.', 'Third.', 'Yes. More.') });
      expect(result).toMatchObject({ leftOut: [] });
    });

    it.each([
      ['an edit of the next item', '3rd.'],
      ['no edit', 'Third.'],
    ])('keeps the paragraphs of the item out beside %s', async (_, now) => {
      const texts = ['First.', 'P1.\n\nP2.\n\nP3.', 'Third.'];
      const result = await changing(texts, [1], (file) => file.replace('Third.', now));
      expect(result.files).toEqual({ 'a.md': joined('First.', now) });
      expect(result.leftOut).toEqual([]);
      expect(result.standing).toHaveLength(1);
    });

    it.each([
      ['a code block', '```\na  \nYes.  \nb\n```'],
      ['a quote', '> a\n> \n> Yes.'],
    ])('takes %s in that holds the words of the item', async (_, block) => {
      const project = await typed(['First.', 'Yes.', 'Third.'], {}, make);
      const was = await without(project, [1]);
      const now = `${was}\n\n${block}`;
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ leftOut: [], standing: [], changedItems: 1 });
      expect(result.files['a.md']!.trimEnd()).toBe(now);
    });

    it('takes the edits of two sections side by side in, at once', async () => {
      const project = await typed(THREE, NOTE, make);
      const now = `${joined('Note: First.', 'Note: 2nd.', 'Note: 3rd.')}  \nC2.`;
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ changedItems: 2, leftOut: [], files: { 'a.md': now } });
      expect(await again(project, { 'a.md': now })).toMatchObject({ changedItems: 0, leftOut: [] });
    });

    it('keeps a line that went where two items have it side by side, and names both', async () => {
      const project = await typed(['a\n\nYes.', 'Yes.\n\nb'], {}, make);
      const was = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': 'a\n\nYes.\n\nb' });
      expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': was } });
      expect(result.leftOut).toEqual([
        expect.stringMatching(
          /"Yes\." went from the file, and "A" \[.*\] and "B" \[.*\] have those words/,
        ),
      ]);
    });

    it('takes out no words of an item beside a paragraph and a table of the one left out', async () => {
      const table = '| a | b |\n| :-- | :-- |\n| c | d |';
      const file = `# A\n\nOne.\n\n# B\n\nBee.\n\n${table}\n\n# C\n\nThree.\n`;
      const project = await taken({ 'a.md': file }, titledTexts, make);
      await wrapped(await openInMemory(project.dir, project.files), { titles: false, ...NOTE });
      const full = (await compiled(project))['a.md']!;
      const files = { 'a.md': await without(project, [1]) };
      const result = await again(project, { 'a.md': full });
      expect(result).toMatchObject({ files, changedItems: 0, leftOut: [] });
      expect(result.standing).toEqual([expect.stringContaining('the text of "B"')]);
    });

    it.each([
      ['a contents filter leaves out', 'Page'],
      ['a contents filter leaves out, below a document of metadata', 'Metadata'],
    ])('goes to its own item beside one that %s', async (_, title) => {
      const project = await typed(THREE, {}, make);
      const full = (await compiled(project))['a.md']!;
      const { id } = (await itemsOf(project, 'a.md'))[1]!;
      const opened = await openInMemory(project.dir, project.files);
      draftFolder(opened).children[0]!.title = title;
      opened.collections.push({
        id: 'L',
        type: 'Arbitrary',
        title: 'Left',
        color: [0.5, 0.5, 0.5],
        binderIds: [id],
      });
      filtered({ state: 'On', exclude: true, type: 'Collection', collectionId: 'L' })(
        opened.compileSettings!,
      );
      await saveProject(opened, {});
      expect(await compiled(project)).toEqual({ 'a.md': joined('First.', 'Third.') });
      const result = await again(project, { 'a.md': full.replace('Third.', 'Third. More.') });
      const files = { 'a.md': joined('First.', 'Third. More.') };
      expect(result).toMatchObject({ files, changedItems: 1, leftOut: [] });
      expect(result.standing).toEqual([expect.stringContaining('the text of "B"')]);
    });

    const LINKED =
      '# A\n\nSee here.\n\n# B\n\nGo [two](https://two.test) there[^b].\n\n# C\n\nThird[^c].\n\n[^b]: Note b.\n\n[^c]: Note c.\n';
    it.each<[string, string, string, string]>([
      ['a footnote', 'Note c.', 'Note see.', 'Note see.'],
      ['the words beside a footnote', 'Third', '3rd', '3rd'],
      ['a new link', 'Third', 'Third [two](https://two.test)', 'Third [two](https://two.test)'],
      ['a new section', 'Third', 'Third.\n\n# D\n\nFourth', '# D'],
    ])('goes to its own item in %s beside notes and links', async (_, was, now, held) => {
      const project = await taken({ 'a.md': LINKED }, titledTexts, make);
      await wrapped(await openInMemory(project.dir, project.files), { titles: false });
      const full = (await compiled(project))['a.md']!;
      const own = await without(project, [1]);
      const [, before] = await itemTexts(project);
      const result = await again(project, { 'a.md': full.replace(was, now) });
      expect(result.files).toEqual({ 'a.md': own.replace(was, now) });
      expect(result.files['a.md']).toContain(held);
      expect(result.leftOut).toEqual([]);
      expect((await itemTexts(project))[1]).toBe(before);
    });

    it('stays out as a new section below the one that is left out', async () => {
      const text = '# A\n\nFirst.\n\n# B\n\nSecond.\n';
      const project = await taken({ 'a.md': text }, titledTexts, make);
      const own = await without(project, [1]);
      const result = await again(project, { 'a.md': `${text}\n# C\n\nThird.\n` });
      expect(result).toMatchObject({ files: { 'a.md': own }, changedItems: 0, newItems: 0 });
      expect(result.leftOut).toEqual([
        expect.stringContaining('"# C", "Third." stay out. Nothing tells whether they are new'),
      ]);
    });

    it('is named where it changes the number of a list item alone', async () => {
      const project = await taken({ 'a.md': 'One.\n\n1. a\n2. b\n\nTwo.\n' }, undefined, make);
      const was = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': was.replace('2. b', '5. b') });
      expect(result).toMatchObject({ files: { 'a.md': was }, changedItems: 0, leftOut: [] });
      expect(result.writtenOtherwise).toEqual([
        'a.md: The compile writes the number 2 for "b", which the file numbers 5.',
      ]);
    });
  },
);
