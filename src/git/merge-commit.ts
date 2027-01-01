/**
 * The commit of a merge that `git merge --no-commit` stopped before, made through isomorphic-git,
 * which runs none of the repository's hooks. It commits the index on HEAD and MERGE_HEAD with
 * git's own message, by whom git would commit it, and signed as git signs it when the config says
 * to. Then the merge is no longer in progress.
 */
import { join } from 'node:path';
import { commit, resolveRef } from 'isomorphic-git';
import { at } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { identitiesOf } from '@magicians/git-repository/identity';
import { signingOf } from '@magicians/git-repository/signing';

/** The files in the git folder that keep a merge in progress, which `git commit` takes away. */
const MERGE_STATE = ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'MERGE_RR', 'AUTO_MERGE'];

/** Passes over a file that is not there, and throws any other error. */
function notThere(error: unknown) {
  if (Reflect.get(Object(error), 'code') !== 'ENOENT') {
    throw error;
  }
}

/**
 * Commits the merge in progress, and ends it.
 *
 * @param repository - The repository, with a merge stopped before its commit.
 * @returns The merge commit's ID.
 * @throws Why it could not commit, in words for the person: git has no one to commit as, or the
 *   signer would not sign.
 */
export async function commitMerge(repository: Repository): Promise<string> {
  const config = await readConfig(repository);
  const { author, committer } = identitiesOf(config);
  const signing = signingOf(config, committer);
  const parent = [
    await resolveRef({ ...at(repository), ref: 'HEAD' }),
    await resolveRef({ ...at(repository), ref: 'MERGE_HEAD' }),
  ];
  const { promises } = repository.fs;
  const message = await promises.readFile(join(repository.gitdir, 'MERGE_MSG'), 'utf8');
  const made = await commit({ ...at(repository), message, author, committer, parent, ...signing });
  for (const name of MERGE_STATE) {
    await promises.unlink(join(repository.gitdir, name)).catch(notThere);
  }
  return made;
}
