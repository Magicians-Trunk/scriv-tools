/** The documents' text: found, written out to edit, and taken back in. */
import * as path from 'pathe';
import { buffer } from 'node:stream/consumers';
import type { ArgsDef, CommandContext } from 'citty';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import type { EditingModel } from '../edit/editable.ts';
import type { ImportEdits } from '../markdown/item-forms.ts';
import { importOptionsSchema } from '../markdown/import-refusals.ts';
import { importItems } from '../markdown/item-imports.ts';
import { itemTrails } from '../project/item-trails.ts';
import { onlyUtf8 } from '../project/files.ts';
import { diskCalls } from '../project/local-files.ts';
import { askedFormat, formRolesOf, project, mapping, rolesOf } from './args.ts';
import {
  itemSelector,
  selected,
  selectorInput,
  select,
  searched,
  onlyItem,
  fieldOf,
} from './selected.ts';
import {
  outsidePictures,
  outsidePicturesArg,
  outsidePicturesInput,
  selectedWithPictures,
} from './outside-pictures.ts';
import { saveEdits, saving, savingInput } from './saving.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { quoteSpaces } from '../compile/quote-space.ts';
import { tableSpaces } from '../compile/table-space.ts';
import { takeInFormat, takeInOutside } from '../compile/take-in.ts';
import { ITEM_INGEST, itemIngestArgs, itemIngestInput } from './item-ingest-args.ts';
import { runIngestByNames } from './ingest-by-names.ts';
import { runIngestByRules } from './ingest-by-rules.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { defineInputCommand } from './input-command.ts';
import {
  FORMS,
  ITEM_EXPORT,
  itemExportArgs,
  itemExportInput,
  runItemExport,
} from './item-export.ts';
import type { SaveOutput } from './saving.ts';

/** The FILE that names stdin, which holds the Markdown form. */
const STDIN = '-';

/**
 * Saves the items a form gives back, and says which it refused and why. Its exit code is a failure
 * if it refused any. With `--json`, the result names each refused item, with why.
 */
async function saveImport(
  model: EditingModel,
  imported: ImportEdits,
  quotes: readonly string[],
  output: SaveOutput,
): Promise<ExitCode> {
  const warnings = [...outsidePictures(model.project), ...(imported.renumbered ?? []), ...quotes];
  await saveEdits(model, imported, output, { refused: imported.refused }, { warnings });
  if (!output.json) {
    for (const { item, reason } of imported.refused) {
      process.stderr.write(`The command refused ${item} and wrote nothing for it: ${reason}\n`);
    }
  }
  return imported.refused.length > 0 ? EXIT.failed : EXIT.done;
}

/** A project whose edits find a new picture at a relative path, from the folder that the project is in. */
const withPicturesFrom = (held: EditingModel['project']): EditingModel['project'] => ({
  ...held,
  files: { ...held.files, picturesFrom: path.dirname(held.dir) },
});

/** The arguments of `item find`. */
const itemFindArgs = {
  project,
  selector: itemSelector,
  json: {
    type: 'boolean',
    description: 'Print the items as a JSON array, with the fields id, path and title.',
  },
} satisfies ArgsDef;

/** The whole input of `item find`. */
const itemFindInput = z.object({
  project: z.string(),
  selector: selectorInput,
  json: z.boolean().optional(),
});

/** Runs `item find` on its input. */
async function runItemFind(
  _context: CommandContext<typeof itemFindArgs>,
  args: z.infer<typeof itemFindInput>,
) {
  const { model, selector } = await selected(args);
  const found = await searched(model, selector);
  const rows = await itemTrails(model.project, model.documents.promises, found);
  if (args.json) {
    printJson(rows.map(({ id, trail, title }) => ({ id, path: trail, title })));
    return;
  }
  for (const { id, trail, title } of rows) {
    process.stdout.write(`${id}\t${trail}\t${title}\n`);
  }
}

/** The arguments of `item import`. */
const itemImportArgs = {
  project,
  selector: itemSelector,
  file: {
    type: 'positional',
    description:
      'The edited .md or .json file, or - to read the Markdown form from stdin. Put it last, after the text form of the selector if there is one.',
    required: true,
  },
  mapping,
  ...outsidePicturesArg,
  force: {
    type: 'boolean',
    description:
      'Take a whole item when its text has no seal from the export, or when the item changed in the project after the export. The edit writes over that change. The command still refuses an item whose compiled text changed, and an item that the file holds more than once with an edit. It also refuses a file that holds only a part of an item, where the part is not as at the export or the selector is not the one of the export.',
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item import`, with the options of the import itself. */
const itemImportInput = z.object({
  project: z.string(),
  selector: selectorInput,
  file: z.string(),
  mapping: z.string().optional(),
  ...importOptionsSchema.shape,
  ...outsidePicturesInput,
  ...savingInput,
});

/** Runs `item import` on its input, and gives back its exit code. */
async function runItemImport(
  _context: CommandContext<typeof itemImportArgs>,
  args: z.infer<typeof itemImportInput>,
): Promise<ExitCode> {
  const { model: read, selector } = await selectedWithPictures(args);
  const model = { ...read, project: withPicturesFrom(read.project) };
  const { found, places } = await select(model, selector);
  const { file } = args;
  const roles = await formRolesOf(model, args.mapping);
  const form = { places, selector: [...args.selector], roles };
  const content =
    file === STDIN
      ? onlyUtf8('stdin', await buffer(process.stdin))
      : onlyUtf8(file, await diskCalls.readFile(file));
  const options = { force: args.force };
  const imported = await importItems(model, found, { file, content }, form, options);
  const spaces = [
    ...(await quoteSpaces(model, imported.edits)),
    ...(await tableSpaces(model, imported.edits)),
  ];
  return saveImport(model, imported, spaces, args);
}

/**
 * Checks the command line of `item ingest` against the project, and changes nothing: the item that
 * the selector names, the compile format, the custom field and the mapping. It does not read the
 * files to take in, which a tool that runs before the ingest can bring.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the settings of the Source step from.
 * @returns The project's model, as it is now.
 * @throws Error What the project does not have.
 */
export async function checkItemIngest(
  args: Pick<
    z.infer<typeof itemIngestInput>,
    'project' | 'selector' | 'format' | 'file-type' | 'mapping' | 'field'
  >,
  order: Pick<OrderReader, 'files' | 'source'>,
): Promise<ScrivenerModel> {
  const { project: held, model, selector } = await selected(args);
  await takeInOutside(held, order.files);
  const source = await order.source(held);
  await takeInFormat(held, askedFormat(args));
  await onlyItem(model, selector);
  const field = args.field ?? source?.field;
  if (field !== undefined) {
    fieldOf(held, field);
  }
  await rolesOf(model, args.mapping, source?.mapping);
  return await readModel(held, askedFormat(args));
}

/**
 * Runs `item ingest` on its input: by the rules of the Source step, where the order of the model's
 * compile gives them, else by the ID in each name or a custom field.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the order of the compile from.
 */
export async function runItemIngest(
  args: z.infer<typeof itemIngestInput>,
  order: OrderReader,
): Promise<ExitCode> {
  const { project: held, model, selector } = await selectedWithPictures(args);
  await takeInOutside(held, order.files);
  const source = await order.source(held);
  if (source !== undefined) {
    return await runIngestByRules(held, selector, { source, order }, args);
  }
  return await runIngestByNames({ held, model, selector }, order, args);
}

/** The item commands on the text of items: find, export, import and ingest. */
export const textCommands = {
  find: defineInputCommand({
    name: 'scriv-tools item find',
    meta: {
      description:
        'Print the items that a selector names. With a text form, print each item whose text it names, among the items and all their subdocuments. ' +
        'Each line gives the ID, the binder path and the title of one item, with a tab between them.',
    },
    args: itemFindArgs,
    input: itemFindInput,
    run: runItemFind,
  }),
  export: defineInputCommand({
    name: 'scriv-tools item export',
    meta: {
      description: ITEM_EXPORT,
    },
    args: itemExportArgs,
    input: itemExportInput,
    run: (_context, args) => runItemExport(args, SCRIVENER_ORDER_READER),
  }),
  import: defineInputCommand({
    name: 'scriv-tools item import',
    meta: {
      description: `Put an edited .md or .json file back into the items that a selector names, and save the project. The command reads the items again first. If the command cannot make a change, it writes nothing. It takes only the text of each item, not the compiled text. It refuses an item if its compiled text changed, if the item changed in the project after the export, or if the file holds the item more than once with an edit. It saves the other items, and then fails. ${FORMS} A new picture comes in from the path of its file. A relative path starts from the folder that the project is in.`,
    },
    args: itemImportArgs,
    input: itemImportInput,
    run: runItemImport,
  }),
  ingest: defineInputCommand({
    name: 'scriv-tools item ingest',
    meta: { description: ITEM_INGEST },
    args: itemIngestArgs,
    input: itemIngestInput,
    run: (_context, args) => runItemIngest(args, SCRIVENER_ORDER_READER),
  }),
};
