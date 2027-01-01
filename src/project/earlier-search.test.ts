import { describe, expect, it, vi } from 'vite-plus/test';
import { keptDocuments } from '../document/kept-documents.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { EarlierSearch } from './earlier-search.ts';
import { searchProject } from './project-search.ts';
import type { SearchedText } from './project-search.ts';
import { plainSearch } from './search-settings.ts';

const text = (words: string): SearchedText => ({ field: 'Text', text: words });
const custom = (id: string, more: { checked?: boolean; when?: Date } = {}): SearchedText => ({
  field: 'CustomMetaData',
  id,
  text: 'Yes',
  ...more,
});

/** How many times an item that held some texts is matched, as it holds others at the next search. */
function matchedTwice(before: SearchedText[], after: SearchedText[]) {
  const earlier = new EarlierSearch();
  const matching = vi.fn<(texts: SearchedText[]) => boolean>(() => true);
  const { texts } = earlier.matched('A', before, matching);
  const again = earlier.matched('A', after, matching);
  expect(again.texts).toBe(matching.mock.calls.length === 1 ? texts : after);
  return matching.mock.calls.length;
}

describe('a search after an earlier one', () => {
  it('matches no item again that holds the same', () => {
    expect(matchedTwice([text('box')], [text('box')])).toBe(1);
    expect(
      matchedTwice([custom('done', { checked: true })], [custom('done', { checked: true })]),
    ).toBe(1);
  });

  it.each([
    ['other words', [text('box')], [text('crate')]],
    ['another place', [text('box')], [{ field: 'Title', text: 'box' }]],
    ['one place more', [text('box')], [text('box'), custom('done')]],
    ['another field', [custom('done')], [custom('ready')]],
    ['another tick', [custom('done', { checked: true })], [custom('done', { checked: false })]],
    ['a date', [custom('due', { when: new Date(0) })], [custom('due', { when: new Date(0) })]],
  ] satisfies [string, SearchedText[], SearchedText[]][])(
    'matches an item again that holds %s',
    (_, before, after) => {
      expect(matchedTwice(before, after)).toBe(2);
    },
  );

  it('finds what a search of its own finds, after a change', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'ONE', title: 'One', text: 'a box' },
        { id: 'TWO', title: 'Two', text: 'nothing' },
      ],
    });
    const { promises } = keptDocuments(project.dir, project.files);
    const earlier = new EarlierSearch();
    const search = () => searchProject(project, promises, plainSearch('box'), { earlier });
    const [first] = await search();
    const [again] = await search();
    expect(again!.texts.every((each, at) => each === first!.texts[at])).toBe(true);
    project.binder[0]!.children[1]!.title = 'Box';
    const found = await search();
    expect(found.map(({ item }) => item.id)).toEqual(['ONE', 'TWO']);
    expect(found).toEqual(await searchProject(project, promises, plainSearch('box')));
  });
});
