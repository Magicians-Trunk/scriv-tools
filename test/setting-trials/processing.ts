/** The trials of the Processing pane. */
import type { PaneTrials, Setup } from '../setting-trial.ts';

const POST = 'CompileFormat/PostProcessing';
const OLD = 'CompileFormat/MMD/CommandLineCustom';
const on = { set: { [`${POST}@Enabled`]: 'Yes' } } satisfies Setup;

export const processingTrials = {
  run: on,
  'script-or-path': { set: { ...on.set, [`${POST}@Type`]: 'Path', [`${POST}/Path`]: '/bin/cat' } },
  shell: { set: { ...on.set, [`${POST}/Shell`]: '/bin/sh' } },
  arguments: { set: { ...on.set, [`${POST}/Args`]: '-x' } },
  environment: { set: { ...on.set, [`${POST}/Env`]: '/opt' } },
  'old-command': { set: { [`${OLD}@PostProcess`]: 'Yes', [`${OLD}/Path`]: '/bin/cat' } },
} satisfies PaneTrials;
