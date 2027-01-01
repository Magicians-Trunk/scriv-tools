/** Scrivener's Processing pane: a tool that runs after the compile. */
import { NEEDS_SAMPLE, noEffect, warns } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const MMD = 'CompileFormat/MMD';
const POST = 'CompileFormat/PostProcessing';

export const processing = {
  run: {
    name: 'Post-process on command-line',
    pane: 'Processing',
    at: [`${POST}@Enabled`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
    ),
    labels: ['Post-process on command-line'],
  },
  'script-or-path': {
    name: 'Script or Path',
    pane: 'Processing',
    at: [`${POST}@Type`, `${POST}/Path`, `${POST}/Script`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
      'processing/run',
    ),
    noLabel: 'The window shows it as a text box with no label.',
  },
  shell: {
    name: 'Shell',
    pane: 'Processing',
    at: [`${POST}/Shell`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
      'processing/run',
    ),
    labels: ['Shell:'],
  },
  arguments: {
    name: 'Arguments',
    pane: 'Processing',
    at: [`${POST}/Args`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
      'processing/run',
    ),
    labels: ['Arguments:'],
  },
  environment: {
    name: 'Environment',
    pane: 'Processing',
    at: [`${POST}/Env`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
      'processing/run',
    ),
    labels: ['Environment:'],
  },
  'old-command': {
    name: 'Post-process on command-line, in the MultiMarkdown settings of the format',
    pane: 'Processing',
    at: [`${MMD}/CommandLineCustom/**`],
    state: warns(
      'The compile skips the post-processing, and writes the text as it is before the tool.',
    ),
    noField: NEEDS_SAMPLE,
    labels: ['Post-process on command-line'],
  },
  'delete-source': {
    name: 'Delete source file after processing',
    pane: 'Processing',
    at: [`${POST}@DeleteFile`],
    state: noEffect('It changes which files are left, not the text.'),
    labels: ['Delete source file after processing'],
  },
  'delete-images': {
    name: 'Delete exported image files after processing',
    pane: 'Processing',
    unread: [`${POST}@DeleteSupportingFiles`, `${POST}/DeleteSupportingFiles`],
    state: noEffect('It changes which files are left, not the text.'),
    labels: ['Delete exported image files after processing'],
  },
  'save-panel': {
    name: 'Overwrite preserves other existing files, and the other choices of the Save panel',
    pane: 'Save panel',
    state: noEffect('They change the files on the disk, not the text.'),
    labels: ['Overwrite preserves other existing files', 'Open compiled document in:'],
  },
} satisfies PaneEntries;
