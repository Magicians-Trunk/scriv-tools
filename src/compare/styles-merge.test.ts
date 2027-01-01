/**
 * The merge of two versions of a project keeps a style that one removed where a merged document
 * still uses it, in its text or its notes, and leaves out one that none does.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { codeSpan, PARA } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { textBytes } from '../project/files.ts';
import { itemFolder } from '../project/item-folders.ts';
import { openInMemory } from '../project/project.ts';
import { conflictLine } from './compare-lines.ts';
import { mergeProjects } from './project-merge.ts';

const ASIDE = { name: 'Aside', id: 'S-ASIDE', type: 'Char' as const };
const TERM = { name: 'Term', id: 'S-TERM', type: 'Char' as const };
const EXTRA = { name: 'Extra', id: 'S-EXTRA', type: 'Char' as const };

/** A version of the project, with page A as `page` has it, and the styles beyond the fixture's own. */
async function version(page: Omit<ItemSpec, 'id' | 'title'>, styles = [ASIDE, TERM]) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', ...page }], styles });
  return {
    project: await openInMemory(dir, files),
    documents: projectDocuments(dir, files),
    files,
  };
}

type Version = Awaited<ReturnType<typeof version>>;

/** The merged project's styles beyond the fixture's own, by their names, and the conflicts. */
async function merged(base: Version, ours: Version, theirs: Version) {
  const { project, conflicts } = await mergeProjects(base, ours, theirs);
  const own = new Set<string>(Object.values(STYLES));
  const extra = project.styles.filter(({ id }) => !own.has(id)).map(({ name }) => name);
  return { names: extra, conflicts };
}

const PLAIN_PAGE = { text: `one${PARA}two` };
const WITH_ASIDE = { text: `one${PARA}${codeSpan(0, 'two')}`, styles: [ASIDE.id] };

describe('a style that one side removed', () => {
  it('stays where a page of the other side uses it, at its place in the list', async () => {
    const base = await version(PLAIN_PAGE);
    const without = await version(PLAIN_PAGE, [TERM]);
    const using = await version(WITH_ASIDE);
    const kept = { names: ['Aside', 'Term'], conflicts: [] };
    expect(await merged(base, without, using)).toEqual(kept);
    expect(await merged(base, using, without)).toEqual(kept);
  });

  it('stays where only the notes of an item that ours has use it', async () => {
    const ours = await version({ ...PLAIN_PAGE, notes: codeSpan(0, 'a note') });
    const { dir } = ours.project;
    const list = path.join(itemFolder(dir, 'A'), 'notes.styles');
    await ours.files.writeAll([[list, textBytes(ASIDE.id)]]);
    const without = await version(PLAIN_PAGE, [TERM]);
    expect(await merged(await version(PLAIN_PAGE), ours, without)).toEqual({
      names: ['Aside', 'Term'],
      conflicts: [],
    });
  });

  it('goes where a page has a marker that names no style in its list', async () => {
    const unnamed = await version({ text: codeSpan(3, 'two'), styles: [TERM.id] });
    const without = await version(PLAIN_PAGE, [TERM]);
    expect(await merged(await version(PLAIN_PAGE), without, unnamed)).toEqual({
      names: ['Term'],
      conflicts: [],
    });
  });

  it('goes where no merged page uses it', async () => {
    const without = await version(PLAIN_PAGE, [TERM]);
    const gone = { names: ['Term'], conflicts: [] };
    expect(await merged(await version(PLAIN_PAGE), without, await version(PLAIN_PAGE))).toEqual(
      gone,
    );
    // The side that removed it took away its last use too.
    expect(await merged(await version(WITH_ASIDE), without, await version(WITH_ASIDE))).toEqual(
      gone,
    );
  });
});

describe('two styles with one name', () => {
  const again = { ...ASIDE, id: 'S-AGAIN' };

  it('are a conflict where each side brings one', async () => {
    const base = await version(PLAIN_PAGE, [TERM]);
    const theirs = await version(PLAIN_PAGE, [TERM, again]);
    const { names, conflicts } = await merged(base, await version(PLAIN_PAGE), theirs);
    expect(names.toSorted()).toEqual(['Aside', 'Aside', 'Term']);
    expect(conflicts).toEqual([{ kind: 'style name', name: 'Aside', ids: [ASIDE.id, again.id] }]);
    expect(conflicts.map(conflictLine)).toEqual([
      'Styles: 2 styles have the name "Aside": S-ASIDE and S-AGAIN. Give each one a name of its own',
    ]);
  });

  it('are a conflict where one is a removed style that a page uses', async () => {
    const base = await version(PLAIN_PAGE, [ASIDE]);
    const { names, conflicts } = await merged(
      base,
      await version(PLAIN_PAGE, [again]),
      await version(WITH_ASIDE, [ASIDE]),
    );
    expect(names).toEqual(['Aside', 'Aside']);
    expect(conflicts.map(({ kind }) => kind)).toEqual(['style name']);
  });

  it('are no conflict where one side has both already', async () => {
    const both = await version(PLAIN_PAGE, [ASIDE, again]);
    const theirs = await version(PLAIN_PAGE, [ASIDE, again, TERM]);
    expect((await merged(both, both, theirs)).conflicts).toEqual([]);
  });
});

it('keeps the style that each side added', async () => {
  const [base, ours, theirs] = [
    await version(PLAIN_PAGE, [ASIDE]),
    await version(PLAIN_PAGE, [ASIDE, TERM]),
    await version(PLAIN_PAGE, [ASIDE, EXTRA]),
  ];
  const { names, conflicts } = await merged(base, ours, theirs);
  expect(names.toSorted()).toEqual(['Aside', 'Extra', 'Term']);
  expect(conflicts).toEqual([]);
});
