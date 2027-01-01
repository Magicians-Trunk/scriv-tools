import { remove, statusMatrix } from 'isomorphic-git';
import { join } from 'node:path';
import { openRepository } from '@magicians/git-repository';
import { commitFiles, fs, memory } from '@magicians/test-utils/test-disk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { codeSpan } from '../../test/rtf-builder.ts';
import {
  ASIDE,
  LIST,
  list,
  names,
  OURS_NEW,
  PAGE,
  page,
  PLAIN_PAGE,
  present,
  PROJECT,
  sides,
  styleCount,
  TERM,
  WITH_ASIDE,
  withoutFonts,
} from '../../test/styles-repo.ts';
import type { Files } from '../../test/styles-repo.ts';
import { ARIAL_SETTINGS, STORED_FONT } from '../../test/stored-font.ts';
import { commitsTakenIn, completeStyles } from './complete-styles.ts';
import { takeMachineLock } from '../project/machine-lock.ts';
import { stageFile } from './git-cli.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);
vi.mock('./git-cli.ts', async () => ({
  stageFile: vi.fn<typeof import('./git-cli.ts').stageFile>(
    (await import('../../test/styles-repo.ts')).stagedInMemory,
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(stageFile).mockClear();
});

/**
 * Completes the list of a merge, with `merged` in the worktree as git leaves it: the lists written, the
 * styles that the list has after, and how it stands in the index.
 */
async function completed(
  { repo, commits }: Awaited<ReturnType<typeof sides>>,
  merged: Files,
  conflicted: string[] = [],
) {
  for (const [file, text] of Object.entries(present(merged))) {
    memory.write(join(repo, file), text);
  }
  const lists = await completeStyles({
    repository: (await openRepository(repo))!,
    commits: [commits.ours, commits.theirs],
    conflicted: new Set(conflicted),
  });
  const file = join(repo, LIST);
  return { lists, names: memory.has(file) ? names(memory.text(file)) : undefined };
}

/** What `completed` gives for a list that it leaves with `held`. */
const left = (...held: string[]) => ({ lists: [], names: held });
const wrote = (...held: string[]) => ({
  lists: [{ file: LIST, written: true, conflicts: [] }],
  names: held,
});

describe('completeStyles', () => {
  it('adds the removed style that a page of the other branch uses, and stages the list', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(TERM)), ...PLAIN_PAGE };
    const made = await sides(base, removing, { ...base, ...WITH_ASIDE });
    expect(await completed(made, { ...removing, ...WITH_ASIDE })).toEqual(wrote('Aside', 'Term'));
    const [row] = await statusMatrix({ fs, dir: made.repo, filepaths: [LIST] });
    expect(row).toEqual([LIST, 1, 2, 2]);
  });

  it("gives a style with no font our project's own", async () => {
    const settings = { [`${PROJECT}/Settings/projectpreferences.xml`]: ARIAL_SETTINGS };
    const base = { ...withoutFonts(await list(ASIDE, TERM)), ...PLAIN_PAGE, ...settings };
    const removing = { ...withoutFonts(await list(TERM)), ...PLAIN_PAGE, ...settings };
    const made = await sides(base, removing, { ...base, ...WITH_ASIDE });
    expect(await completed(made, { ...removing, ...WITH_ASIDE })).toEqual(wrote('Aside', 'Term'));
    const text = memory.text(join(made.repo, LIST));
    expect(text.split(STORED_FONT)).toHaveLength(styleCount(text) + 1);
  });

  it('makes the list again, with the styles in use, where one branch deleted it', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const made = await sides(base, PLAIN_PAGE, { ...base, ...WITH_ASIDE });
    await remove({ fs, dir: made.repo, filepath: LIST });
    await fs.promises.unlink(join(made.repo, LIST));
    made.commits.ours = await commitFiles(made.repo, { 'gone.txt': 'the list\n' });
    expect(await completed(made, WITH_ASIDE)).toEqual(wrote('Aside'));
  });

  it('leaves the list where no page uses a removed style, or the branches have one list', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(TERM)), ...PLAIN_PAGE };
    expect(await completed(await sides(base, removing, base), removing)).toEqual(left('Term'));
    expect(await completed(await sides(base, base, base), base)).toEqual(left('Aside', 'Term'));
    const added = { ...(await list(ASIDE, TERM, OURS_NEW)), ...PLAIN_PAGE };
    expect(await completed(await sides(base, added, base), added)).toEqual(
      left('Aside', 'Term', 'Ours'),
    );
  });

  it('says where a style that it puts back has the name of another', async () => {
    const again = { ...ASIDE, id: 'S-AGAIN' };
    const base = { ...(await list(ASIDE)), ...PLAIN_PAGE };
    const ours = { ...(await list(again)), ...PLAIN_PAGE };
    const made = await sides(base, ours, { ...base, ...WITH_ASIDE });
    expect(await completed(made, { ...ours, ...WITH_ASIDE })).toEqual({
      lists: [
        {
          file: LIST,
          written: true,
          conflicts: [{ kind: 'style name', name: 'Aside', ids: ['S-ASIDE', 'S-AGAIN'] }],
        },
      ],
      names: ['Aside', 'Aside'],
    });
  });

  it('says where two styles share a name in a merged list that lacks no style', async () => {
    const again = { ...ASIDE, id: 'S-AGAIN' };
    const base = { ...(await list(TERM)), ...PLAIN_PAGE };
    const ours = { ...(await list(TERM, again)), ...PLAIN_PAGE };
    const theirs = { ...(await list(TERM, ASIDE)), ...PLAIN_PAGE };
    const made = await sides(base, ours, theirs);
    expect(await completed(made, await list(TERM, again, ASIDE))).toEqual({
      lists: [
        {
          file: LIST,
          written: false,
          conflicts: [{ kind: 'style name', name: 'Aside', ids: ['S-AGAIN', 'S-ASIDE'] }],
        },
      ],
      names: ['Term', 'Aside', 'Aside'],
    });
    expect(vi.mocked(stageFile)).not.toHaveBeenCalled();
  });

  it('stages the list into the index that git names, and stops where git cannot stage it', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(TERM)), ...PLAIN_PAGE };
    const made = await sides(base, removing, { ...base, ...WITH_ASIDE });
    vi.mocked(stageFile).mockResolvedValueOnce({ ok: false, out: '', err: 'fatal: no index\n' });
    await expect(completed(made, { ...removing, ...WITH_ASIDE })).rejects.toThrow(
      `git add ${LIST} failed: fatal: no index`,
    );
    expect(vi.mocked(stageFile)).toHaveBeenCalledWith(made.repo, LIST);
  });

  it("reads theirs' version of a page in conflict too", async () => {
    const base = { ...(await list(ASIDE)), ...page('the old word') };
    const ours = { ...(await list(TERM)), ...page('the new word') };
    const theirs = { ...base, ...page(`the ${codeSpan(0, 'other')} word`, ASIDE) };
    const made = await sides(base, ours, theirs);
    expect(await completed(made, ours)).toEqual(left('Term'));
    expect((await completed(made, ours, [`${PAGE}/content.rtf`])).names).toContain('Aside');
  });

  it('leaves a list in conflict as the merge left it', async () => {
    const base = { ...(await list(ASIDE)), ...PLAIN_PAGE };
    const ours = { ...(await list(TERM)), ...PLAIN_PAGE };
    const made = await sides(base, ours, { ...base, ...WITH_ASIDE });
    expect(await completed(made, { ...ours, ...WITH_ASIDE }, [LIST])).toEqual(left('Term'));
  });

  it('leaves a project that only one branch has, and a folder that is no item', async () => {
    const [none, added] = [{ 'code.ts': 'one\n' }, { ...(await list(ASIDE)), ...WITH_ASIDE }];
    const other = { 'code.ts': 'two\n' };
    expect(await completed(await sides(none, added, other), added)).toEqual(left('Aside'));
    const folder = `${PROJECT}/Files/Data/A copy.bak/content.rtf`;
    const base = { ...(await list(ASIDE)), ...PLAIN_PAGE, [folder]: 'x' };
    const ours = { ...base, ...(await list(TERM)) };
    expect(await completed(await sides(base, ours, base), ours)).toEqual(left('Term'));
  });

  it('stops where it cannot read a page', async () => {
    const base = { ...(await list(ASIDE)), ...PLAIN_PAGE };
    const made = await sides(base, { ...(await list(TERM)), ...PLAIN_PAGE }, base);
    memory.mkdir(join(made.repo, PAGE, 'content.styles'));
    await expect(completed(made, await list(TERM))).rejects.toThrow(/EISDIR/);
  });
});

describe('commitsTakenIn', () => {
  it('takes the commits that git names for a hook, or those of its record, or none', async () => {
    const { repo } = await sides(await list(ASIDE), await list(TERM), await list(OURS_NEW));
    const repository = (await openRepository(repo))!;
    const [one, other] = ['a'.repeat(40), 'b'.repeat(40)];
    expect(await commitsTakenIn(repository, {})).toEqual([]);
    memory.write(join(repo, '.git', 'MERGE_HEAD'), `${one}\n${other}\n`);
    expect(await commitsTakenIn(repository, {})).toEqual([one, other]);
    expect(await commitsTakenIn(repository, { [`GITHEAD_${other}`]: 'side' })).toEqual([other]);
  });
});

/** The files of a side, in two projects. */
const inBoth = (files: Files): Files =>
  Object.fromEntries(
    Object.entries(files).flatMap(([file, text]) => [
      [file, text],
      [file.replace(PROJECT, `z-${PROJECT}`), text],
    ]),
  );

describe('a merge while another process writes the project', () => {
  it('stops the completion, which leaves the list as the merge has it', async () => {
    vi.mocked(takeMachineLock).mockResolvedValueOnce({ busy: { pid: 9 } });
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(TERM)), ...PLAIN_PAGE };
    const made = await sides(base, removing, { ...base, ...WITH_ASIDE });
    await expect(completed(made, { ...removing, ...WITH_ASIDE })).rejects.toThrow(
      'nothing was written',
    );
    expect(stageFile).not.toHaveBeenCalled();
  });

  it('says which list it wrote before, where only the second project is busy', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(TERM)), ...PLAIN_PAGE };
    const made = await sides(inBoth(base), inBoth(removing), inBoth({ ...base, ...WITH_ASIDE }));
    vi.mocked(takeMachineLock)
      .mockResolvedValueOnce({ release: async () => {} })
      .mockResolvedValueOnce({ busy: { pid: 9 } });
    await expect(completed(made, inBoth({ ...removing, ...WITH_ASIDE }))).rejects.toThrow(
      `so this did not change it. It wrote these before: ${LIST}.`,
    );
  });
});
