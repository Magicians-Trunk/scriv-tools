/** Versions of a project: compared, merged, and the edits between them made elsewhere. */
import type { ArgsDef, CommandContext } from 'citty';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { itemIdSchema } from '../binder/binder-item.ts';
import { CHOSEN_SIDES } from '../compare/document-merge.ts';
import { DOCUMENT_PARTS } from '../document/document.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { DEFAULT_TIES, TIES } from '../edit/edit-rebase.ts';
import { applyProjectEdits, projectEdits } from '../edit/project-edits.ts';
import { comparisonLines, conflictLine } from '../compare/compare-lines.ts';
import { compareProjects } from '../compare/project-compare.ts';
import { mergeProjects } from '../compare/project-merge.ts';
import type { MergeConflict } from '../compare/project-merge.ts';
import { readForEditing } from '../edit/editable.ts';
import { CONFLICTS, failOn, json, project } from './args.ts';
import { alwaysJson, alwaysJsonInput, SAVED, save, saving, savingInput } from './saving.ts';
import { defineInputCommand } from './input-command.ts';
import { mergeDriverCommands } from './merge-drivers.ts';
import { projectAt } from './opened.ts';

const version = (what: string) =>
  ({
    type: 'positional',
    description: `${what}: its .scriv folder, or the .scrivx file in the .scriv.`,
    required: true,
  }) as const;

/** The arguments of `version compare`. */
const versionCompareArgs = {
  was: version('The version before'),
  now: version('The version after'),
  json: json('Print the whole comparison as JSON, with each paragraph and each word that changed.'),
} satisfies ArgsDef;

/** The version before and the version after, as a command that takes two versions takes them. */
const twoVersionsInput = { was: z.string(), now: z.string() };

/** The whole input of `version compare`. */
const versionCompareInput = z.object({ ...twoVersionsInput, json: z.boolean().optional() });

/** Runs `version compare` on its input. */
async function runVersionCompare(
  _context: CommandContext<typeof versionCompareArgs>,
  args: z.infer<typeof versionCompareInput>,
) {
  const compared = await compareProjects(
    await readForEditing(await projectAt(args.was)),
    await readForEditing(await projectAt(args.now)),
  );
  if (args.json) {
    printJson(compared);
  } else {
    for (const line of comparisonLines(compared)) {
      process.stdout.write(`${line}\n`);
    }
  }
}

const compare = defineInputCommand({
  name: 'scriv-tools version compare',
  meta: {
    description:
      'Print what changed between two versions of a project. ' +
      'This includes the binder, the text and notes of each item, synopses, styles, compile settings and formats, and project settings. ' +
      'For two versions with the same content, the command prints nothing, also when a save changed their time stamps. ' +
      'In an item, "-" is a removed paragraph, "+" is an added paragraph, and "~" is a paragraph with the same words and different formatting.',
  },
  args: versionCompareArgs,
  input: versionCompareInput,
  run: runVersionCompare,
});

/** Says each conflict on a line of its own. */
function say(conflicts: readonly MergeConflict[]): void {
  for (const each of conflicts) {
    process.stderr.write(`Conflict: ${conflictLine(each)}\n`);
  }
}

/** The version that a merge or a rebase starts from. */
const BASE = version('The version that ours and theirs both came from');

/** The arguments of `version merge`. */
const versionMergeArgs = {
  base: BASE,
  ours: version('The version to merge into'),
  theirs: version('The version to merge in'),
  take: {
    type: 'string',
    valueHint: 'ours|theirs',
    description:
      'The side whose text to keep where both changed the same place in an item: ours or theirs. If you do not give it, these places stay as conflicts.',
  },
  ...saving,
} satisfies ArgsDef;

/** The three versions that `version merge` and `version rebase` take. */
const threeVersionsInput = { base: z.string(), ours: z.string(), theirs: z.string() };

/** The whole input of `version merge`. */
const versionMergeInput = z.object({
  ...threeVersionsInput,
  take: z.enum(CHOSEN_SIDES).optional(),
  ...savingInput,
});

/** Runs `version merge` on its input, and gives back its exit code. */
async function runVersionMerge(
  _context: CommandContext<typeof versionMergeArgs>,
  args: z.infer<typeof versionMergeInput>,
): Promise<ExitCode> {
  const { take } = args;
  const merged = await mergeProjects(
    await readForEditing(await projectAt(args.base)),
    await readForEditing(await projectAt(args.ours)),
    await readForEditing(await projectAt(args.theirs)),
    { choose: take && (() => take) },
  );
  const { conflicts } = merged;
  await save(merged.project, merged.changes, args, { more: { conflicts } });
  if (!args.json) {
    say(conflicts);
  }
  return failOn(conflicts);
}

const merge = defineInputCommand({
  name: 'scriv-tools version merge',
  meta: {
    description:
      'Merge three versions of a project, and save the result into ours. ' +
      'The changes that theirs made after the base go in with the changes that ours made. ' +
      `${CONFLICTS} ${SAVED}`,
  },
  args: versionMergeArgs,
  input: versionMergeInput,
  run: runVersionMerge,
});

/** The edits that turn one version of a project into another. */
const editsBetween = async (was: string, now: string) =>
  projectEdits(
    await readForEditing(await projectAt(was)),
    await readForEditing(await projectAt(now)),
  );

/** The arguments of `version edits`. */
const versionEditsArgs = {
  was: version('The version before'),
  now: version('The version after'),
  ...alwaysJson,
} satisfies ArgsDef;

/** The whole input of `version edits`. */
const versionEditsInput = z.object({ ...twoVersionsInput, ...alwaysJsonInput });

/** Runs `version edits` on its input. */
async function runVersionEdits(
  _context: CommandContext<typeof versionEditsArgs>,
  args: z.infer<typeof versionEditsInput>,
) {
  printJson(await editsBetween(args.was, args.now));
}

const edits = defineInputCommand({
  name: 'scriv-tools version edits',
  meta: {
    description:
      'Print as JSON the edits that change one version of a project into a different version. ' +
      'They are in the order that the version apply command makes them: settings and styles, compile settings and formats, the binder, then each item.',
  },
  args: versionEditsArgs,
  input: versionEditsInput,
  run: runVersionEdits,
});

/** The arguments of `version apply`. */
const versionApplyArgs = {
  project,
  was: version('The version before'),
  now: version('The version after'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `version apply`. */
const versionApplyInput = z.object({ project: z.string(), ...twoVersionsInput, ...savingInput });

/** Runs `version apply` on its input. */
async function runVersionApply(
  _context: CommandContext<typeof versionApplyArgs>,
  args: z.infer<typeof versionApplyInput>,
) {
  const held = await readForEditing(await projectAt(args.project));
  const changes = await applyProjectEdits(held, await editsBetween(args.was, args.now));
  await save(held.project, changes, args);
}

const apply = defineInputCommand({
  name: 'scriv-tools version apply',
  meta: {
    description:
      'Make the changes between two versions on a third version of the project, and save it. ' +
      'Where the changes apply, the third version must be the same as the first. ' +
      'To undo a change, give the two versions in the opposite order. ' +
      `If an edit names a part that the project does not have, the command fails and writes nothing. ${SAVED}`,
  },
  args: versionApplyArgs,
  input: versionApplyInput,
  run: runVersionApply,
});

/** What `version rebase` does, as its help says it. */
const REBASE =
  'Move the change that theirs made to one item onto the change that ours made. Both come from the base. ' +
  'The command prints as JSON the edits to make on ours, and the conflicts, which the edits leave out. ' +
  'It writes nothing, and fails with exit code 5 if there is a conflict.';

/** The arguments of `version rebase`. */
const versionRebaseArgs = {
  base: BASE,
  ours: version('The version to move the edits onto'),
  theirs: version('The version whose edits to move'),
  item: {
    type: 'string',
    valueHint: 'ID',
    description: 'The binder ID of the item.',
    required: true,
  },
  part: {
    type: 'string',
    valueHint: 'content|notes',
    description:
      'The part of the item: content for its text, or notes for its notes. If you do not give it, the command uses its text.',
  },
  ties: {
    type: 'string',
    valueHint: 'after|before',
    description:
      'Where the new paragraphs of theirs go when both add paragraphs at one place: after or before the paragraphs of ours. If you do not give it, they go after.',
  },
  ...alwaysJson,
} satisfies ArgsDef;

/** The whole input of `version rebase`. */
const versionRebaseInput = z.object({
  ...threeVersionsInput,
  item: itemIdSchema,
  part: z.enum(DOCUMENT_PARTS).default('content'),
  ties: z.enum(TIES).default(DEFAULT_TIES),
  ...alwaysJsonInput,
});

/** Runs `version rebase` on its input, and gives back its exit code. */
async function runVersionRebase(
  _context: CommandContext<typeof versionRebaseArgs>,
  args: z.infer<typeof versionRebaseInput>,
): Promise<ExitCode> {
  const versions = {
    base: await readForEditing(await projectAt(args.base)),
    theirs: await readForEditing(await projectAt(args.theirs)),
    ours: await readForEditing(await projectAt(args.ours)),
  };
  const rebased = await rebaseDocument(versions, args.item, args.part, args.ties);
  printJson(rebased);
  return failOn(rebased.conflicts);
}

const rebase = defineInputCommand({
  name: 'scriv-tools version rebase',
  meta: { description: REBASE },
  args: versionRebaseArgs,
  input: versionRebaseInput,
  run: runVersionRebase,
});

export const versionCommands = {
  compare,
  merge,
  ...mergeDriverCommands,
  edits,
  apply,
  rebase,
};
