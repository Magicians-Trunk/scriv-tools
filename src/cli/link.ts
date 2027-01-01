/**
 * `scriv-tools link`: puts a link to this command line in a bin folder, so `scriv-tools` runs from
 * any shell, and `--remove` takes it away.
 */
import { linkCommandParts } from '@magicians/command-line/link';
import { defineInputCommand } from './input-command.ts';

export const linkCommands = {
  link: defineInputCommand({ name: 'scriv-tools link', ...linkCommandParts('scriv-tools') }),
};
