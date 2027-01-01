import { describe, expect, it } from 'vite-plus/test';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { landingLevels } from './landing-levels.ts';
import { nestedSections } from './section-levels.ts';

const moved = (count: string, line: number) =>
  `The compile writes ${count} at another level, the first on line ${line}.`;

/** Sections with a rule of dashes between them, after which a section can have no title. */
function ruled(format: Scrformat) {
  spaced(format);
  format.separatorSettings.textSeparators.between = { type: 'Custom', text: '* * *' };
}

describe('the levels of the sections of a file', () => {
  it.each([
    ['## A\n\none', '# A\n\none', moved('1 heading', 1)],
    ['### A\n\none\n\n#### B\n\ntwo', '# A\n\none\n\n## B\n\ntwo', moved('2 headings', 1)],
    ['### A\n\none\n\n## B\n\ntwo', '# A\n\none\n\n# B\n\ntwo', moved('2 headings', 1)],
    ['# A\n\none\n\n## B\n\ntwo', '# A\n\none\n\n## B\n\ntwo', undefined],
  ])('are named for %j where the compile writes others', async (file, now, said) => {
    for (const [format, compile] of [
      [bare, undefined],
      [spaced, undefined],
      [spaced, converting],
    ] as const) {
      const { again, otherwise } = await ingestTrip(format, file, compile);
      expect(again).toBe(now);
      expect(otherwise).toEqual(said === undefined ? [] : [said]);
    }
  });

  it('put a heading under a section with no title, where only that gives its level', async () => {
    const { file, again, otherwise, items } = await ingestTrip(ruled, [
      {
        id: 'A',
        title: '',
        text: 'one',
        children: [
          { id: 'B', title: 'B', text: 'two', custom: { targetfile: 'a.md' } },
          { id: 'C', title: 'C', text: 'three', custom: { targetfile: 'a.md' } },
        ],
      },
      { id: 'D', title: 'D', text: 'four' },
    ]);
    expect(file).toContain('\n## B\n');
    expect(items.map(([title]) => title)).toEqual(['', 'B', 'C', 'D']);
    expect(again).toBe(file);
    expect(otherwise).toEqual([]);
  });
});

describe('nestedSections', () => {
  it('nests each section under the last one before it that is shallower', () => {
    expect(nestedSections([2, 3, 3, 4, 2, 1])).toEqual([
      { depth: 0 },
      { depth: 1, under: 0 },
      { depth: 1, under: 0 },
      { depth: 2, under: 2 },
      { depth: 0 },
      { depth: 0 },
    ]);
  });

  it('gives a section with no level the one that it lands at, where that is known', () => {
    expect(nestedSections([undefined, 2, undefined, 1])).toEqual(
      Array.from({ length: 4 }, () => ({ depth: 0 })),
    );
    expect(nestedSections([undefined, 2, undefined, 1], 1)).toEqual([
      { depth: 0 },
      { depth: 1, under: 0 },
      { depth: 0 },
      { depth: 0 },
    ]);
  });
});

describe('landingLevels', () => {
  const FIELD = 'targetfile';
  const item = (
    id: string,
    children: BinderItem[] = [],
    file?: string,
    type: BinderItem['type'] = 'Text',
  ): BinderItem => ({
    ...newBinderItem(type),
    id,
    children,
    metadata: { includeInCompile: true, custom: file === undefined ? {} : { [FIELD]: file } },
  });
  const chapter = item('C', [item('CC')], 'guide');
  const draft = item('D', [chapter, item('T', [], 'told.md')], undefined, 'DraftFolder');
  const notes = item('N', [], 'notes', 'Folder');
  const trash = item('X', [item('G', [], 'gone.md')], undefined, 'TrashFolder');
  const project = { binder: [draft, notes, trash] };
  const levels = (parent: BinderItem, assignment = {}, held: string[] = []) =>
    landingLevels(
      { project, assignment: { layouts: new Map(), ...assignment } },
      parent,
      FIELD,
      new Set(held),
    );

  it('counts the folders of a new file below the Draft', () => {
    const under = levels(draft);
    expect(under('a.md')).toBe(1);
    expect(under('new/a.md')).toBe(2);
    expect(under('guide/a.md')).toBe(2);
    expect(under('guide/more/a.md')).toBe(3);
    expect(under('gone.md')).toBe(1);
    expect(levels(chapter)('a.md')).toBe(2);
  });

  it('gives a file whose name has an ID the level of that item', () => {
    const under = levels(draft);
    expect(under('Two [CC].md')).toBe(2);
    expect(under('One [C]/a.md')).toBe(2);
    expect(under('None [Q].md')).toBeUndefined();
  });

  it('gives a file whose path an item keeps the level of that item, unless the compile writes it', () => {
    expect(levels(chapter)('told.md')).toBe(1);
    expect(levels(draft, {}, ['told.md'])('told.md')).toBeUndefined();
    expect(levels(draft, {}, ['Two [CC].md'])('Two [CC].md')).toBeUndefined();
  });

  it('counts from the top of the binder in a front or back matter folder, as Scrivener does', () => {
    expect(levels(notes, { frontMatter: 'N' })('new/a.md')).toBe(2);
    expect(levels(draft, { backMatter: 'N' })('notes/a.md')).toBe(1);
    // Scrivener's sample of a matter folder inside another: `sitting-results/levels/1-matter.md`.
    expect(levels(chapter, { frontMatter: 'C' })('a.md')).toBe(2);
  });

  it('gives none to a file that lands where nothing compiles', () => {
    const under = levels(draft);
    expect(under('notes/a.md')).toBeUndefined();
    expect(levels(notes)('new/a.md')).toBeUndefined();
  });
});
