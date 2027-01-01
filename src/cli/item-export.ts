/** `item export`: the items' text, written to two files to edit. */
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import type { BinderItem } from '../binder/binder-item.ts';
import { imagesRead } from '../compile/compile.ts';
import type { CompileOptions } from '../compile/compile.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { takeInNamed } from '../compile/outside-images.ts';
import { takeInFormat, takeInOutside } from '../compile/take-in.ts';
import type { EditingModel } from '../edit/editable.ts';
import { isAsExported, isInForm } from '../markdown/exported-files.ts';
import { exportItems, itemsExportSchema } from '../markdown/item-forms.ts';
import type { ItemParagraphs, ItemsForm } from '../markdown/item-forms.ts';
import { importItems } from '../markdown/item-imports.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import { utf8Text } from '../project/files.ts';
import { isFailedRead } from '../project/held-files.ts';
import { diskCalls } from '../project/local-files.ts';
import { readModel } from '../project/model.ts';
import type { ReadProject } from '../project/open-project.ts';
import { flatten } from '../project/project.ts';
import {
  askedFormat,
  fileTypeArgs,
  fileTypeInput,
  format,
  mapping,
  printWarning,
  project,
  formRolesOf,
  textArgs,
  textInput,
  textOptions,
} from './args.ts';
import { outputIn, replaceInput, writeOnDisk } from './on-disk.ts';
import { tell, writing, writingInput, wrote } from './saving.ts';
import { itemSelector, select, selected, selectorInput } from './selected.ts';
import { warnOfSynopses } from './synopsis-warnings.ts';
import { withoutEnding } from './typed-endings.ts';

/** What the two files of an export are for, as the help of the export and of the import says it. */
export const FORMS =
  'The .md file holds the text of the items as Markdown. ' +
  'The .json file holds the paragraphs of each item as typed data. ' +
  'Edit the .md file to change text, headings, lists, quotes and code. ' +
  'Edit the .json file to change all other parts. ' +
  'The parts that Markdown cannot show stay as they are.';

const COMPILED =
  'Each item also shows its compiled text, so that you can see replacements, prefixes, suffixes and titles. ' +
  'This text comes from the same compile that the project compile command writes. ' +
  'In the .md file, it is a fenced block after the text of the item, between two comments: ' +
  '<!-- compiled ID … --> and <!-- end of compiled ID -->. ' +
  'In the .json file, it is the "compiled" field. ' +
  'If the compile does not include an item, the item says so. ' +
  'Do not edit the compiled text. ' +
  'The item import command does not read it, and refuses an item whose compiled text changed.';

/** What `item export` does, as its help says it. */
export const ITEM_EXPORT = `Write the items that a selector names to two files, <output>.md and <output>.json, for you to edit. An item form also brings the items under them. With a text form, the command writes only the items whose text it names, as item find lists them. The command replaces the two files where they are there already. If a file holds text that is not in the project, the command writes nothing, and --replace replaces the file. ${FORMS} ${COMPILED}`;

/** The arguments of `item export`. */
export const itemExportArgs = {
  project,
  selector: itemSelector,
  mapping,
  format: {
    ...format,
    description: `${format.description} Only the compiled text uses it.`,
  },
  ...fileTypeArgs,
  ...textArgs,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    description:
      'The path of the two files, with or without .md or .json at its end. A path that ends in / is a folder, for files with the name of the project.',
    required: true,
  },
  replace: {
    type: 'boolean',
    description:
      'Replace the two files, also where one holds text that is not in the project. That text goes.',
  },
  ...writing,
} satisfies ArgsDef;

/** The whole input of `item export`, with the format its compiled text comes from. */
export const itemExportInput = z.object({
  project: z.string(),
  selector: selectorInput,
  mapping: z.string().optional(),
  format: itemsExportSchema.shape.format,
  ...fileTypeInput,
  ...textInput,
  output: z.string(),
  ...replaceInput,
  ...writingInput,
});

/**
 * Whether the project has all that a file of an export holds, so that an import of the file would
 * change nothing.
 */
async function isInProject(
  model: EditingModel,
  items: BinderItem[],
  file: { file: string; content: string },
  form: ItemsForm,
): Promise<boolean> {
  const { edits, problems, refused } = await importItems(model, items, file, form, {
    force: true,
  });
  return edits.length + problems.length + refused.length === 0;
}

/**
 * Stops on a file that an export would replace, where it holds text that is not in the project: an
 * edit that no import took in, or a file that no export wrote.
 *
 * @throws Error Which file.
 */
async function keepEdits(
  model: EditingModel,
  items: BinderItem[],
  files: readonly string[],
  form: ItemsForm,
  now: readonly ItemParagraphs[],
): Promise<void> {
  for (const file of files) {
    const bytes = await bytesIfThere(diskCalls, file);
    const content = bytes && utf8Text(bytes).text;
    if (
      content !== undefined &&
      !isAsExported(file, content) &&
      !(isInForm(file, content, now) && (await isInProject(model, items, { file, content }, form)))
    ) {
      throw new Error(
        `${file} holds text that is not in the project, so the command wrote nothing. Import the file first, give --output another path, or add --replace to replace the file.`,
      );
    }
  }
}

/**
 * Each file outside the project that the compiled text of an export reads. A compile that can't run
 * gives no compiled text, and the export says why, so it reads none. A read that fails stops the
 * export.
 */
async function compiledImages(
  held: ReadProject,
  asked: FormatRequest,
  options: CompileOptions,
  { ordered }: OrderReader,
): Promise<string[]> {
  try {
    return await imagesRead(await ordered(await readModel(held, asked)), options);
  } catch (error) {
    if (isFailedRead(error)) {
      throw error;
    }
    // The export runs the same compile, and tells what stops it, or stops on it.
    return [];
  }
}

/**
 * Runs `item export` on its input.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the order of the compile from.
 */
export async function runItemExport(
  args: z.infer<typeof itemExportInput>,
  order: OrderReader,
): Promise<void> {
  const { project: held, model, selector } = await selected(args);
  const { found, places } = await select(model, selector);
  const exported = new Set(places ? places.map(({ item }) => item) : flatten(found));
  await warnOfSynopses(model.project, model.documents, [...exported]);
  const roles = await formRolesOf(model, args.mapping);
  const form = {
    places,
    selector: [...args.selector],
    roles,
    ...askedFormat(args),
    options: { ...args, ...textOptions(args), onWarning: printWarning },
  };
  await takeInFormat(held, askedFormat(args));
  await takeInOutside(held, order.files);
  await takeInNamed(
    held,
    () => compiledImages(held, askedFormat(args), form.options, order),
    form.options.asksDisks,
  );
  const { markdown, structured, stopped } = await exportItems(model, found, form, order.ordered);
  if (stopped !== undefined) {
    process.stderr.write(`The files do not show compiled text: ${stopped}\n`);
  }
  const at = outputIn(withoutEnding(args.output, '.md', '.json'), held.dir);
  const files = { markdown: `${at}.md`, structured: `${at}.json` };
  if (!args.replace) {
    await keepEdits(model, found, [files.markdown, files.structured], form, structured);
  }
  if (!args['dry-run']) {
    await writeOnDisk(files.markdown, markdown);
    await writeOnDisk(files.structured, `${JSON.stringify(structured, null, 2)}\n`);
  }
  tell(wrote([files.markdown, files.structured]), args);
}
