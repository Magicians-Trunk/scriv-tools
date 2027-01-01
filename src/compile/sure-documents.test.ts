import { describe, expect, it } from 'vite-plus/test';
import { layouts, mmd, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { readModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';
import { compileModel } from './compile.ts';
import { compiledChanges } from './compiled-changes.ts';
import type { Places } from './new-documents.ts';
import { noteNames } from './footnote-labels.ts';
import { committedOf, compiledFiles } from './recompile.ts';
import { sureDocuments } from './sure-documents.ts';

/** Bare sections whose titles the layout numbers by their level, as `2.1 Title`. */
function levelNumbers(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
  textSection.titles = { prefix: { text: '<$hn> ' } };
}

/** A folder that holds `children`. */
const part = (id: string, children: ItemSpec[]): ItemSpec => ({
  id,
  type: 'Folder',
  title: `Part ${id}`,
  children,
});

const ALPHA: ItemSpec = { id: 'A', title: 'Alpha', text: 'Alpha text' };
const BETA: ItemSpec = { id: 'B', title: 'Beta', text: 'Bee text' };
const NOTES_1: ItemSpec = { id: 'N1', title: 'Notes', text: '' };
const NOTES_2: ItemSpec = { id: 'N2', title: 'Notes', text: '' };
const GAMMA: ItemSpec = { id: 'G', title: 'Gamma', text: 'Gee text' };
const ETA: ItemSpec = { id: 'H', title: 'Eta', text: 'Eta text' };
const EPSILON: ItemSpec = { id: 'E', title: 'Epsilon', text: 'Eps text' };
const ZETA: ItemSpec = { id: 'Z', title: 'Zeta', text: 'Zee text' };

/** The first pass over the compile of `edited`, against the compile of the committed `items`. */
async function firstPass(items: ItemSpec[], edited: ItemSpec[]) {
  const model = await readModel(await fixtureProject({ format: levelNumbers, items }));
  const markdown = await compileModel(
    await readModel(await fixtureProject({ format: levelNumbers, items: edited })),
  );
  const committed = await committedOf(model, 'out.md', {});
  const { state } = committed;
  const [file] = await compiledFiles(model, 'out.md', undefined, {}, state);
  const notes = noteNames(file!.marked, markdown);
  const changes = compiledChanges(file!.marked, markdown, { first: true }, committed.styles);
  const places: Places = new Map();
  return await sureDocuments(
    committed,
    {
      ...file!,
      notes,
      links: undefined,
      headings: { file: 'out.md', answers: [] },
      halves: new Map(),
    },
    markdown,
    changes,
    places,
  );
}

describe('sureDocuments', () => {
  it('places a new heading after an item that stayed, past a heading whose pairing cannot be told', async () => {
    const found = await firstPass(
      [part('P1', [ALPHA, NOTES_1, NOTES_2]), part('P2', [BETA])],
      [part('P1', [ALPHA, GAMMA, ETA, NOTES_2]), part('P2', [BETA, EPSILON])],
    );
    expect(found.placed.map(({ place, item }) => ({ place, title: item.title }))).toEqual([
      { place: { after: 'A' }, title: 'Gamma' },
      { place: { after: found.placed[0]!.item.id }, title: 'Eta' },
      { place: { after: 'B' }, title: 'Epsilon' },
    ]);
    expect([...found.held.values()]).toEqual([new Set(['N1', 'N2'])]);
  });

  it('places no new heading after one whose pairing cannot be told, in its run', async () => {
    const found = await firstPass(
      [part('P1', [ALPHA, NOTES_1, NOTES_2]), part('P2', [BETA])],
      [part('P1', [ALPHA, GAMMA, ETA, NOTES_1, NOTES_2, ZETA]), part('P2', [BETA])],
    );
    expect(found.placed.map(({ item }) => item.title)).toEqual(['Gamma', 'Eta']);
    expect([...found.held.values()]).toEqual([new Set(['N1', 'N2'])]);
  });
});
