/** What `git setup` and `git status` say of the drivers and the hooks: whether each runs, and how to fix it. */
import type { Repository } from '@magicians/git-repository';
import { checkDrivers, diffSample, driversReady, mergeSamples } from '../git/driver-check.ts';
import type { DriverCheck } from '../git/driver-check.ts';
import { driverProgram, INSTALL_DRIVER } from '../git/driver-program.ts';
import { checkHooks, CONFIG_HOOKS_SINCE } from '../git/styles-hook.ts';
import type { HookCheck } from '../git/styles-hook.ts';
import { scrivTools } from './main.ts';

/** What the driver check found, and how to fix a driver that does not run. */
function driverLines(check: DriverCheck): string[] {
  if (check.state === 'ready') {
    return [`Driver: ${check.command} runs.`];
  }
  if (check.state === 'not set') {
    return [`Driver: ${check.key} is not set.`];
  }
  if (check.state === 'unknown') {
    return [
      `Driver: ${check.command} names a command that this scriv-tools does not have.`,
      '  To fix it, run scriv-tools git setup --replace, which sets the driver to a command that this scriv-tools has.',
    ];
  }
  if (check.state === 'other') {
    return [
      `Driver: ${check.command} is not the line that git setup writes, so the check did not run it.`,
      '  To fix it, run scriv-tools git setup --replace, which sets the driver to a command that this scriv-tools has.',
    ];
  }
  if (check.state === 'unreadable') {
    return [
      `Driver: ${check.command} is a line that scriv-tools cannot read as a command and its arguments, so the check did not run it.`,
      '  To fix it, run scriv-tools git setup --replace, which sets the driver to a command that this scriv-tools has.',
    ];
  }
  return [
    `Driver: ${check.command} fails: ${check.reason}`,
    `  To fix it, ${INSTALL_DRIVER}. Then a shell finds scriv-tools on PATH.`,
  ];
}

/** What the check of the hooks found, and how to fix a hook that does not run. */
const hookLines = (check: HookCheck): string[] =>
  check.state === 'ready'
    ? [`Hooks: ${driverProgram} git complete-styles runs.`]
    : [
        `Hooks: ${driverProgram} git complete-styles does not run: ${check.reason}`,
        `  So a plain git merge goes on with no check of its lists of styles. To fix it, ${INSTALL_DRIVER}.`,
      ];

/**
 * What to say of a git that runs no hook from the git config, or whose version the check could not
 * read. No setup fixes it, so it is a warning, and no problem. None for a git that runs them.
 */
function gitWarning(check: HookCheck): string | undefined {
  const since = CONFIG_HOOKS_SINCE.join('.');
  if (check.git === '') {
    return `Hooks: scriv-tools could not read the version of git, so it cannot tell whether git runs a hook from the git config. Git ${since} and newer run them.`;
  }
  return check.runsHooks
    ? undefined
    : `Hooks: ${check.git} runs no hook from the git config, so a plain git merge can leave a list of styles that lacks a style that a merged page uses. Git ${since} and newer run them. With this git, merge with scriv-tools git merge.`;
}

/**
 * The check of every driver and of the hooks, as the person reads it, whether all ran, and the
 * warning of a git that runs no hook from its config.
 */
export async function driversReport(repository: Repository) {
  const checks = await checkDrivers(repository, scrivTools, [...mergeSamples, diffSample]);
  const hooks = await checkHooks(repository, driverProgram);
  return {
    checks,
    hooks,
    lines: [...checks.flatMap(driverLines), ...hookLines(hooks)],
    ready: driversReady(checks) && hooks.state === 'ready',
    gitWarning: gitWarning(hooks),
  };
}
