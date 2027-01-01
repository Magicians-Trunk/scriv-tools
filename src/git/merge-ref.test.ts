import { join } from 'node:path';
import {
  branch,
  checkout,
  currentBranch,
  getConfig,
  merge,
  readBlob,
  readCommit,
  resolveRef,
  setConfig,
  writeRef,
} from 'isomorphic-git';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { TEST_AUTHOR } from '@magicians/test-utils/memory-repos';
import { commitFiles, fs, memory, memoryRepo, write } from '@magicians/test-utils/test-disk';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureStyle } from '../../test/fixture.ts';
import { driverCommandLine, setUpConfig } from '../../test/merge-drivers.ts';
import { codeSpan, rtfDocument } from '../../test/rtf-builder.ts';
import { latin1Text } from '../project/files.ts';
import { stylesFilePath } from '../project/project-styles.ts';
import { conflictedFiles, gitMerge, mergeStat, runDriver } from './git-cli.ts';
import { scrivMergeRules } from './setup-rules.ts';
import { mergeRef, scrivProject } from './merge-ref.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);
vi.mock('./git-cli.ts', async () => ({
  gitMerge: vi.fn<typeof import('./git-cli.ts').gitMerge>(),
  conflictedFiles: vi.fn<typeof import('./git-cli.ts').conflictedFiles>(),
  mergeStat: vi.fn<typeof import('./git-cli.ts').mergeStat>(),
  runDriver: vi.fn<typeof import('./git-cli.ts').runDriver>(),
  stageFile: vi.fn<typeof import('./git-cli.ts').stageFile>(
    (await import('../../test/styles-repo.ts')).stagedInMemory,
  ),
}));

const page = 'Docs.scriv/Files/Data/A/content.rtf';
const sums = 'Docs.scriv/Files/Data/docs.checksum';
/** A page and a docs.checksum in a project whose name is not ASCII. */
const named = 'docs/Prüfung ü.scriv';
const namedPage = `${named}/Files/Data/A/content.rtf`;
const namedSums = `${named}/Files/Data/docs.checksum`;
const rules = `${scrivMergeRules.map(({ line }) => line).join('\n')}\n`;

const done = { ok: true, out: '', err: '' };

const head = (repo: string) => resolveRef({ fs, dir: repo, ref: 'HEAD' });

/** The file git keeps the commit of a merge in progress in. */
const mergeHead = (repo: string) => join(repo, '.git', 'MERGE_HEAD');

/** The file git keeps the message of a merge in progress in. */
const mergeMessage = (repo: string) => join(repo, '.git', 'MERGE_MSG');

/** Who commits in a test repository. */
const COMMITTER = { 'user.name': TEST_AUTHOR.name, 'user.email': TEST_AUTHOR.email };

/**
 * The merge in git that stops before its commit: isomorphic-git's merge in memory. A fast-forward
 * moves the branch, as git's does. A merge leaves the index and the working tree at the merge,
 * with MERGE_HEAD and git's message in MERGE_MSG, and HEAD where it was.
 */
async function mergeWithNoCommit(cwd: string, ref: string) {
  const ours = (await currentBranch({ fs, dir: cwd }))!;
  const made = await merge({
    fs,
    dir: cwd,
    ours,
    theirs: ref,
    author: TEST_AUTHOR,
    noUpdateBranch: true,
  });
  if (made.fastForward) {
    await writeRef({ fs, dir: cwd, ref: `refs/heads/${ours}`, value: made.oid!, force: true });
    await checkout({ fs, dir: cwd, ref: ours, force: true });
  } else if (made.mergeCommit) {
    await checkout({ fs, dir: cwd, ref: made.oid!, force: true, noUpdateHead: true });
    memory.write(mergeHead(cwd), `${await resolveRef({ fs, dir: cwd, ref })}\n`);
    memory.write(mergeMessage(cwd), `Merge branch '${ref}' into ${ours}\n`);
  }
  return done;
}

beforeEach(() => {
  vi.mocked(runDriver).mockResolvedValue(done);
  vi.mocked(gitMerge).mockImplementation(mergeWithNoCommit);
  vi.mocked(conflictedFiles).mockResolvedValue([]);
  vi.mocked(mergeStat).mockResolvedValue('1 file changed, 1 insertion(+), 1 deletion(-)');
});

/** Checks out `ref` in `repo`, its files too. */
const switchTo = (repo: string, ref: string) => checkout({ fs, dir: repo, ref, force: true });

/**
 * A repository on branch `work`, set up, with main's rules and two projects' pages and
 * docs.checksum files committed, and a way to commit on main and come back to work.
 */
async function workRepo(files: Readonly<Record<string, string>> = {}) {
  const repo = await memoryRepo(
    {
      'code.ts': 'one\n',
      [page]: 'one\n',
      [sums]: 'a/content.rtf=1\n',
      [namedPage]: 'one\n',
      [namedSums]: 'a/content.rtf=1\n',
      '.gitattributes': rules,
      ...files,
    },
    { ...setUpConfig, ...COMMITTER },
  );
  await branch({ fs, dir: repo, ref: 'work', checkout: true });
  /** Commits `text` to `file` on main, and comes back to work. */
  const onMain = async (file: string, text: string) => {
    await switchTo(repo, 'main');
    const made = await commitFiles(repo, { [file]: text });
    await switchTo(repo, 'work');
    return made;
  };
  const commit = (file: string, text: string) => commitFiles(repo, { [file]: text });
  return { repo, onMain, commit };
}

describe('mergeRef refuses', () => {
  it('outside a repository', async () => {
    expect(await mergeRef(memory.folder(), 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'not a repository',
    });
  });

  it('a ref that names no commit', async () => {
    expect(await mergeRef((await workRepo()).repo, 'nowhere', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'unknown ref',
    });
  });

  it('on a detached HEAD', async () => {
    const { repo } = await workRepo();
    memory.write(join(repo, '.git', 'HEAD'), `${await head(repo)}\n`);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'detached HEAD',
    });
  });

  it('the branch it is on, by any name', async () => {
    const { repo } = await workRepo();
    for (const name of ['work', 'refs/heads/work', 'HEAD']) {
      expect(await mergeRef(repo, name, driverCommandLine)).toEqual({
        outcome: 'refused',
        why: 'same branch',
      });
    }
  });

  it('with uncommitted changes, naming them, and leaves the branch where it was', async () => {
    const { repo, onMain } = await workRepo();
    await onMain('code.ts', 'main\n');
    write(repo, 'code.ts', 'edited\n');
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'uncommitted changes',
      detail: [' M code.ts'],
    });
    expect(await head(repo)).toBe(before);
    expect(gitMerge).not.toHaveBeenCalled();
  });

  it('with uncommitted changes to a file whose name is not ASCII, named as it is', async () => {
    const { repo, commit } = await workRepo();
    await commit('Prüfung ü.md', 'one\n');
    write(repo, 'Prüfung ü.md', 'edited\n');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'uncommitted changes',
      detail: [' M Prüfung ü.md'],
    });
  });

  it('with changes staged, gone or new in the index, as git status gives each', async () => {
    const { repo } = await workRepo({ 'gone.ts': 'gone\n', 'staged.ts': 'one\n' });
    const { add, remove } = await import('isomorphic-git');
    write(repo, 'staged.ts', 'two\n');
    await add({ fs, dir: repo, filepath: 'staged.ts' });
    await remove({ fs, dir: repo, filepath: 'gone.ts' });
    await memory.calls.unlink(join(repo, 'code.ts'));
    write(repo, 'new.ts', 'new\n');
    await add({ fs, dir: repo, filepath: 'new.ts' });
    write(repo, 'untracked.ts', 'untracked\n');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'uncommitted changes',
      detail: [' D code.ts', 'D  gone.ts', 'A  new.ts', 'M  staged.ts'],
    });
  });

  it('during a merge', async () => {
    const { repo } = await workRepo();
    memory.write(join(repo, '.git', 'MERGE_HEAD'), `${await head(repo)}\n`);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'merge in progress',
    });
  });

  it('when a driver is not set, setting nothing', async () => {
    const { repo, onMain } = await workRepo();
    await onMain('code.ts', 'main\n');
    const key = 'merge.scriv-checksums.driver';
    await setConfig({ fs, dir: repo, path: key, value: undefined });
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'drivers not set',
    });
    expect(await getConfig({ fs, dir: repo, path: key })).toBeUndefined();
  });

  it('when a driver is set but does not run, with what it said', async () => {
    const { repo } = await workRepo();
    vi.mocked(runDriver).mockImplementation(async (_cwd, command) => ({
      ok: false,
      out: '',
      err: `Unknown command ${command.split(' ')[1]}`,
    }));
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'driver fails',
      detail: [
        'scriv-tools version merge-scrivx %O %A %B %P: Unknown command version',
        'scriv-tools version merge-checksums %O %A %B %P: Unknown command version',
        'scriv-tools version merge-page %O %A %B %P: Unknown command version',
        'scriv-tools version merge-styles %O %A %B %P: Unknown command version',
      ],
    });
  });

  it('when neither side has the .scriv rules committed', async () => {
    const repo = await memoryRepo({ 'code.ts': 'one\n' }, setUpConfig);
    await branch({ fs, dir: repo, ref: 'work' });
    await commitFiles(repo, { 'code.ts': 'main\n' });
    await switchTo(repo, 'work');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'refused',
      why: 'no merge rules',
    });
    expect(gitMerge).not.toHaveBeenCalled();
  });
});

describe('mergeRef merges', () => {
  it('merges in a clone that has no diff driver, which a merge does not need', async () => {
    const { repo } = await workRepo();
    await setConfig({ fs, dir: repo, path: 'diff.scriv.textconv', value: undefined });
    await setConfig({ fs, dir: repo, path: 'diff.scriv.xfuncname', value: undefined });
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'up to date',
    });
  });

  it('says so when the branch already has the ref', async () => {
    const { repo } = await workRepo();
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'up to date',
      ref: 'main',
      rulesFromRef: false,
    });
    expect(gitMerge).toHaveBeenCalledWith(repo, 'main', undefined);
  });

  it('by merge, and lists what came in, newest first, down the first-parent line', async () => {
    const { repo, commit, onMain } = await workRepo();
    await commit('branch.ts', 'branch\n');
    const first = await onMain('code.ts', 'main\n');
    const second = await onMain('more.ts', 'more\n');
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'merged',
      ref: 'main',
      rulesFromRef: false,
      came: [`${second.slice(0, 7)} changes more.ts`, `${first.slice(0, 7)} changes code.ts`],
      stat: '1 file changed, 1 insertion(+), 1 deletion(-)',
    });
    expect(gitMerge).toHaveBeenCalledWith(repo, 'main', undefined);
    expect(mergeStat).toHaveBeenCalledWith(repo, before);
  });

  it("with each commit's id as short as git gives it, by core.abbrev", async () => {
    const { repo, commit, onMain } = await workRepo();
    await commit('branch.ts', 'branch\n');
    await setConfig({ fs, dir: repo, path: 'core.abbrev', value: '10' });
    const tip = await onMain('code.ts', 'main\n');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'merged',
      came: [`${tip.slice(0, 10)} changes code.ts`],
    });
  });

  it('a remote-tracking ref, without fetching', async () => {
    const { repo, commit } = await workRepo();
    await commit('branch.ts', 'branch\n');
    await switchTo(repo, 'main');
    const tip = await commitFiles(repo, { 'code.ts': 'main\n' });
    await writeRef({ fs, dir: repo, ref: 'refs/remotes/origin/main', value: tip });
    await switchTo(repo, 'work');
    expect(await mergeRef(repo, 'origin/main', driverCommandLine)).toMatchObject({
      outcome: 'merged',
      came: [`${tip.slice(0, 7)} changes code.ts`],
    });
    expect(gitMerge).toHaveBeenCalledWith(repo, 'origin/main', undefined);
  });

  it("with the ref's rules when the branch was cut before them", async () => {
    const repo = await memoryRepo({ 'code.ts': 'one\n', [page]: 'one\n' }, setUpConfig);
    await branch({ fs, dir: repo, ref: 'work' });
    await commitFiles(repo, { '.gitattributes': rules });
    await switchTo(repo, 'work');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'merged',
      rulesFromRef: true,
    });
    expect(gitMerge).toHaveBeenCalledWith(repo, 'main', 'main');
  });

  it('leaves a conflicted merge in progress, the .scriv pages apart from other files', async () => {
    const { repo } = await workRepo();
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: 'Automatic merge failed', err: '' });
    vi.mocked(conflictedFiles).mockResolvedValue([page, 'code.ts']);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'conflicted',
      ref: 'main',
      rulesFromRef: false,
      scriv: [page],
      other: ['code.ts'],
      driven: [],
      said: [],
    });
    expect(conflictedFiles).toHaveBeenCalledWith(repo);
  });

  it('names a project whose name is not ASCII as it is, its driver-merged files apart from its pages', async () => {
    const { repo } = await workRepo();
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: `Conflict in ${namedSums}` });
    vi.mocked(conflictedFiles).mockResolvedValue([namedPage, namedSums]);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'conflicted',
      ref: 'main',
      rulesFromRef: false,
      scriv: [namedPage],
      other: [],
      driven: [namedSums],
      said: [`Conflict in ${namedSums}`],
    });
  });

  it('counts a conflict only a driver left as a conflict', async () => {
    const { repo } = await workRepo();
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: '', err: '' });
    vi.mocked(conflictedFiles).mockResolvedValue([sums]);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'conflicted',
      scriv: [],
      other: [],
      driven: [sums],
    });
  });

  it('leaves the merge in progress, and says why, when its commit fails', async () => {
    const { repo, commit, onMain } = await workRepo();
    await commit('branch.ts', 'branch\n');
    await onMain('code.ts', 'main\n');
    for (const variable of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME', 'EMAIL']) {
      vi.stubEnv(variable, undefined);
    }
    for (const key of Object.keys(COMMITTER)) {
      await setConfig({ fs, dir: repo, path: key, value: undefined });
    }
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'not committed',
      ref: 'main',
      rulesFromRef: false,
      said: "git has no name and email to commit with. Set git's user.name and user.email, then try again.",
    });
    expect(await head(repo)).toBe(before);
    expect(memory.has(mergeHead(repo))).toBe(true);
  });

  it('reports a merge that fails without a conflict, as git said it', async () => {
    const { repo } = await workRepo();
    const said = 'error: The following untracked working tree files would be overwritten by merge:';
    vi.mocked(gitMerge).mockResolvedValue({ ok: false, out: 'Updating', err: said });
    vi.mocked(conflictedFiles).mockResolvedValue([]);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toEqual({
      outcome: 'failed',
      ref: 'main',
      rulesFromRef: false,
      said: `Updating\n${said}`,
    });
  });
});

describe('mergeRef commits the merge itself', () => {
  it("on HEAD and the ref, with git's message, and ends the merge", async () => {
    const { repo, commit, onMain } = await workRepo();
    await commit('branch.ts', 'branch\n');
    const tip = await onMain('code.ts', 'main\n');
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({ outcome: 'merged' });
    const made = await readCommit({ fs, dir: repo, oid: await head(repo) });
    expect(made.commit.parent).toEqual([before, tip]);
    expect(made.commit.message).toBe("Merge branch 'main' into work\n");
    expect(made.commit.committer).toMatchObject({
      name: TEST_AUTHOR.name,
      email: TEST_AUTHOR.email,
    });
    expect(memory.has(mergeHead(repo))).toBe(false);
    expect(memory.has(mergeMessage(repo))).toBe(false);
    expect(await currentBranch({ fs, dir: repo })).toBe('work');
  });

  it('makes none after a fast-forward, which has no merge to commit', async () => {
    const { repo, onMain } = await workRepo();
    const tip = await onMain('code.ts', 'main\n');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({ outcome: 'merged' });
    expect(await head(repo)).toBe(tip);
  });

  it('leaves a merge that stopped on a conflict for the person to finish', async () => {
    const { repo, commit, onMain } = await workRepo();
    await commit('branch.ts', 'branch\n');
    await onMain('code.ts', 'main\n');
    vi.mocked(gitMerge).mockImplementation(async (cwd, ref) => {
      await mergeWithNoCommit(cwd, ref);
      return { ok: false, out: '', err: '' };
    });
    vi.mocked(conflictedFiles).mockResolvedValue([page]);
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'conflicted',
    });
    expect(await head(repo)).toBe(before);
    expect(memory.has(mergeHead(repo))).toBe(true);
  });
});

/** A project's styles file, with `styles` after the fixture's own. */
async function stylesXml(...styles: FixtureStyle[]) {
  const { dir, files } = fixtureFiles({ items: [], styles });
  return latin1Text(await files.promises.readFile(stylesFilePath(dir)));
}

describe('mergeRef completes the styles of a project', () => {
  const list = 'Docs.scriv/Files/styles.xml';
  const aside: FixtureStyle = { name: 'Aside', id: 'S-ASIDE', type: 'Char' };
  const usesAside = {
    [page]: rtfDocument(codeSpan(0, 'two')),
    'Docs.scriv/Files/Data/A/content.styles': aside.id,
  };

  /** A repository whose work branch removed a style that a page of main uses. */
  async function removedStyle() {
    const made = await workRepo({ [list]: await stylesXml(aside) });
    await made.commit(list, await stylesXml());
    await switchTo(made.repo, 'main');
    await commitFiles(made.repo, usesAside);
    await switchTo(made.repo, 'work');
    return made;
  }

  /** The styles file that the branch's last commit holds. */
  const committed = async (repo: string) => {
    const { blob } = await readBlob({ fs, dir: repo, oid: await head(repo), filepath: list });
    return latin1Text(blob);
  };

  it('keeps a style in the merge commit that this branch removed and a page of the ref uses', async () => {
    const { repo } = await removedStyle();
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({ outcome: 'merged' });
    expect(await committed(repo)).toBe(await stylesXml(aside));
    expect(memory.text(join(repo, list))).toBe(await stylesXml(aside));
  });

  it('stops before the commit where a style that it puts back has the name of another', async () => {
    const again = { ...aside, id: 'S-AGAIN' };
    const { repo, commit } = await removedStyle();
    await commit(list, await stylesXml(again));
    const before = await head(repo);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'conflicted',
      scriv: [],
      driven: [list],
      said: [
        `${list}: Styles: 2 styles have the name "Aside": S-ASIDE and S-AGAIN. Give each one a name of its own`,
      ],
    });
    expect(await head(repo)).toBe(before);
    expect(memory.has(mergeHead(repo))).toBe(true);
  });

  it('leaves a list that lacks no style', async () => {
    const { repo, commit, onMain } = await workRepo({ [list]: await stylesXml(aside) });
    await commit('branch.ts', 'branch\n');
    await onMain('code.ts', 'main\n');
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({ outcome: 'merged' });
    expect(await committed(repo)).toBe(await stylesXml(aside));
  });

  it('leaves the list of a project whose styles file is in conflict', async () => {
    const { repo } = await removedStyle();
    vi.mocked(gitMerge).mockImplementation(async (cwd, ref) => {
      await mergeWithNoCommit(cwd, ref);
      return { ok: false, out: '', err: '' };
    });
    vi.mocked(conflictedFiles).mockResolvedValue([list]);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'conflicted',
      driven: [list],
      said: [],
    });
    expect(memory.text(join(repo, list))).toBe(await stylesXml());
  });

  it('commits nothing, and says why, where it cannot read a list that a branch changed', async () => {
    const { repo, commit, onMain } = await workRepo({ [list]: await stylesXml(aside) });
    await commit(list, 'no XML');
    await onMain('code.ts', 'main\n');
    const before = await head(repo);
    const stopped = await mergeRef(repo, 'main', driverCommandLine);
    expect(stopped).toMatchObject({
      outcome: 'not committed',
      said: expect.stringContaining(list),
    });
    expect(await head(repo)).toBe(before);
  });

  it('says why beside the conflicts, where a merge has both', async () => {
    const { repo, commit, onMain } = await workRepo({ [list]: await stylesXml(aside) });
    await commit(list, 'no XML');
    await onMain('code.ts', 'main\n');
    vi.mocked(gitMerge).mockImplementation(async (cwd, ref) => {
      await mergeWithNoCommit(cwd, ref);
      return { ok: false, out: '', err: 'CONFLICT' };
    });
    vi.mocked(conflictedFiles).mockResolvedValue(['code.ts']);
    expect(await mergeRef(repo, 'main', driverCommandLine)).toMatchObject({
      outcome: 'conflicted',
      said: ['CONFLICT', expect.stringContaining(list)],
    });
  });
});

describe('scrivProject', () => {
  it.each([
    ['docs/Docs.scriv/Files/Data/A/content.rtf', 'docs/Docs.scriv'],
    ['Docs.scriv/Docs.scrivx', 'Docs.scriv'],
    ['notes.scriv', undefined],
    ['packages/code.ts', undefined],
  ])('%s is in %s', (path, project) => {
    expect(scrivProject(path)).toBe(project);
  });
});
