import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { mergeDocument } from '../compare/document-merge.ts';
import { projectDocuments } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import type { ListLevel } from '../rtf/rich-text.ts';
import { alignLists, listRuns } from './list-runs.ts';

/** The levels of the lists that the documents have: numbers with letters, or with bullets, inside. */
const KINDS = { letters: [0, 4], bullets: [0, 23] } as const;

/** A paragraph: its list and level, or none for text. */
type Place = readonly [list: number, level: number] | undefined;

/** The first level of a list of the fixture, with another number format. */
const levelOf = (level: ListLevel, numberFormat: number): ListLevel => ({
  ...level,
  numberFormat,
  numberFormatN: numberFormat,
  text: { ...level.text, parts: numberFormat === 23 ? ['•'] : [{ level: 0 }, '.'] },
});

/** A document with a paragraph at each place, in lists numbered from 1 of these kinds. */
async function documentOf(places: readonly Place[], kinds: readonly (keyof typeof KINDS)[]) {
  const text = places.map((_, at) => `w${at}`).join(PARA);
  const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }] });
  const read = await projectDocuments(project.dir, project.files).promises.text('A');
  const [list] = read.lists;
  const document: DocumentText = {
    ...read,
    lists: kinds.map((kind, at) => ({
      ...list!,
      id: at + 1,
      levels: KINDS[kind].map((format) => levelOf(list!.levels[0]!, format)),
    })),
    listOverrides: kinds.map((_, at) => ({ listId: at + 1, count: 0, override: at + 1 })),
    paragraphs: read.paragraphs.map((paragraph, at) => {
      const place = places[at];
      return place === undefined
        ? paragraph
        : {
            ...paragraph,
            format: { ...paragraph.format, list: { override: place[0], level: place[1] } },
            marker: [{ text: '\t1.\t', format: {} }],
          };
    }),
  };
  return { project, document };
}

/** The list of each paragraph, or none. */
const listsOf = ({ paragraphs }: DocumentText) =>
  paragraphs.map(({ format }) => format.list?.override);

const NOTHING = { shared: new Set<number>(), beside: new Set<string>() };

describe('alignLists', () => {
  it('keeps lists that stood side by side, or on both sides of a paragraph', async () => {
    const places = [[1, 0], [2, 0], undefined, [1, 0]] as const;
    const { document } = await documentOf(places, ['bullets', 'bullets']);
    alignLists(document, listRuns(document));
    expect(listsOf(document)).toEqual([1, 2, undefined, 1]);
  });

  it('makes them one list in each run where a change put them so', async () => {
    const places = [[1, 0], [2, 0], undefined, [1, 0]] as const;
    const { document } = await documentOf(places, ['bullets', 'bullets']);
    alignLists(document, NOTHING);
    expect(listsOf(document)).toEqual([1, 1, undefined, 3]);
  });

  it.each([
    ['bullets', 23],
    ['numbers', 0],
  ] as const)(
    'keeps %s that stood in the order A, B, A, C, after an edit elsewhere',
    async (_, format) => {
      const places = [[1, 0], [2, 0], [1, 0], [3, 0], [3, 0], undefined] as const;
      const { document } = await documentOf(places, ['letters', 'letters', 'letters']);
      document.lists.forEach((list) => {
        list.levels = list.levels.map((level) => levelOf(level, format));
      });
      alignLists(document, listRuns(document));
      expect(listsOf(document)).toEqual([1, 2, 1, 3, 3, undefined]);
    },
  );

  it('puts a list that a change moved after another one in it, and keeps the pair after that', async () => {
    const places = [
      [1, 0],
      [2, 0],
      [1, 0],
      [3, 0],
    ] as const;
    const { document } = await documentOf(places, ['bullets', 'bullets', 'bullets']);
    alignLists(document, { shared: new Set(), beside: new Set(['1 3']) });
    expect(listsOf(document)).toEqual([1, 1, 1, 3]);
  });

  it('leaves an inner item in its own list where the other list marks that level in another way', async () => {
    const places = [
      [1, 0],
      [2, 0],
      [2, 1],
      [2, 0],
    ] as const;
    const { document } = await documentOf(places, ['bullets', 'letters']);
    alignLists(document, NOTHING);
    expect(listsOf(document)).toEqual([1, 1, 2, 1]);
  });
});

describe('mergeDocument', () => {
  it('keeps the lists that a version set side by side', async () => {
    const texts = [undefined, undefined, undefined];
    const { project, document: base } = await documentOf(texts, ['bullets', 'bullets']);
    const { document: theirs } = await documentOf(
      [[1, 0], [2, 0], undefined],
      ['bullets', 'bullets'],
    );
    const { document } = await mergeDocument(project, base, structuredClone(base), theirs);
    const [first, second] = listsOf(document);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
  });
});
