/** The trials of the Replacements tab and pane. */
import type { Replacement } from '../../src/compile/replacements.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const projectRows = (rows: Replacement[]) =>
  ({
    compile: ({ projectSettings }) => void (projectSettings.replacements = rows),
  }) satisfies Setup;

const formatRows = (rows: Replacement[]) =>
  ({ format: (format) => void (format.replacements = rows) }) satisfies Setup;

export const replacementsTrials = {
  'project-on': {
    base: projectRows([{ replace: 'one', with: '1', ignore: true }]),
    ...projectRows([{ replace: 'one', with: '1' }]),
  },
  'project-replace': {
    base: projectRows([{ replace: 'none', with: '1' }]),
    ...projectRows([{ replace: 'one', with: '1' }]),
  },
  'project-replace-empty': projectRows([{ replace: '', with: 'x' }]),
  'project-with': {
    base: projectRows([{ replace: 'one', with: '1' }]),
    ...projectRows([{ replace: 'one', with: '2' }]),
  },
  'project-wildcard': projectRows([{ replace: 'o$@e', with: '<$@>' }]),
  'project-wildcard-alone': projectRows([{ replace: 'one$@', with: '<$@>' }]),
  'project-regex': {
    base: projectRows([{ replace: 'on[e]', with: '1' }]),
    ...projectRows([{ replace: 'on[e]', with: '1', regex: true }]),
  },
  'project-case-sensitive': {
    base: { text: 'ONE one', ...projectRows([{ replace: 'ONE', with: '1' }]) },
    ...projectRows([{ replace: 'ONE', with: '1', caseSensitive: true }]),
  },
  'project-whole-word': {
    base: { text: 'on one', ...projectRows([{ replace: 'on', with: '1' }]) },
    ...projectRows([{ replace: 'on', with: '1', wholeWord: true }]),
  },
  'project-whole-word-pattern': {
    base: projectRows([{ replace: 'o.', with: '1', regex: true }]),
    ...projectRows([{ replace: 'o.', with: '1', regex: true, wholeWord: true }]),
  },
  'project-order': {
    base: projectRows([
      { replace: 'one', with: 'two' },
      { replace: 'two', with: '2' },
    ]),
    ...projectRows([
      { replace: 'two', with: '2' },
      { replace: 'one', with: 'two' },
    ]),
  },
  'format-on': {
    base: formatRows([{ replace: 'one', with: '1', ignore: true }]),
    ...formatRows([{ replace: 'one', with: '1' }]),
  },
  'format-replace': {
    base: formatRows([{ replace: 'none', with: '1' }]),
    ...formatRows([{ replace: 'one', with: '1' }]),
  },
  'format-replace-empty': formatRows([{ replace: '', with: 'x' }]),
  'format-with': {
    base: formatRows([{ replace: 'one', with: '1' }]),
    ...formatRows([{ replace: 'one', with: '2' }]),
  },
  'format-wildcard': formatRows([{ replace: 'one$@three', with: '<$@>' }]),
  'format-wildcard-alone': formatRows([{ replace: 'one$@', with: '<$@>' }]),
  'format-regex': {
    base: formatRows([{ replace: 'on[e]', with: '1' }]),
    ...formatRows([{ replace: 'on[e]', with: '1', regex: true }]),
  },
  'format-case-sensitive': {
    base: { text: 'ONE one', ...formatRows([{ replace: 'ONE', with: '1' }]) },
    ...formatRows([{ replace: 'ONE', with: '1', caseSensitive: true }]),
  },
  'format-whole-word': {
    base: { text: 'on one', ...formatRows([{ replace: 'on', with: '1' }]) },
    ...formatRows([{ replace: 'on', with: '1', wholeWord: true }]),
  },
  'format-whole-word-pattern': {
    base: formatRows([{ replace: 'o.', with: '1', regex: true }]),
    ...formatRows([{ replace: 'o.', with: '1', regex: true, wholeWord: true }]),
  },
  'format-order': {
    base: formatRows([
      { replace: 'one', with: 'two' },
      { replace: 'two', with: '2' },
    ]),
    ...formatRows([
      { replace: 'two', with: '2' },
      { replace: 'one', with: 'two' },
    ]),
  },
  'two-lists': {
    base: {
      ...projectRows([{ replace: 'two', with: '2' }]),
      ...formatRows([{ replace: 'one', with: 'two' }]),
    },
    ...projectRows([{ replace: 'one', with: 'two' }]),
    ...formatRows([{ replace: 'two', with: '2' }]),
  },
} satisfies PaneTrials;
