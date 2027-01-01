/** What a project keeps beside its text. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { shownTitle } from '../binder/item-refused.ts';
import { readProjectFiles } from '../project/project-files.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import {
  readSnapshots,
  snapshotDateSchema,
  snapshotText,
  takeSnapshot,
} from '../project/snapshots.ts';
import { deleteSnapshot } from '../project/snapshot-delete.ts';
import { project, asksFirst, asksFirstInput, deleteAhead, json } from './args.ts';
import { wholeItemSelector, selected, selectorInput, onlyItem } from './selected.ts';
import {
  alwaysJson,
  alwaysJsonInput,
  SAVED,
  tell,
  writing,
  writingInput,
  wrote,
} from './saving.ts';
import { diskCalls } from '../project/local-files.ts';
import { projectAt } from './opened.ts';
import { defineInputCommand } from './input-command.ts';

/** The project's folder and files, and the item that the selector of a command's input names. */
async function snapshotted(input: { project: string; selector: readonly string[] }) {
  const { project: opened, model, selector } = await selected(input);
  const item = await onlyItem(model, selector);
  return { dir: opened.dir, files: opened.files, id: item.id, item };
}

/** A positional argument that comes last, after the selector. */
const lastArgument = (description: string) =>
  ({ type: 'positional', description: `${description} Put it last.`, required: true }) as const;

/** The snapshot a command names, by its date. */
const SNAPSHOT = lastArgument('The date of the snapshot, as the list gives it.');

/** The arguments of `project files`. */
const projectFilesArgs = { project, ...alwaysJson } satisfies ArgsDef;

/** The whole input of `project files`. */
const projectFilesInput = z.object({ project: z.string(), ...alwaysJsonInput });

/** Runs `project files` on its input. */
async function runProjectFiles(
  _context: CommandContext<typeof projectFilesArgs>,
  args: z.infer<typeof projectFilesInput>,
) {
  const opened = await projectAt(args.project);
  const { unsupported: _, ...files } = await readProjectFiles(opened.dir, opened.files);
  printJson(files);
}

/** The arguments of `snapshot list`. */
const snapshotListArgs = {
  project,
  selector: wholeItemSelector,
  json: json(
    'Print the snapshots as a JSON array, with the fields date, title and styleIds. A snapshot with no title has no title field.',
  ),
} satisfies ArgsDef;

/** What each snapshot command takes first: the project, and the item's selector. */
const snapshottedInput = { project: z.string(), selector: selectorInput };

/** The whole input of `snapshot list`. */
const snapshotListInput = z.object({ ...snapshottedInput, json: writingInput.json });

/** Runs `snapshot list` on its input. */
async function runSnapshotList(
  _context: CommandContext<typeof snapshotListArgs>,
  args: z.infer<typeof snapshotListInput>,
) {
  const { dir, id } = await snapshotted(args);
  const snapshots = await readSnapshots(dir, id);
  if (args.json) {
    printJson(snapshots);
    return;
  }
  for (const { date, title = '' } of snapshots) {
    process.stdout.write(`${date}\t${title}\n`);
  }
}

/** The arguments of `snapshot take`. */
const snapshotTakeArgs = {
  project,
  selector: wholeItemSelector,
  title: lastArgument('The title of the snapshot.'),
  ...writing,
} satisfies ArgsDef;

/** The whole input of `snapshot take`. */
const snapshotTakeInput = z.object({ ...snapshottedInput, title: z.string(), ...writingInput });

/** Runs `snapshot take` on its input. */
async function runSnapshotTake(
  _context: CommandContext<typeof snapshotTakeArgs>,
  args: z.infer<typeof snapshotTakeInput>,
) {
  const { dir, files, id } = await snapshotted(args);
  // A dry run takes it into the files in memory alone, which no save writes back.
  const into = args['dry-run'] ? files.promises : diskCalls;
  const before = new Set((await readSnapshots(dir, id, into)).map(({ date }) => date));
  const written = await takeSnapshot(dir, id, args.title, new Date(), into);
  const snapshot = (await readSnapshots(dir, id, into)).find(({ date }) => !before.has(date))!;
  tell(wrote(written), args, args.json ? { more: { snapshot } } : { id: snapshot.date });
}

/** The arguments of `snapshot read`. */
const snapshotReadArgs = {
  project,
  selector: wholeItemSelector,
  snapshot: SNAPSHOT,
} satisfies ArgsDef;

/** The whole input of `snapshot read`. */
const snapshotReadInput = z.object({ ...snapshottedInput, snapshot: snapshotDateSchema });

/** Runs `snapshot read` on its input. */
async function runSnapshotRead(
  _context: CommandContext<typeof snapshotReadArgs>,
  args: z.infer<typeof snapshotReadInput>,
) {
  const { dir, id } = await snapshotted(args);
  process.stdout.write(await snapshotText(dir, id, { date: args.snapshot }));
}

/** The arguments of `snapshot delete`. */
const snapshotDeleteArgs = {
  project,
  selector: wholeItemSelector,
  snapshot: SNAPSHOT,
  ...asksFirst,
  ...writing,
} satisfies ArgsDef;

/** The whole input of `snapshot delete`. */
const snapshotDeleteInput = z.object({
  ...snapshottedInput,
  snapshot: snapshotDateSchema,
  ...asksFirstInput,
  ...writingInput,
});

/** Runs `snapshot delete` on its input. */
async function runSnapshotDelete(
  _context: CommandContext<typeof snapshotDeleteArgs>,
  args: z.infer<typeof snapshotDeleteInput>,
) {
  const { dir, files, id, item } = await snapshotted(args);
  const date = args.snapshot;
  const title = await shownTitle({ dir, files }, item);
  await deleteAhead(`the snapshot dated "${date}" of "${title}"`, args);
  // A dry run deletes it from the files in memory alone, which no save writes back.
  const from = args['dry-run'] ? files.promises : diskCalls;
  try {
    tell(await deleteSnapshot(dir, id, date, from), args);
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
    throw new UsageError(error.message, ['snapshot'], EXIT.notFound);
  }
}

export const keptCommands = {
  files: defineInputCommand({
    name: 'scriv-tools project files',
    meta: { description: 'Print the files that the project keeps beside its text, as typed JSON.' },
    args: projectFilesArgs,
    input: projectFilesInput,
    run: runProjectFiles,
  }),
  snapshot: defineCommand({
    meta: { description: 'Print, take, read and delete the snapshots of an item.' },
    subCommands: {
      list: defineInputCommand({
        name: 'scriv-tools snapshot list',
        meta: {
          description:
            'Print the snapshots of the item that a selector names. Each line gives the date and the title of one snapshot, with a tab between them.',
        },
        args: snapshotListArgs,
        input: snapshotListInput,
        run: runSnapshotList,
      }),
      take: defineInputCommand({
        name: 'scriv-tools snapshot take',
        meta: {
          description:
            'Take a snapshot of the text of the item that a selector names, and print the date of the snapshot.',
        },
        args: snapshotTakeArgs,
        input: snapshotTakeInput,
        run: runSnapshotTake,
      }),
      read: defineInputCommand({
        name: 'scriv-tools snapshot read',
        meta: {
          description: 'Print the RTF text of a snapshot of the item that a selector names.',
        },
        args: snapshotReadArgs,
        input: snapshotReadInput,
        run: runSnapshotRead,
      }),
      delete: defineInputCommand({
        name: 'scriv-tools snapshot delete',
        meta: {
          description:
            "Delete a snapshot of the item that a selector names: its RTF file, and its entries in Scrivener's indexes of the snapshots of the item. " +
            `You cannot undo a delete, so the command asks first. ${SAVED}`,
        },
        args: snapshotDeleteArgs,
        input: snapshotDeleteInput,
        run: runSnapshotDelete,
      }),
    },
  }),
};
