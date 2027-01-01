import { join } from 'node:path';
import { branch, checkout, readCommit, resolveRef } from 'isomorphic-git';
import { describe, expect, it, vi } from 'vite-plus/test';
import { openRepository } from '@magicians/git-repository';
import { TEST_AUTHOR } from '@magicians/test-utils/memory-repos';
import { commitFiles, fs, memory, memoryRepo } from '@magicians/test-utils/test-disk';
import { commitMerge } from './merge-commit.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

/** A repository on main with a merge of the branch `side` stopped before its commit. */
async function stoppedMerge() {
  const repo = await memoryRepo(
    { 'code.ts': 'one\n' },
    {
      'user.name': TEST_AUTHOR.name,
      'user.email': TEST_AUTHOR.email,
    },
  );
  await branch({ fs, dir: repo, ref: 'side', checkout: true });
  const side = await commitFiles(repo, { 'side.ts': 'side\n' });
  await checkout({ fs, dir: repo, ref: 'main', force: true });
  const main = await commitFiles(repo, { 'main.ts': 'main\n' });
  memory.write(join(repo, '.git', 'MERGE_HEAD'), `${side}\n`);
  memory.write(join(repo, '.git', 'MERGE_MSG'), "Merge branch 'side'\n");
  return { repo, side, main, repository: (await openRepository(repo))! };
}

describe('commitMerge', () => {
  it("commits the index on HEAD and MERGE_HEAD with git's message, and ends the merge", async () => {
    const { repo, side, main, repository } = await stoppedMerge();
    const made = await commitMerge(repository);
    expect(await resolveRef({ fs, dir: repo, ref: 'main' })).toBe(made);
    const { commit } = await readCommit({ fs, dir: repo, oid: made });
    expect(commit.parent).toEqual([main, side]);
    expect(commit.message).toBe("Merge branch 'side'\n");
    expect(memory.has(join(repo, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('fails where it cannot end the merge, as the disk said', async () => {
    const { repository } = await stoppedMerge();
    const denied = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    const calls = { ...repository.fs.promises, unlink: () => Promise.reject(denied) };
    await expect(commitMerge({ ...repository, fs: { promises: calls } })).rejects.toBe(denied);
  });
});
