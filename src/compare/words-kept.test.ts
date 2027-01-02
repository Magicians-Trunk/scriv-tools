import { describe, expect, it } from 'vite-plus/test';
import { bold, italic, PARA, rtfDocument } from '../../test/rtf-builder.ts';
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
      'two like words, where the marks beside them say which one each side changed',
      'aon <$aon>',
      'one <$aon>',
      'aon <$two>',
      'one <$two>',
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
    [
      'ours joins a word to a paragraph and theirs takes that word away',
      'aa|bb cc',
      'aa bb|cc',
      'aa|cc',
    ],
    [
      'one side takes a word away and the other splits the paragraph before it',
      'old|and old',
      'old|and',
      'old|and|old',
    ],
    [
      'one side puts a paragraph between two that the other joins before one of its own',
      'aa|bb',
      'aa|new words|bb',
      'aa bb|last',
    ],
    [
      'one side types between two like words and the other replaces one of them',
      'aa old old bb',
      'aa old new old bb',
      'aa old last bb',
    ],
    [
      'one side replaces a paragraph that the other joins to the one before it',
      'ab|cd',
      'ab|o0',
      'ab cd|t1',
    ],
    [
      'one side puts a blank paragraph between two that the other joins',
      'aa|bb',
      'aa||bb|cc',
      'aa bb',
    ],
    [
      'one side adds a paragraph beside a blank one and the other moves the blank one',
      'the||the|old',
      '||the||old',
      'the|t1||the|old',
    ],
    [
      'one side moves the end of a paragraph past a word and the other joins like paragraphs there',
      'map old|map|the',
      'map|old map|the',
      'map|map the',
    ],
    [
      'both sides join two paragraphs and one of them types over a word there',
      'map and old|and|and',
      'map and old|and and',
      'map and t0 and|and',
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

/** A text with `*bold*` and `_italic_` words. */
const look = (text: string) =>
  text
    .replaceAll(/\*([^*]+)\*/gu, (_, words: string) => bold(words))
    .replaceAll(/_([^_]+)_/gu, (_, words: string) => italic(words));

describe('a choice of a side in a paragraph with another conflict', () => {
  it.each(['ours', 'theirs'] as const)('moves no new paragraph, for %s', async (choice) => {
    const [base, one, other] = ['aa bb|cc dd', '*aa* bb|new words|cc dd', '_aa_ bb cc dd'] as const;
    for (const [ours, theirs] of [
      [one, other],
      [other, one],
    ] as const) {
      const taken = choice === 'ours' ? ours : theirs;
      expect(await merged([base, look(ours), look(theirs)], choice)).toEqual({
        text: taken.replaceAll(/[*_]/gu, ''),
        reasons: [],
      });
    }
  });
});

describe('a conflict of words in a paragraph that ours splits', () => {
  it('names the nearest edit of ours', async () => {
    const [base, ours, theirs] = [
      'one two|aa|map and old|and|and|bb',
      'one new|aa|map and old|and and|bb',
      'one two|aa|map and t0 and|and|bb',
    ].map((text) => readDocumentText(rtfDocument(text.replaceAll('|', PARA))));
    const { conflicts } = await mergeDocument(PROJECT, base!, ours!, theirs!);
    expect(conflicts[0]).toMatchObject({
      edit: { kind: 'replace', paragraph: 2 },
      over: { kind: 'replace', paragraph: 3 },
    });
  });
});

describe('a merge of a paragraph with thousands of words', () => {
  const words = Array.from({ length: 2100 }, (_, at) => `w${at}`);
  const long = words.join(' ');

  it('has the words of both sides', async () => {
    const texts = [`old ${long}`, `new ${long}`, `old ${long} last`] as const;
    expect(await merged(texts)).toEqual({ text: `new ${long} last`, reasons: [] });
  });

  it('is a conflict where a like word can be the one that went', async () => {
    const texts = [`and and ${long}`, `and ${long}`, `and new and ${long}`] as const;
    const { text, reasons } = await merged(texts);
    expect(text).toBe(texts[1]);
    expect(reasons).not.toEqual([]);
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
