import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { openInMemory } from '../project/project.ts';
import { findItems, findText, parseSelector, SelectorError } from './selector.ts';

const heading = (level: number, text: string) =>
  `<$Scr_H::${level}>${text}<!$Scr_H::${level}>${PARA}`;

async function opened() {
  const { dir, files } = fixtureFiles({
    items: [
      {
        id: 'PART',
        title: 'Part/One',
        type: 'Folder',
        children: [
          {
            id: 'A',
            title: 'Scene',
            custom: { place: 'sea' },
            text: `${heading(1, 'Top')}first${PARA}${heading(2, 'Inner')}second${PARA}`,
          },
          { id: 'B', custom: { place: 'sea' }, text: `third${PARA}${heading(1, 'Next')}fourth` },
        ],
      },
    ],
  });
  const project = await openInMemory(dir, files);
  return { project, documents: projectDocuments(dir, files).promises };
}

describe('parseSelector', () => {
  it('reads each form', () => {
    expect(parseSelector(['id:A'])).toEqual({ items: { kind: 'id', id: 'A', written: 'id:A' } });
    expect(parseSelector(['path:Draft/A:B', 'heading:Top'])).toEqual({
      items: { kind: 'path', path: 'Draft/A:B', written: 'path:Draft/A:B' },
      within: { kind: 'heading', text: 'Top', written: 'heading:Top' },
    });
    expect(parseSelector(['field:place=a=b', 'text:x'])).toEqual({
      items: { kind: 'field', field: 'place', value: 'a=b', written: 'field:place=a=b' },
      within: { kind: 'text', text: 'x', written: 'text:x' },
    });
  });

  it('reads a text form alone, which names no items', () => {
    expect(parseSelector(['text:x'])).toEqual({
      within: { kind: 'text', text: 'x', written: 'text:x' },
    });
    expect(parseSelector(['heading:Top'])).toEqual({
      within: { kind: 'heading', text: 'Top', written: 'heading:Top' },
    });
  });

  it('stops on anything else', () => {
    expect(() => parseSelector([])).toThrow(SelectorError);
    expect(() => parseSelector(['id:A', 'text:x', 'text:y'])).toThrow(SelectorError);
    expect(() => parseSelector(['text:x', 'id:A'])).toThrow('Not a selector of items');
    expect(() => parseSelector(['nope'])).toThrow('Not a selector');
    expect(() => parseSelector(['title:A'])).toThrow('Not a selector of items');
    expect(() => parseSelector(['field:noequals'])).toThrow('Not a selector of items');
    expect(() => parseSelector(['id:A', 'id:B'])).toThrow('Not a selector of text');
  });
});

describe('findItems', () => {
  it('finds by ID, by path through a title with a slash, and by a field', async () => {
    const { project, documents } = await opened();
    const ids = async (selector: Parameters<typeof findItems>[2]) =>
      (await findItems(project, documents, selector)).map((item) => item.id);
    expect(await ids({ kind: 'id', id: 'A' })).toEqual(['A']);
    expect(await ids({ kind: 'path', path: 'Draft/Part/One/Scene' })).toEqual(['A']);
    expect(await ids({ kind: 'path', path: 'Draft/Part/One/third' })).toEqual(['B']);
    expect(await ids({ kind: 'field', field: 'place', value: 'sea' })).toEqual(['A', 'B']);
  });

  it('stops when nothing matches, naming the selector as written, or by its fields if built', async () => {
    const { project, documents } = await opened();
    await expect(findItems(project, documents, parseSelector(['id:Z']).items!)).rejects.toThrow(
      new SelectorError('Nothing matches id:Z'),
    );
    await expect(findItems(project, documents, { kind: 'path', path: 'Draft/Z' })).rejects.toThrow(
      new SelectorError('Nothing matches {"kind":"path","path":"Draft/Z"}'),
    );
  });
});

describe('findText', () => {
  it('runs a section to the next heading of its level or higher, across documents', async () => {
    const { project, documents } = await opened();
    const items = await findItems(project, documents, {
      kind: 'field',
      field: 'place',
      value: 'sea',
    });
    const places = await findText(items, documents, { kind: 'heading', text: 'Top' });
    expect(places.map(({ item, first, count }) => [item.id, first, count])).toEqual([
      ['A', 0, 4],
      ['B', 0, 1],
    ]);
  });

  it('ends a lower section at the next heading above it, and at the end of the text', async () => {
    const { project, documents } = await opened();
    const items = await findItems(project, documents, {
      kind: 'field',
      field: 'place',
      value: 'sea',
    });
    const inner = await findText(items, documents, { kind: 'heading', text: 'Inner' });
    expect(inner.map(({ item, first, count }) => [item.id, first, count])).toEqual([
      ['A', 2, 2],
      ['B', 0, 1],
    ]);
    const last = await findText(items, documents, { kind: 'heading', text: 'Next' });
    expect(last.map(({ item, first, count }) => [item.id, first, count])).toEqual([['B', 1, 2]]);
  });

  it('gives a section once, where a section inside it has the same heading', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', text: `${heading(1, 'Top')}first${PARA}${heading(2, 'Top')}second` }],
    });
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files).promises;
    const items = await findItems(project, documents, { kind: 'id', id: 'A' });
    expect(await findText(items, documents, { kind: 'heading', text: 'Top' })).toEqual([
      { item: items[0], first: 0, count: 4 },
    ]);
  });

  it('reads a heading whose tags open and close across paragraphs', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text: `<$Scr_H::1>Title${PARA}<!$Scr_H::1>body${PARA}` }],
    });
    const documents = projectDocuments(dir, files).promises;
    const items = await findItems(await openInMemory(dir, files), documents, {
      kind: 'id',
      id: 'A',
    });
    const [place] = await findText(items, documents, { kind: 'heading', text: 'Title' });
    expect(place).toMatchObject({ first: 0, count: 2 });
  });

  it('reads a heading of more than one piece of text', async () => {
    const text = `<$Scr_H::1>a <$Scr_Cs::0>b<!$Scr_Cs::0><!$Scr_H::1>${PARA}body`;
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text, styles: [STYLES.codeSpan] }],
    });
    const documents = projectDocuments(dir, files).promises;
    const items = await findItems(await openInMemory(dir, files), documents, {
      kind: 'id',
      id: 'A',
    });
    const [place] = await findText(items, documents, { kind: 'heading', text: 'a b' });
    expect(place).toMatchObject({ first: 0, count: 2 });
  });

  it('finds paragraphs by text, and stops when nothing matches', async () => {
    const { project, documents } = await opened();
    const items = await findItems(project, documents, { kind: 'id', id: 'A' });
    const [place] = await findText(items, documents, { kind: 'text', text: 'sec' });
    expect(place).toMatchObject({ first: 3, count: 1 });
    await expect(
      findText(items, documents, parseSelector(['id:A', 'text:zzz']).within!),
    ).rejects.toThrow(new SelectorError('Nothing matches text:zzz'));
    await expect(findText(items, documents, { kind: 'heading', text: 'first' })).rejects.toThrow(
      'Nothing matches',
    );
  });
});
