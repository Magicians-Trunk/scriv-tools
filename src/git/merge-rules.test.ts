import { join } from 'node:path';
import { getConfig, init, setConfig } from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fs, memory, memoryRepo, outsideRepo, write } from '@magicians/test-utils/test-disk';
import {
  complete,
  LinkedRulesError,
  NotARepositoryError,
  ProjectIsTopError,
  readMergeSetup,
  rulesComment,
  setUpGit,
  writeMergeSetup,
} from './merge-rules.ts';
import {
  diffKeys,
  DRIVER_STOP,
  driverKeys,
  ruleIn,
  scrivMergeRules,
  scrivRules,
} from './setup-rules.ts';
import { openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';

import { mergeAttributes } from './rule-standings.ts';
import { ruleReplacements } from './rule-replacements.ts';
vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

/** The current test's repository, and its home folder, with no git config of its own. */
let repo: string;
let home: string;

beforeEach(async () => {
  repo = await memoryRepo({ 'code.ts': 'one\n', 'docs/a.md': 'a\n' });
  home = memory.folder();
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const opened = async (cwd: string): Promise<Repository> => (await openRepository(cwd))!;

async function states(cwd: string) {
  const { rules, keys } = await readMergeSetup(cwd);
  return [...rules, ...keys].map(({ state }) => state);
}

/** Every key that setup sets. */
const allKeys = () => [...driverKeys(), ...diffKeys()];

const config = (cwd: string, key: string) => getConfig({ fs, dir: cwd, path: key });
const setKey = (cwd: string, key: string, value: string) =>
  setConfig({ fs, dir: cwd, path: key, value });

describe('the rules and keys', () => {
  it('names the install of scriv-tools where a merge driver finds none', () => {
    expect(DRIVER_STOP).toContain(
      'To fix it, run npm install scriv-tools, then npx scriv-tools link. Then merge again.',
    );
  });

  it('are the nine .gitattributes lines and the sixteen keys, running scriv-tools from PATH', () => {
    expect(scrivRules.map(({ line }) => line)).toEqual([
      '*.scrivx merge=scrivx',
      'docs.checksum merge=scriv-checksums',
      '**/*.scriv/**/*.rtf merge=scriv-page',
      '**/*.scriv/Files/Data/*/*.styles merge=scriv-page',
      '**/*.scriv/Files/Data/*/*.comments merge=scriv-page',
      '**/*.scriv/Files/styles.xml merge=scriv-styles',
      '**/*.scriv/Files/search.indexes merge=scriv-search-index',
      '*.scrivx diff=scriv',
      '**/*.scriv/**/*.rtf diff=scriv',
    ]);
    expect(allKeys().map(({ key, value }) => `${key}=${value}`)).toEqual([
      'merge.scrivx.name=scriv-tools .scrivx merge',
      `merge.scrivx.driver=scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}`,
      'merge.scriv-checksums.name=scriv-tools docs.checksum merge',
      `merge.scriv-checksums.driver=scriv-tools version merge-checksums %O %A %B %P${DRIVER_STOP}`,
      'merge.scriv-page.name=scriv-tools page merge',
      `merge.scriv-page.driver=scriv-tools version merge-page %O %A %B %P${DRIVER_STOP}`,
      'merge.scriv-styles.name=scriv-tools styles merge',
      `merge.scriv-styles.driver=scriv-tools version merge-styles %O %A %B %P${DRIVER_STOP}`,
      'hook.scriv-styles.event=pre-merge-commit',
      expect.stringMatching(
        /^hook\.scriv-styles\.command=.*\$\(scriv-tools git complete-styles 2>&1\)/,
      ),
      'hook.scriv-styles-commit.event=pre-commit',
      expect.stringMatching(
        /^hook\.scriv-styles-commit\.command=.*\$\(scriv-tools git complete-styles 2>&1\)/,
      ),
      'merge.scriv-search-index.name=scriv-tools search index: keeps ours',
      'merge.scriv-search-index.driver=true',
      'diff.scriv.textconv=scriv-tools version textconv --',
      'diff.scriv.xfuncname=^(#+ .*)$',
    ]);
  });

  it('each line applies to its own sample path', async () => {
    write(repo, '.gitattributes', scrivMergeRules.map(({ line }) => line).join('\n'));
    const samples = scrivMergeRules.map(({ sample }) => sample);
    const merges = scrivMergeRules.map(({ value }) => value);
    const repository = await opened(repo);
    expect(await mergeAttributes(repository, samples)).toEqual(merges);
    expect(
      await mergeAttributes(
        repository,
        samples.map((sample) => `docs/${sample}`),
      ),
    ).toEqual(merges);
  });
});

describe('mergeAttributes', () => {
  it('is unspecified from a branch with no commit yet', async () => {
    const empty = join(memory.folder(), 'no-commit');
    memory.mkdir(empty);
    await init({ fs, dir: empty, defaultBranch: 'main' });
    write(empty, '.gitattributes', '*.scrivx merge=scrivx\n');
    const repository = await opened(empty);
    expect(await mergeAttributes(repository, ['a.scriv/a.scrivx'])).toEqual(['scrivx']);
    expect(await mergeAttributes(repository, ['a.scriv/a.scrivx', 'b.scrivx'], 'HEAD')).toEqual([
      'unspecified',
      'unspecified',
    ]);
  });

  it("reads a folder's own .gitattributes from that folder, after the top's", async () => {
    write(repo, '.gitattributes', '*.scrivx merge=scrivx\n');
    write(repo, 'docs/.gitattributes', '*.scrivx -merge\n/top.rtf merge=binary\ndocs/ merge=x\n');
    const repository = await opened(repo);
    const paths = ['a.scrivx', 'docs/a.scrivx', 'docs/top.rtf', 'docs/deep/top.rtf'];
    expect(await mergeAttributes(repository, paths)).toEqual([
      'scrivx',
      'unset',
      'binary',
      'unspecified',
    ]);
  });

  it('gives a set, an unset and a cleared attribute as git does, the later line winning', async () => {
    write(repo, '.gitattributes', 'a.txt merge\nb.txt merge\nb.txt !merge\nc.txt merge=x -merge\n');
    expect(await mergeAttributes(await opened(repo), ['a.txt', 'b.txt', 'c.txt'])).toEqual([
      'set',
      'unspecified',
      'unset',
    ]);
  });

  it('gives no attribute to the files in a folder that a pattern matches, only to what it matches itself', async () => {
    write(repo, '.gitattributes', 'a.scriv merge=x\n# a comment\n\n**/Files merge=y\r\n');
    expect(
      await mergeAttributes(await opened(repo), ['a.scriv/a.scrivx', 'a.scriv/Files/b.rtf']),
    ).toEqual(['unspecified', 'unspecified']);
  });
});

describe('readMergeSetup', () => {
  it('stops outside a git repository', async () => {
    await expect(readMergeSetup(outsideRepo(repo))).rejects.toThrow(NotARepositoryError);
  });

  it('finds everything missing in a new repository', async () => {
    const all = scrivRules.length + allKeys().length;
    expect(await states(repo)).toEqual(Array(all).fill('missing'));
  });

  it('tells a rule or key set differently, from any file, apart from one set as wanted', async () => {
    write(repo, '.gitattributes', '*.scrivx merge=union\ndocs.checksum merge=scriv-checksums\n');
    write(repo, '.git/info/attributes', '*.rtf -merge\n');
    await setKey(repo, 'merge.scrivx.driver', 'my-own %O %A %B');
    const { rules, keys } = await readMergeSetup(join(repo));
    expect(rules).toEqual([
      {
        wanted: scrivMergeRules[0],
        state: 'different',
        found: 'merge=union',
        line: { file: '.gitattributes', number: 1, text: '*.scrivx merge=union', folder: '' },
      },
      { wanted: scrivMergeRules[1], state: 'present' },
      {
        wanted: scrivMergeRules[2],
        state: 'different',
        found: 'merge=unset',
        line: { file: '.git/info/attributes', number: 1, text: '*.rtf -merge', folder: '' },
      },
      { wanted: scrivMergeRules[3], state: 'missing' },
      { wanted: scrivMergeRules[4], state: 'missing' },
      { wanted: scrivMergeRules[5], state: 'missing' },
      { wanted: scrivMergeRules[6], state: 'missing' },
      { wanted: scrivRules[7], state: 'missing' },
      { wanted: scrivRules[8], state: 'missing' },
    ]);
    expect(keys[1]).toEqual({
      wanted: driverKeys()[1],
      state: 'different',
      found: 'my-own %O %A %B',
    });
  });
});

describe('readMergeSetup on a key', () => {
  it('takes the last value set, and a key set with no value as set differently, reading it as true as git does', async () => {
    const file = join(repo, '.git', 'config');
    memory.write(
      file,
      `${memory.text(file)}[merge "scrivx"]\n\tname = mine\n\tname = scriv-tools .scrivx merge\n\tdriver\n`,
    );
    const { keys } = await readMergeSetup(repo);
    expect(keys.slice(0, 3)).toEqual([
      { wanted: driverKeys()[0], state: 'present' },
      { wanted: driverKeys()[1], state: 'different', found: 'true' },
      { wanted: driverKeys()[2], state: 'missing' },
    ]);
  });
});

describe('writeMergeSetup', () => {
  it('appends the missing lines under a comment and sets the keys locally, then has nothing to write', async () => {
    write(repo, '.gitattributes', '*.png binary');
    const written = await writeMergeSetup(await readMergeSetup(repo));
    expect(written).toEqual({
      attributes: join(repo, '.gitattributes'),
      ignores: join(repo, '.gitignore'),
      replaced: [],
      keys: allKeys(),
      failed: [],
    });
    expect(memory.text(join(repo, '.gitattributes'))).toBe(
      ['*.png binary', rulesComment, ...scrivRules.map(({ line }) => line), ''].join('\n'),
    );
    for (const { key, value } of allKeys()) {
      expect(await config(repo, key)).toBe(value);
    }
    expect(complete(await readMergeSetup(repo))).toBe(true);
    expect(await writeMergeSetup(await readMergeSetup(repo))).toEqual({
      replaced: [],
      keys: [],
      failed: [],
    });
  });

  it('never overwrites what is set differently, and writes the rest', async () => {
    write(repo, '.gitattributes', '*.scrivx merge=union\n');
    await setKey(repo, 'merge.scrivx.driver', 'my-own %O %A %B');
    await writeMergeSetup(await readMergeSetup(repo));
    expect(memory.text(join(repo, '.gitattributes'))).toBe(
      [
        '*.scrivx merge=union',
        rulesComment,
        ...scrivRules.slice(1).map(({ line }) => line),
        '',
      ].join('\n'),
    );
    expect(await config(repo, 'merge.scrivx.driver')).toBe('my-own %O %A %B');
    expect(await config(repo, 'merge.scriv-checksums.driver')).toBe(
      `scriv-tools version merge-checksums %O %A %B %P${DRIVER_STOP}`,
    );
  });

  it('with replace, sets a driver key set differently, and changes the merge and diff of one line at once', async () => {
    write(repo, '.gitattributes', '*.scrivx merge=union -diff\r\n*.png binary\r\n');
    await setKey(
      repo,
      'merge.scrivx.driver',
      'node packages/scriv-tools/dist/cli.js merge-scrivx %O %A %B',
    );
    const setup = await readMergeSetup(repo);
    const replacements = ruleReplacements(setup);
    expect(replacements).toEqual([
      expect.objectContaining({ kind: 'change', text: '*.scrivx merge=scrivx diff=scriv' }),
    ]);
    const written = await writeMergeSetup(setup, true);
    expect(written.replaced).toEqual([join(repo, '.gitattributes')]);
    expect(written.keys.map(({ key }) => key)).toContain('merge.scrivx.driver');
    expect(await config(repo, 'merge.scrivx.driver')).toBe(
      `scriv-tools version merge-scrivx %O %A %B %P${DRIVER_STOP}`,
    );
    expect(memory.text(join(repo, '.gitattributes'))).toMatch(
      /^\*\.scrivx merge=scrivx diff=scriv\r\n\*\.png binary\r\n/,
    );
    expect((await readMergeSetup(repo)).rules[0]).toMatchObject({ state: 'present' });
  });

  it('with replace, adds the rule after a line with another pattern, where it wins for .scriv files', async () => {
    write(repo, '.gitattributes', '*.rtf merge=binary\n*.png binary\n');
    write(repo, 'docs/.gitattributes', '*.comments merge=union\n');
    const setup = await readMergeSetup(repo);
    expect(ruleReplacements(setup)).toMatchObject([
      { kind: 'add after', text: '**/*.scriv/**/*.rtf merge=scriv-page', line: { number: 1 } },
    ]);
    await writeMergeSetup(setup, true);
    expect(memory.text(join(repo, '.gitattributes'))).toMatch(
      /^\*\.rtf merge=binary\n\*\*\/\*\.scriv\/\*\*\/\*\.rtf merge=scriv-page\n\*\.png binary\n/,
    );
    const { rules } = await readMergeSetup(repo);
    expect(rules.map(({ state }) => state)).toEqual(Array(rules.length).fill('present'));
    expect(await mergeAttributes(await opened(repo), ['b.rtf'])).toEqual(['binary']);
  });

  it('with replace, makes each change to one file, from the last line up', async () => {
    write(repo, '.gitattributes', '*.scrivx merge=union\n*.rtf merge=binary\n');
    await writeMergeSetup(await readMergeSetup(repo), true);
    expect(memory.text(join(repo, '.gitattributes'))).toMatch(
      /^\*\.scrivx merge=scrivx\n\*\.rtf merge=binary\n\*\*\/\*\.scriv\/\*\*\/\*\.rtf merge=scriv-page\n/,
    );
  });

  it("with replace, leaves a rule that the git folder's own attributes give", async () => {
    write(repo, '.git/info/attributes', '*.rtf -merge\n');
    const setup = await readMergeSetup(repo);
    expect(ruleReplacements(setup)).toEqual([]);
    expect((await writeMergeSetup(setup, true)).replaced).toEqual([]);
    expect(memory.text(join(repo, '.git/info/attributes'))).toBe('*.rtf -merge\n');
  });

  it('with replace, keeps what else a line gives, and adds two rules after one line', async () => {
    write(repo, '.gitattributes', '*.scrivx -text diff=mine\n*.rtf merge=binary diff=word\n');
    await setUpGit(repo, { replace: true });
    expect(memory.text(join(repo, '.gitattributes')).split('\n').slice(0, 4)).toEqual([
      '*.scrivx -text diff=scriv',
      '*.rtf merge=binary diff=word',
      '**/*.scriv/**/*.rtf diff=scriv',
      '**/*.scriv/**/*.rtf merge=scriv-page',
    ]);
    const { rules } = await readMergeSetup(repo);
    expect(rules.map(({ state }) => state)).toEqual(Array(rules.length).fill('present'));
  });

  it('without replace, leaves a rule given differently', async () => {
    write(repo, '.gitattributes', '*.scrivx merge=union\n');
    expect((await writeMergeSetup(await readMergeSetup(repo))).replaced).toEqual([]);
    expect(memory.text(join(repo, '.gitattributes')).startsWith('*.scrivx merge=union\n')).toBe(
      true,
    );
  });

  it('gives every key the reason when the config cannot be written', async () => {
    const setup = await readMergeSetup(repo);
    const file = join(repo, '.git', 'config');
    await memory.calls.unlink(file);
    memory.mkdir(file);
    const { keys, failed } = await writeMergeSetup(setup);
    expect(keys).toEqual([]);
    expect(failed.map(({ key }) => key)).toEqual(allKeys());
    for (const { reason } of failed) {
      expect(reason).toContain('EISDIR');
    }
  });

  it('writes the top level’s .gitattributes from a folder inside the worktree', async () => {
    const { attributes } = await writeMergeSetup(await readMergeSetup(join(repo, 'docs')));
    expect(attributes).toBe(join(repo, '.gitattributes'));
  });

  it('writes no global config: a key set globally counts, and is not set again locally', async () => {
    write(home, '.gitconfig', '[merge "scrivx"]\n\tname = scriv-tools .scrivx merge\n');
    const { keys } = await writeMergeSetup(await readMergeSetup(repo));
    expect(keys.map(({ key }) => key)).not.toContain('merge.scrivx.name');
    expect(memory.text(join(home, '.gitconfig'))).toBe(
      '[merge "scrivx"]\n\tname = scriv-tools .scrivx merge\n',
    );
  });
});

describe('a clone set up by an older scriv-tools', () => {
  it('shows its hook as different, and gets the new one with replace', async () => {
    await setUpGit(repo);
    const key = 'hook.scriv-styles.command';
    const now = await config(repo, key);
    expect(now).toContain('git diff --no-textconv --quiet HEAD "$x"');
    const old = String(now).replace(' --no-textconv', '');
    await setKey(repo, key, old);
    const { keys } = await readMergeSetup(repo);
    expect(keys.find(({ wanted }) => wanted.key === key)).toMatchObject({
      state: 'different',
      found: old,
    });
    await setUpGit(repo, { replace: true });
    expect(await config(repo, key)).toBe(now);
  });
});

describe('setUpGit', () => {
  it("keeps the person's own diff of .rtf files and their diff driver, and changes nothing on a second run", async () => {
    write(repo, '.gitattributes', '*.rtf diff=word\n');
    await setKey(repo, 'diff.scriv.textconv', 'my-own');
    const written = await setUpGit(join(repo, 'docs'));
    expect(written.attributes).toBe(join(repo, '.gitattributes'));
    expect(written.keys.map(({ key }) => key)).toContain('diff.scriv.xfuncname');
    const before = [
      memory.text(join(repo, '.gitattributes')),
      memory.text(join(repo, '.git', 'config')),
    ];
    expect(before[0]).toMatch(/^\*\.rtf diff=word\n/);
    expect(before[0]).toContain('\n*.scrivx diff=scriv\n');
    expect(before[0]).not.toContain('*.rtf diff=scriv');
    expect(await config(repo, 'diff.scriv.textconv')).toBe('my-own');
    expect(await setUpGit(repo)).toEqual({ replaced: [], keys: [], failed: [] });
    expect([
      memory.text(join(repo, '.gitattributes')),
      memory.text(join(repo, '.git', 'config')),
    ]).toEqual(before);
  });

  it('stops outside a git repository', async () => {
    await expect(setUpGit(outsideRepo(repo))).rejects.toThrow(NotARepositoryError);
  });
});

describe('the setup for the paths of a project', () => {
  const NOTES = 'docs/Notes.scriv';
  const PAGE_RULE = '**/*.scriv/**/*.rtf merge=scriv-page';

  /** Where the repository stands on the merge of the RTF of the projects that git tracks. */
  const pageStandings = async () =>
    (await readMergeSetup(repo)).rules.filter(({ wanted }) => wanted.line === PAGE_RULE);

  beforeEach(async () => {
    repo = await memoryRepo({ [`${NOTES}/Notes.scrivx`]: '<a/>', 'Other.scriv/Other.scrivx': '' });
    await setUpGit(repo);
  });

  it('asks for each project that git tracks', async () => {
    expect(complete(await readMergeSetup(repo))).toBe(true);
    expect((await readMergeSetup(repo, undefined, undefined, NOTES)).rules[0]!.wanted.sample).toBe(
      `${NOTES}/Notes.scrivx`,
    );
    expect(ruleIn(scrivRules[2]!, NOTES).sample).toBe(`${NOTES}/Files/Data/a/content.rtf`);
  });

  // What git 2.54 gives docs/Notes.scriv/Files/Data/A/content.rtf for each line.
  it.each([
    ['*.rtf merge=union', 'merge=union'],
    ['*.rtf binary', 'merge=unset'],
    ['*.rtf !merge', 'merge=unspecified'],
    ['Notes.scriv/** merge=union', 'merge=union'],
  ])('is not whole where a deeper .gitattributes has %s, until replace', async (text, found) => {
    write(repo, 'docs/.gitattributes', `${text}\n`);
    const line = { file: 'docs/.gitattributes', number: 1, text, folder: 'docs' };
    expect(await pageStandings()).toMatchObject([{ state: 'different', found, line }]);
    await setUpGit(repo, { replace: true });
    expect(await pageStandings()).toMatchObject([{ state: 'present' }]);
    expect(complete(await readMergeSetup(repo))).toBe(true);
  });

  it('asks for one project alone where the caller names it', async () => {
    write(repo, 'docs/.gitattributes', '*.rtf merge=union\n');
    const of = async (project: string) =>
      complete(await readMergeSetup(repo, undefined, undefined, project));
    expect([await of(NOTES), await of('Other.scriv')]).toEqual([false, true]);
  });

  it('names no change for a line inside the .scriv, where the rule would match nothing', async () => {
    write(repo, `${NOTES}/.gitattributes`, '*.rtf merge=union\n');
    const setup = await readMergeSetup(repo);
    expect(complete(setup)).toBe(false);
    expect(ruleReplacements(setup)).toEqual([]);
  });

  it('refuses a repository whose top is a .scriv', async () => {
    const top = join(memory.folder(), 'Notes.scriv');
    memory.mkdir(top);
    await init({ fs, dir: top, defaultBranch: 'main' });
    await expect(setUpGit(top)).rejects.toThrow(ProjectIsTopError);
    expect(memory.names(top)).toEqual(['.git']);
  });

  it('reads the made-up project where the index is not one that it can read', async () => {
    write(repo, '.git/index', 'DIRC no index');
    expect((await readMergeSetup(repo)).rules[0]!.wanted.sample).toBe('a.scriv/a.scrivx');
  });
});

describe('a file of the rules that is a link', () => {
  it.each(['.gitattributes', '.gitignore'])(
    'is refused, with nothing written: %s',
    async (name) => {
      const theirs = join(memory.folder(), 'theirs');
      memory.write(theirs, `${scrivRules.map(({ line }) => line).join('\n')}\n`);
      await memory.calls.symlink(theirs, join(repo, name));
      const before = memory.text(theirs);
      await expect(setUpGit(repo)).rejects.toThrow(LinkedRulesError);
      expect(memory.text(theirs)).toBe(before);
      expect(await config(repo, 'merge.scrivx.name')).toBeUndefined();
    },
  );
});
