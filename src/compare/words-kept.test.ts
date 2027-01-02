import { describe, expect, it } from 'vite-plus/test';
import { PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { mergeDocument } from './document-merge.ts';
import type { Choice } from './document-merge.ts';
import { plainText } from './text-compare.ts';

const PROJECT = { styles: [], files: memoryFiles() };

type Texts = readonly [base: string, ours: string, theirs: string];

/** Merges three texts with a `|` at each end of a paragraph, and says why what it left is in conflict. */
async function merged(texts: Texts, choice?: Choice) {
  const [base, ours, theirs] = texts.map((text) =>
    readDocumentText(rtfDocument(text.replaceAll('|', PARA))),
  );
  const { document, conflicts } = await mergeDocument(PROJECT, base!, ours!, theirs!, () => choice);
  const words = readParagraphs(PROJECT, document).map(({ text }) => plainText(text));
  return { text: words.join('|'), reasons: conflicts.map(({ reason }) => reason) };
}

describe('a merge of two sides that type and take away words', () => {
  it.each<[string, ...Texts, string]>([
    [
      'a word beside one that the other side takes away',
      'one two three four five',
      'one two new three five',
      'one two three typed four five',
      'one two new three typed five',
    ],
    [
      'a word before one that the other side takes away',
      'The old map is here.',
      'old map is here.',
      'Now The new map is here.',
      'Now new map is here.',
    ],
    [
      'a word beside like words that one side takes away',
      'aa the the ee ff',
      'aa the the ee new ff',
      'aa the ee ff',
      'aa the ee new ff',
    ],
    [
      'a paragraph that one side adds and the other puts in place of another one',
      'one|aa bb cc dd|two',
      'one|old aa xx|aa bb cc dd|two',
      'one|old aa xx|two',
      'one|old aa xx|two',
    ],
    [
      'a word at the end of a paragraph, before one that the other side adds',
      'aa bb|cc dd',
      'aa bb new|cc dd',
      'one aa bb|xx yy|cc dd',
      'one aa bb new|xx yy|cc dd',
    ],
    [
      'a word at the start of the text, after a paragraph that the other side adds',
      'aa bb|cc dd',
      'one aa bb|cc dd',
      'xx yy|aa bb|cc dd',
      'xx yy|one aa bb|cc dd',
    ],
    [
      'a word beside one of two like words that the other side takes among other changes',
      'aa bb the the ee ff',
      'xx bb the ee yy',
      'aa bb the the ee ff zz',
      'xx bb the ee yy zz',
    ],
    [
      'a word after two like words that the other side takes one of among other changes',
      'aa bb the the cc dd',
      'xx bb the cc dd yy',
      'aa bb the the cc zz dd',
      'xx bb the cc zz dd yy',
    ],
    [
      'a word in a short paragraph where each side changes one of the two',
      'The map',
      'Old map',
      'The plan',
      'Old plan',
    ],
    [
      'a paragraph that the other side puts in a part that one side takes words off',
      'Part 3: No.',
      'No.',
      'Part 3: New One two.||No.',
      'New One two.||No.',
    ],
    [
      'a word after one that the other side moves to the next paragraph',
      'aa bb||cc',
      'aa|bb|cc',
      'aa bb new||cc',
      'aa|bb new|cc',
    ],
    [
      'a word on each side of a comma',
      'He left, she stayed.',
      'He left now, she stayed.',
      'He left, but she stayed.',
      'He left now, but she stayed.',
    ],
    [
      'the same word from both sides, before a paragraph that one of them adds',
      'aa bb|cc dd',
      'aa bb new|cc dd',
      'one aa bb new|xx yy|cc dd',
      'one aa bb new|xx yy|cc dd',
    ],
  ])('keeps %s in its place', async (_name, base, ours, theirs, text) => {
    expect(await merged([base, ours, theirs])).toEqual({ text, reasons: [] });
    expect(await merged([base, theirs, ours])).toEqual({ text, reasons: [] });
  });

  it('keeps a word before a full stop and a sentence after it', async () => {
    const texts = ['One here.', 'One here. Two.', 'One here now.'] as const;
    const text = 'One here now. Two.';
    expect(await merged(texts)).toEqual({ text, reasons: [] });
    expect(await merged([texts[0], texts[2], texts[1]])).toEqual({ text, reasons: [] });
  });

  it('never puts a typed word in the new paragraph of the other side', async () => {
    const [base, one, other] = ['map old|map|the', 'map|old map|the', 'map|map the'] as const;
    expect((await merged([base, one, other])).reasons).not.toEqual([]);
    expect(await merged([base, other, one])).toEqual({
      text: 'map|old map|map the',
      reasons: [],
    });
  });

  it('is a conflict where both type other words at one place, and holds the other changes', async () => {
    const texts = ['aa bb cc dd', 'aa bb one cc dd', 'aa two bb two cc dd three'] as const;
    expect(await merged(texts)).toEqual({ text: 'aa two bb one cc dd three', reasons: ['words'] });
    expect(await merged(texts, 'theirs')).toEqual({ text: texts[2], reasons: [] });
  });

  it.each<[string, ...Texts]>([
    [
      'the other side splits the paragraph before the words that one takes away',
      'aa bb cc dd ee',
      'aa bb cc',
      'aa bb cc|dd ee',
    ],
    [
      'the other side joins the paragraph that one takes away',
      'aa bb|cc dd|ee',
      'aa bb|ee',
      'aa bb cc dd|ee',
    ],
    [
      'one side puts a paragraph between two that the other joins',
      'aa bb|cc dd',
      'aa bb|new words|cc dd',
      'aa bb cc dd',
    ],
    [
      'one side types between two like words and the other takes one away',
      'aa the the ee ff',
      'aa the new the ee ff',
      'aa the ee ff',
    ],
    [
      'the same, where both split the paragraph',
      'aa the the ee ff',
      'aa the new the ee|ff',
      'aa the ee|ff',
    ],
    [
      'one side types in one of two like paragraphs and the other takes one away',
      'the|the',
      'the new|the',
      'the',
    ],
    [
      'one side types between some of four like words and the other takes one away',
      'aa the the the the bb cc',
      'aa the new the the the bb dd',
      'aa the the the bb cc',
    ],
  ])('is a conflict where %s', async (_name, base, ours, theirs) => {
    for (const texts of [
      [base, ours, theirs],
      [base, theirs, ours],
    ] as const) {
      const left = await merged(texts);
      expect(left.text).toBe(texts[1]);
      expect(left.reasons).not.toEqual([]);
      expect(await merged(texts, 'ours')).toEqual({ text: texts[1], reasons: [] });
      expect(await merged(texts, 'theirs')).toEqual({ text: texts[2], reasons: [] });
    }
  });
});

describe('a rebase of one document', () => {
  it('reports the conflict of a merge, and gives no edit of theirs there', async () => {
    const [base, ours, theirs] = await Promise.all(
      ['aa bb|cc dd', 'aa bb|new words|cc dd', 'aa bb cc dd'].map(async (words) => {
        const text = words.replaceAll('|', PARA);
        const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }] });
        return { project, documents: projectDocuments(project.dir, project.files) };
      }),
    );
    const versions = { base: base!, ours: ours!, theirs: theirs! };
    const { edits, conflicts } = await rebaseDocument(versions, 'A', 'content');
    expect(edits).toEqual([]);
    expect(conflicts.map(({ reason }) => reason)).toContain('words');
  });
});
