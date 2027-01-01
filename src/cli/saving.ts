/**
 * The save of a command that changes the project, and what it prints, as `--json`, `--quiet` and
 * `--dry-run` ask. `--remove-leftovers` removes what writes cut short left first.
 */
import { inCommandWords } from './command-words.ts';
import { looksInChild } from './looks-in-child.ts';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { withEdits } from '../compile/apply-change-set.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { Ingested } from '../markdown/ingested.ts';
import type { FormEdits } from '../markdown/item-forms.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { heldOnDisk } from '../project/turns.ts';
import type { FormatChanges } from '../compile/format-changes.ts';
import type { OrderReader, TextsIn } from '../compile/order-reader.ts';
import type { UpdatedFile } from '../compile/updated-files.ts';

/** The options of each command that writes the project's files: what it prints, and a dry run. */
export const writing = {
  'dry-run': {
    type: 'boolean',
    description:
      'Write nothing. Print the path of each file that the command would write, and "removed" before the path of each file that it would remove.',
  },
  json: {
    type: 'boolean',
    description:
      'Print the result as JSON: the files that the command writes and removes, and its warnings.',
  },
  quiet: {
    type: 'boolean',
    alias: 'q',
    description: 'Print no paths of files. Warnings and errors still go to stderr.',
  },
} as const;

/** The input of the options in {@link writing}. */
export const writingInput = {
  'dry-run': z.boolean().optional(),
  json: z.boolean().optional(),
  quiet: z.boolean().optional(),
};

/**
 * The options of a command that writes files outside a project's save, such as a compile or a
 * new project: a dry run, and the result as JSON.
 */
export const previewing = { 'dry-run': writing['dry-run'], json: writing.json } as const;

/** The option of a command whose result is JSON, with it or without it. */
export const alwaysJson = {
  json: {
    type: 'boolean',
    description: 'Print each error as JSON too. The result of this command is always JSON.',
  },
} as const;

/** The input of the option in {@link alwaysJson}. */
export const alwaysJsonInput = { json: writingInput.json };

/** The input of the options in {@link previewing}. */
export const previewingInput = { 'dry-run': writingInput['dry-run'], json: writingInput.json };

/** What a command wrote: `written`, with no files removed and no warnings. */
export const wrote = (written: readonly string[]): Written => ({
  written,
  removed: [],
  warnings: [],
});

/**
 * The options of each command that saves the project: {@link writing}, and the removal of the files
 * that a cut-short write left.
 */
export const saving = {
  ...writing,
  'remove-leftovers': {
    type: 'boolean',
    description:
      'Remove each file that a write cut short left beside the project, then save. Without this option, the command stops on such a file, and changes nothing.',
  },
} as const;

/** The input of the options in {@link saving}. */
export const savingInput = { ...writingInput, 'remove-leftovers': z.boolean().optional() };

/** What a command that saves the project prints, by its options. */
export interface SaveOutput {
  'dry-run'?: boolean | undefined;
  json?: boolean | undefined;
  quiet?: boolean | undefined;
  'remove-leftovers'?: boolean | undefined;
}

/** What a command prints besides the files of its save. */
export interface Told {
  /** The ID of what the command made, on stdout. The files then go to stderr. */
  id?: string;
  /** The new files that the change wrote before the save, for the command to list with the save's. */
  written?: readonly string[];
  /** More of the result, which only the JSON gives, such as conflicts. */
  more?: Record<string, unknown>;
  /** What the person should know of the change itself, besides the save's own warnings. */
  warnings?: readonly string[];
  /** What the change did, in lines on stderr, which `--quiet` leaves out. The JSON has it in `more`. */
  notes?: readonly string[];
}

/** What the help of a command that saves the project says it prints. */
export const SAVED =
  'The command prints the path of each file that it writes, and "removed" before the path of each file that it removes. With --dry-run, it writes nothing.';

/** Says a line on stderr. */
const say = (line: string) => void process.stderr.write(`${line}\n`);

/** What a write did: the files it wrote and removed, and the warnings. */
export interface Written {
  written: readonly string[];
  removed: readonly string[];
  warnings: readonly string[];
}

/**
 * The project a command saves, as `output` asks: the project itself, or with `--dry-run`, the
 * project over a copy of its files in memory, which writes nothing back to the file system it came
 * from.
 */
export function projectFor(opened: Project, output: SaveOutput): Project {
  if (!output['dry-run']) {
    return opened;
  }
  return copyInMemory(opened);
}

/**
 * Prints what a write did and anything to know, as `output` asks. With `--json`, the result is
 * one JSON object on stdout: `id` when the command made something, `dryRun`, `written`, `removed`
 * and `warnings`, with `told.more`. Otherwise the files go to stdout, or to stderr when the
 * command prints an ID, and `--quiet` leaves them out. A removed file has `removed` before its path.
 */
export function tell(done: Written, output: SaveOutput, told: Told = {}): void {
  const dryRun = output['dry-run'] === true;
  const warnings = [...done.warnings, ...(told.warnings ?? [])];
  if (output.json) {
    const { written, removed } = done;
    const id = told.id === undefined ? {} : { id: told.id };
    printJson({ ...id, ...told.more, dryRun, written, removed, warnings });
    return;
  }
  const files = told.id === undefined ? process.stdout : process.stderr;
  if (!output.quiet) {
    for (const line of [...done.written, ...done.removed.map((file) => `removed ${file}`)]) {
      files.write(`${line}\n`);
    }
  }
  for (const note of output.quiet ? [] : (told.notes ?? [])) {
    say(note);
  }
  for (const warning of warnings) {
    say(warning);
  }
  if (dryRun) {
    say('The command wrote nothing, because --dry-run was given.');
  }
  if (told.id !== undefined) {
    process.stdout.write(`${told.id}\n`);
  }
}

/**
 * Saves, and prints what it wrote and anything to know, as `output` asks (see {@link tell}): the
 * save's warnings, then those of the change. With `--dry-run`, the save makes each file in memory
 * and writes none.
 */
export async function save(
  opened: Project,
  { warnings: said = [], ...changes }: FormatChanges,
  output: SaveOutput,
  told: Told = {},
): Promise<void> {
  const target = projectFor(opened, output);
  const warnings = [...said, ...(told.warnings ?? [])];
  const saved = await inCommandWords(() =>
    saveProject(target, {
      ...changes,
      removeLeftovers: output['remove-leftovers'],
      looksOutside: looksInChild(),
    }),
  );
  // The save removes a file that the change wrote and nothing uses. The project never had it.
  const made = new Set(told.written);
  const gone = new Set(saved.removed);
  const written = [...new Set([...made, ...saved.written])].filter((file) => !gone.has(file));
  const removed = saved.removed.filter((file) => !made.has(file));
  tell({ ...saved, written, removed }, output, {
    ...told,
    ...(warnings.length > 0 && { warnings }),
  });
}

/** The edits to save, with the documents of the changes that an ingest made beside them. */
type SavedEdits = FormEdits & Pick<Ingested, 'documents'>;

/**
 * Saves the edits a form comes to, or stops on what stops them, and writes nothing. `beforeSave`
 * looks at the project first, on a copy in memory with the edits saved, and can stop the save. It
 * hears of the files that `cameIn` and `updated` name. `lastly` can stop the save too, right before its first write.
 * `saved` runs once the project is saved, before another process can write it.
 */
export async function saveEdits(
  model: EditingModel,
  { edits, problems, formats, passedOver = [], documents: made = new Map() }: SavedEdits,
  output: SaveOutput,
  more: Record<string, unknown>,
  {
    beforeSave,
    cameIn = [],
    updated = [],
    texts = { records: new Map(), kept: new Map() },
    lastly,
    saved,
    ...told
  }: Pick<Told, 'warnings' | 'notes'> &
    Pick<OrderReader, 'beforeSave'> & {
      cameIn?: readonly string[];
      updated?: readonly UpdatedFile[] | undefined;
      texts?: TextsIn;
      lastly?: () => Promise<void>;
      saved?: () => Promise<void>;
    } = {},
): Promise<void> {
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  const documents = await withEdits(model, made, edits);
  const changes = { documents, ...(formats ? { formats } : {}) };
  if (beforeSave !== undefined && output['dry-run'] !== true) {
    const copy = projectFor(model.project, { 'dry-run': true });
    await saveProject(copy, { ...changes, removeLeftovers: output['remove-leftovers'] });
    await beforeSave(copy, cameIn, updated, texts);
  }
  const last = { ...changes, ...(lastly ? { beforeWrite: lastly } : {}), warnings: passedOver };
  const { dir, fileSystem } = model.project;
  // A dry run writes nothing, so it waits for no other process.
  await heldOnDisk([dir], output['dry-run'] ? undefined : fileSystem, async () => {
    await save(model.project, last, output, { more, ...told });
    await saved?.();
  });
}
