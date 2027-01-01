/**
 * The config of a repository that `git setup` has set up, and the commands the drivers run, for
 * the `git` commands' tests.
 */
import { defineCommand } from '@magicians/command-line/commands';
import type { CommandDef } from 'citty';
import { diffKeys, driverKeys } from '../src/git/setup-rules.ts';

/** The local git config of a repository that `git setup` has set up: the drivers' keys. */
export const setUpConfig: Readonly<Record<string, string>> = Object.fromEntries(
  [...driverKeys(), ...diffKeys()].map(({ key, value }) => [key, value]),
);

/** A command that runs, and does nothing. */
const runs = () => defineCommand({ run: () => undefined });

/** A command line with the five commands the drivers run, as scriv-tools has them. */
export const driverCommandLine: CommandDef = defineCommand({
  subCommands: {
    version: defineCommand({
      subCommands: {
        'merge-scrivx': runs(),
        'merge-checksums': runs(),
        'merge-page': runs(),
        'merge-styles': runs(),
        textconv: runs(),
      },
    }),
  },
});
