/** The steps of an uncompile, over a file system in memory that is not node's. */
import * as path from 'node:path';
import { expect, describe, it, vi } from 'vite-plus/test';
import { inMemory } from '../../test/project-in-memory.ts';
import { FILED, ITEMS } from '../../test/committed-files.ts';
import { bare } from '../../test/round-trip.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import { ChangedSinceReadError } from '../project/changed-since-read.ts';
import { NoRepositoryError, ProjectNotFoundError } from '../project/project-path.ts';
import { inTurn } from '../project/turns.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges, uncompileWarnings } from './uncompile-changes.ts';

/** A project with bare sections and a Trash. */
const WITH_TRASH: Partial<FixtureOptions> = {
  format: bare,
  topLevel: [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }],
};

describe('the steps of an uncompile', () => {
  it('bring an edit of a compiled file into the project, with no disk', async () => {
    const made = await inMemory(ITEMS, { format: bare });
    made.edit('First words', 'Other words');
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read);
    expect(found.report.changes).toMatchObject([{ item: 'A', maps: 'item' }]);
    expect(found.lines).toEqual([expect.stringContaining('Alpha')]);
    expect(await uncompileWarnings(read, found)).toEqual([]);
    expect((await made.texts())['out.md']).toContain('First words');
    const hears = vi.fn<() => void>();
    const applied = await applyUncompile(read, found, { beforeWrite: hears });
    expect(applied).toMatchObject({ warnings: [], isWhole: true });
    expect(applied.saved.written).not.toEqual([]);
    expect(hears).toHaveBeenCalledOnce();
    expect((await made.texts())['out.md']).toBe(made.text(made.output));
  });

  it('give each choice again on one read, and take the fix that a person picks', async () => {
    const made = await inMemory(FILED, { filed: true, ...WITH_TRASH });
    const file = path.join(made.output, 'a.md');
    made.edit('# Alpha\n\nFirst words', '# Aleph\n\nOther text', file);
    const read = await readUncompile(made.given);
    const [choice] = (await uncompileChanges(read)).open;
    expect(choice!.fixes.map(({ kind }) => kind)).toEqual(['rename', 'replace']);
    const picked = await uncompileChanges(read, pickedFixes(new Set([choice!.fixes[0]!.id])));
    expect(picked.open).toEqual([]);
    expect(await applyUncompile(read, picked)).toMatchObject({ isWhole: true });
    expect((await made.texts())['docs/a.md']).toBe(made.text(file));
  });

  it('name what stays out, and write the rest', async () => {
    const made = await inMemory(ITEMS, WITH_TRASH);
    made.edit('First words', 'Other words');
    made.edit('\n\n# Beta\n\nBee words', '');
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read);
    expect(found.open).toHaveLength(1);
    expect(await applyUncompile(read, found)).toMatchObject({ isWhole: false });
    expect((await made.texts())['out.md']).toContain('Bee words');
  });
});

describe('a stop', () => {
  it.each<[string, (made: Awaited<ReturnType<typeof inMemory>>) => Promise<void>]>([
    ['the compiled file', async (made) => made.edit('Bee', 'Sea')],
    ['the last commit', async (made) => await made.commit({ 'other.txt': 'x' })],
  ])('names %s that changed after the read, and writes nothing', async (_, change) => {
    const made = await inMemory(ITEMS, { format: bare });
    made.edit('First words', 'Other words');
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read);
    await change(made);
    const hears = vi.fn<() => void>();
    await expect(applyUncompile(read, found, { beforeWrite: hears })).rejects.toThrow(
      ChangedSinceReadError,
    );
    expect(hears).not.toHaveBeenCalled();
    expect((await made.texts())['out.md']).toContain('First words');
    await expect(applyUncompile(read, found)).rejects.toThrow(
      'The changes of this read went into the project before. Read it again.',
    );
  });

  it('looks once more in the turn of its save, so no other save comes between', async () => {
    const made = await inMemory(ITEMS, { format: bare });
    made.edit('First words', 'Other words');
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read);
    let next: Promise<string> | undefined;
    const stopOnChanges = async () => {
      await read.stopOnChanges();
      const own = path.join(made.dir, 'Files', 'Data', 'A', 'content.rtf');
      next = inTurn(made.dir, async () => made.text(own));
    };
    await applyUncompile({ ...read, stopOnChanges }, found);
    expect(await next).toContain('Other words');
  });

  it.each([
    ['none' as const, NoRepositoryError],
    ['no-commit' as const, ProjectNotFoundError],
  ])('says that no commit holds the project: %s', async (git, error) => {
    const made = await inMemory(ITEMS, { git });
    await expect(readUncompile(made.given)).rejects.toThrow(error);
  });
});
