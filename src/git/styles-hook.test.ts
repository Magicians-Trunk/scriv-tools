import { describe, expect, it, vi } from 'vite-plus/test';
import { gitVersion, runDriver } from './git-cli.ts';
import { checkHooks, CONFIG_HOOKS_SINCE, hookKeys, runsConfigHooks } from './styles-hook.ts';

vi.mock('./git-cli.ts', () => ({
  gitVersion: vi.fn<typeof import('./git-cli.ts').gitVersion>(),
  runDriver: vi.fn<typeof import('./git-cli.ts').runDriver>(),
}));

/** A repository, by the folder of its worktree, which is all that the check reads. */
const repository = { top: '/repo' };

/** What the git that first runs hooks from its config, and the one before it, say of themselves. */
const [RUNS_HOOKS, BEFORE_HOOKS] = [
  `git version ${CONFIG_HOOKS_SINCE.join('.')}.0`,
  `git version ${CONFIG_HOOKS_SINCE[0]}.${CONFIG_HOOKS_SINCE[1] - 1}.0`,
];

/** What a run of git or of a command gives back. */
const ran = (ok: boolean, out: string, err = '') => ({ ok, out, err });

describe('hookKeys', () => {
  it('sets a hook before the commit of a merge and one before each commit, which run the program', () => {
    const keys = hookKeys('/opt/scriv-tools');
    expect(keys.map(({ key }) => key)).toEqual([
      'hook.scriv-styles.event',
      'hook.scriv-styles.command',
      'hook.scriv-styles-commit.event',
      'hook.scriv-styles-commit.command',
    ]);
    expect(keys.filter(({ key }) => key.endsWith('.event')).map(({ value }) => value)).toEqual([
      'pre-merge-commit',
      'pre-commit',
    ]);
    for (const { value } of keys.filter(({ key }) => key.endsWith('.command'))) {
      expect(value).toContain('e=$(/opt/scriv-tools git complete-styles 2>&1)');
    }
  });
});

describe('the line of the hooks', () => {
  const line = hookKeys('scriv-tools').find(({ key }) => key.endsWith('.command'))?.value ?? '';

  it('gives what scriv-tools said where it fails, then says that the merge goes on', () => {
    expect(line).toMatch(
      /\*\) \[ -z "\$e" \] \|\| printf '%s\\n' "\$e" >&2; echo 'The scriv-styles hook could not run scriv-tools git complete-styles, so the merge goes on with no check of its lists of styles\.' >&2;; esac$/,
    );
  });

  it('says how to fix a scriv-tools that is not there, or lacks the command, in place of what it said', () => {
    expect(line).toContain(
      "127|2) echo 'The scriv-styles hook could not run scriv-tools git complete-styles, so the merge goes on with no check of its lists of styles. To fix it, run npm install scriv-tools, then npx scriv-tools link.' >&2;;",
    );
  });
});

describe('runsConfigHooks', () => {
  it('is true from the version that runs them, and false before it or for one it cannot read', () => {
    const [major, minor] = CONFIG_HOOKS_SINCE;
    expect(runsConfigHooks(`git version ${major}.${minor}.0 (Apple Git-157)\n`)).toBe(true);
    expect(runsConfigHooks(`git version ${major}.${minor + 6}.1`)).toBe(true);
    expect(runsConfigHooks(`git version ${major + 1}.0.0`)).toBe(true);
    expect(runsConfigHooks(`git version ${major}.${minor - 1}.9`)).toBe(false);
    expect(runsConfigHooks(`git version ${major - 1}.${minor + 45}.0`)).toBe(false);
    expect(runsConfigHooks('')).toBe(false);
  });
});

describe('checkHooks', () => {
  it('runs the help of the command, and reads the version of git', async () => {
    vi.mocked(gitVersion).mockResolvedValue(ran(true, `${RUNS_HOOKS}\n`));
    vi.mocked(runDriver).mockResolvedValue(ran(true, 'help'));
    expect(await checkHooks(repository, 'scriv-tools')).toEqual({
      state: 'ready',
      git: RUNS_HOOKS,
      runsHooks: true,
    });
    expect(vi.mocked(runDriver)).toHaveBeenCalledWith(
      '/repo',
      'scriv-tools git complete-styles --help',
      undefined,
    );
  });

  it('gives what the command said where it fails, on stderr or else on stdout', async () => {
    vi.mocked(gitVersion).mockResolvedValue(ran(true, `${BEFORE_HOOKS}\n`));
    vi.mocked(runDriver).mockResolvedValue(ran(false, '', 'sh: scriv-tools: not found\n'));
    expect(await checkHooks(repository, 'scriv-tools')).toEqual({
      state: 'fails',
      git: BEFORE_HOOKS,
      runsHooks: false,
      reason: 'sh: scriv-tools: not found',
    });
    vi.mocked(runDriver).mockResolvedValue(ran(false, 'no such command\n'));
    expect(await checkHooks(repository, 'scriv-tools')).toMatchObject({
      reason: 'no such command',
    });
  });
});
