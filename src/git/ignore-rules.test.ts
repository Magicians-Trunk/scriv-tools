import { join } from 'node:path';
import { isIgnored } from 'isomorphic-git';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fs, memory, memoryRepo, write } from '@magicians/test-utils/test-disk';
import { ignoreComment, ignoreStanding, SCRIV_TOOLS, scrivIgnoreRules } from './ignore-rules.ts';
import type { SetupTool } from './ignore-rules.ts';
import { complete, readMergeSetup, setUpGit, writeMergeSetup } from './merge-rules.ts';
import { driverProgram } from './driver-program.ts';
import { ruleIn } from './setup-rules.ts';
import { openRepository } from '@magicians/git-repository';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

const [scrivTools] = scrivIgnoreRules.map((rule) => ruleIn(rule, 'docs/a.scriv'));

/** A tool on top of scriv-tools, with a line of its own. */
const OTHER: SetupTool = {
  name: 'other-tool',
  ignores: [{ line: '**/*.other', sample: 'a.scriv.other', what: 'Keeps out what it leaves.' }],
};

/** Those of `paths` that isomorphic-git's own reading of the ignore files ignores in `repo`. */
async function ignoredOf(repo: string, paths: readonly string[]) {
  const ignored: string[] = [];
  for (const filepath of paths) {
    if (await isIgnored({ fs, dir: repo, filepath })) {
      ignored.push(filepath);
    }
  }
  return ignored;
}

/** The current test's repository. */
let repo: string;

beforeEach(async () => {
  repo = await memoryRepo();
});

const standing = async (rule: typeof scrivTools) =>
  ignoreStanding((await openRepository(repo))!, rule!);

describe('the ignore rules', () => {
  it("are scriv-tools' temporary files, beside a .scriv in any folder", () => {
    expect(scrivIgnoreRules.map(({ line }) => line)).toEqual(['**/*.scriv.*.scriv-tools-writing']);
  });
});

describe('ignoreStanding', () => {
  it('is missing in a new repository', async () => {
    expect(await standing(scrivTools)).toEqual({ wanted: scrivTools, state: 'missing' });
  });

  it("counts a rule from any of git's ignore files", async () => {
    write(repo, '.git/info/exclude', '*-writing\n');
    expect(await standing(scrivTools)).toEqual({ wanted: scrivTools, state: 'present' });
  });

  it('counts a rule in a folder on the way to the sample, from that folder', async () => {
    write(repo, 'docs/.gitignore', '# saving\n*.scriv-tools-writing\n');
    expect(await standing(scrivTools)).toEqual({ wanted: scrivTools, state: 'present' });
  });

  it('is missing where another folder than that of the project is ignored', async () => {
    write(repo, '.gitignore', 'docs/\n');
    const rule = ruleIn(scrivTools!, 'a.scriv');
    const beside = { ...rule, sample: 'a.scriv.0f1e.scriv-tools-writing' };
    expect(await standing(beside)).toEqual({ wanted: beside, state: 'missing' });
    expect((await readMergeSetup(repo)).ignores).toMatchObject([{ state: 'missing' }]);
  });

  it('is set differently where a line un-ignores the sample, saying which', async () => {
    write(repo, '.gitignore', `${scrivTools!.line}\n!${scrivTools!.sample}\n`);
    expect(await standing(scrivTools)).toEqual({
      wanted: scrivTools,
      state: 'different',
      found: `.gitignore:2:!${scrivTools!.sample}`,
    });
  });

  it("lets a folder's own .gitignore decide over the top's, and the top's over info/exclude", async () => {
    write(repo, '.git/info/exclude', `!${scrivTools!.sample}\n`);
    write(repo, '.gitignore', `${scrivTools!.line}\n`);
    expect(await standing(scrivTools)).toEqual({ wanted: scrivTools, state: 'present' });
    write(repo, 'docs/.gitignore', '!*.scriv-tools-writing\n');
    expect(await standing(scrivTools)).toEqual({
      wanted: scrivTools,
      state: 'different',
      found: 'docs/.gitignore:1:!*.scriv-tools-writing',
    });
  });
});

describe('writing the ignore rules', () => {
  it("appends them under a comment to the top level's .gitignore, then has nothing to write", async () => {
    write(repo, '.gitignore', 'node_modules');
    const written = await writeMergeSetup(await readMergeSetup(repo));
    expect(written.ignores).toBe(join(repo, '.gitignore'));
    expect(memory.text(join(repo, '.gitignore'))).toBe(
      `node_modules\n${ignoreComment(SCRIV_TOOLS)}\n${scrivTools!.line}\n`,
    );
    expect(complete(await readMergeSetup(repo))).toBe(true);
    expect((await writeMergeSetup(await readMergeSetup(repo))).ignores).toBeUndefined();
  });

  it("ignores what scriv-tools leaves beside any .scriv, and nothing else's", async () => {
    await writeMergeSetup(await readMergeSetup(repo));
    const temporary = [
      'p.scriv.0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b.scriv-tools-writing',
      'docs/p.scriv.1a2b3c4d-5e6f-4081-9a2b-3c4d5e6f7081.scriv-tools-writing',
    ];
    const others = [
      'notes.scriv-tools-writing',
      'p.scriv/Files/a.rtf',
      'p.scriv/x.tmp',
      'p.scriv/Files/styles.xml.scriv-tools-writing',
    ];
    expect(await ignoredOf(repo, [...temporary, ...others])).toEqual(temporary);
  });

  it('leaves the lines that un-ignore the files as they are', async () => {
    const unignored = `!${scrivIgnoreRules[0]!.sample}\n`;
    write(repo, '.gitignore', unignored);
    expect((await writeMergeSetup(await readMergeSetup(repo))).ignores).toBeUndefined();
    expect(memory.text(join(repo, '.gitignore'))).toBe(unignored);
  });
});

/** What the repository has of what `tool` needs. */
const setup = (tool: SetupTool) => readMergeSetup(repo, driverProgram, tool);

/** The repository's `.gitignore`. */
const ignores = () => memory.text(join(repo, '.gitignore'));

describe('two tools on one repository', () => {
  it("adds the other tool's line after scriv-tools' setup, under a comment that names it", async () => {
    await setUpGit(repo);
    const before = ignores();
    expect(complete(await setup(OTHER))).toBe(false);
    await setUpGit(repo, { tool: OTHER });
    expect(ignores()).toBe(`${before}${ignoreComment(OTHER)}\n${OTHER.ignores[0]!.line}\n`);
    expect(complete(await setup(OTHER))).toBe(true);
    expect(complete(await setup(SCRIV_TOOLS))).toBe(true);
  });

  it("leaves the other tool's line as it is in scriv-tools' setup, and wants none of it", async () => {
    await setUpGit(repo, { tool: OTHER });
    const before = ignores();
    expect(before).toContain(`${OTHER.ignores[0]!.line}\n${scrivTools!.line}\n`);
    const found = await setup(SCRIV_TOOLS);
    expect(found.ignores).toEqual([{ wanted: scrivIgnoreRules[0], state: 'present' }]);
    expect(await setUpGit(repo)).toEqual({ replaced: [], keys: [], failed: [] });
    expect(ignores()).toBe(before);
  });
});
