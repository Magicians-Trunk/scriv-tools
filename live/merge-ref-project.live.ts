/**
 * The merge boundary with the real git, and this package's CLI as its merge drivers: `git merge-ref`
 * merges two branches of a real project, each with a page added and the search index changed, clean.
 * The tests fake the boundary (`src/git/git-cli.ts`), so only this check shows that git runs the
 * drivers and that they merge a real project.
 */
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cloneRepo, git, scrivToolsOnPath, thisCliOnChanges } from './git-repos.ts';
import { heldFixture } from '../test/held-fixture.ts';
import { readMergeSetup, writeMergeSetup } from '../src/git/merge-rules.ts';
import { mergeRef } from '../src/git/merge-ref.ts';
import { scrivTools } from '../src/cli/main.ts';
import { addItem } from '../src/binder/binder-place.ts';
import { draftFolder } from '../src/project/project.ts';
import { openProject } from '../src/project/open-project.ts';
import { saveProject } from '../src/project/save.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('mergeRef on a real project, with the real git', () => {
  it('merges two branches that each added a page, with the search index committed, clean, with both pages there', async () => {
    const { scratch, repo } = cloneRepo();
    heldFixture('basic.scriv').writeTo(join(repo, 'Docs.scriv'));
    await writeMergeSetup(await readMergeSetup(repo));
    git(repo, 'add', '.');
    git(repo, 'commit', '-m', 'project and rules');
    scrivToolsOnPath(scratch, thisCliOnChanges);
    const index = 'Docs.scriv/Files/search.indexes';
    expect(git(repo, 'ls-files', '--', index)).toBe(index);
    const addPage = async (branch: string, title: string) => {
      git(repo, 'switch', '-c', branch, 'main');
      const project = await openProject(join(repo, 'Docs.scriv'));
      addItem(project, 'Text', title, { parent: draftFolder(project) });
      await saveProject(project);
      git(repo, 'add', '-A');
      git(repo, 'commit', '-m', title);
    };
    await addPage('one', 'Page One');
    await addPage('two', 'Page Two');
    const ours = git(repo, 'show', `HEAD:${index}`);
    expect(git(repo, 'show', `one:${index}`)).not.toBe(ours);
    expect(await mergeRef(repo, 'one', scrivTools)).toMatchObject({
      outcome: 'merged',
      rulesFromRef: false,
      came: [`${git(repo, 'rev-parse', '--short=7', 'one')} Page One`],
      stat: expect.stringMatching(/files? changed/),
    });
    expect(git(repo, 'status', '--porcelain')).toBe('');
    // Both branches changed the search index: the merge keeps this branch's whole.
    expect(git(repo, 'show', `HEAD:${index}`)).toBe(ours);
    const merged = draftFolder(await openProject(join(repo, 'Docs.scriv')));
    expect(merged.children.map(({ title }) => title)).toEqual(
      expect.arrayContaining(['Page One', 'Page Two']),
    );
  });

  it('leaves a page both branches changed in conflict, whole, and lists it apart', async () => {
    const { scratch, repo, commit } = cloneRepo({
      'Docs.scriv/Files/Data/A/content.rtf': 'one\n',
    });
    await writeMergeSetup(await readMergeSetup(repo));
    git(repo, 'add', '.');
    git(repo, 'commit', '-m', 'rules');
    scrivToolsOnPath(scratch, thisCliOnChanges);
    const page = 'Docs.scriv/Files/Data/A/content.rtf';
    git(repo, 'switch', '-c', 'work');
    commit(page, 'branch\n');
    git(repo, 'switch', 'main');
    commit(page, 'main\n');
    git(repo, 'switch', 'work');
    expect(await mergeRef(repo, 'main', scrivTools)).toMatchObject({
      outcome: 'conflicted',
      scriv: [page],
    });
    // merge=binary keeps this branch's page whole: no conflict markers.
    expect(git(repo, 'show', `:2:${page}`)).toBe('branch');
  });
});
