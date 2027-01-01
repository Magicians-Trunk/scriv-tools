/** `item read`: the text of one item as the compile writes it, or its notes. */
import { filteredSelection } from './compile-group-arg.ts';
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import { readNotesAsync } from '../binder/binder-edit.ts';
import { itemPages } from '../compile/compile-files.ts';
import { readText } from '../compile/compile.ts';
import { refuseLeavingLinks } from '../compile/outside-files.ts';
import { takeInImages } from '../compile/outside-images.ts';
import { targetFileField } from '../compile/target-file.ts';
import { readForEditing } from '../edit/editable.ts';
import {
  askedFormat,
  fileTypeArgs,
  fileTypeInput,
  format,
  printWarning,
  project,
  textArgs,
  textInput,
  textOptions,
} from './args.ts';
import { leftAsWritten, quiet } from './left-as-written.ts';
import { takeInOutside } from '../compile/take-in.ts';
import { modelAt, projectAt } from './opened.ts';
import { onlyItem, selectorInput, wholeItemSelector } from './selected.ts';
import { parseSelector } from '../binder/selector.ts';
import { warnOfSynopses } from './synopsis-warnings.ts';
import type { OrderReader } from '../compile/order-reader.ts';

/** What `item read` does, as its help says it. */
export const ITEM_READ = 'Print the text of one item, as the compile writes it, or its notes.';

/** The arguments of `item read`. */
export const itemReadArgs = {
  project,
  selector: wholeItemSelector,
  format,
  ...fileTypeArgs,
  ...textArgs,
  'quiet-placeholders': quiet,
  notes: {
    type: 'boolean',
    description:
      'Print the notes of the item as plain text, in place of its text. Each paragraph is one line.',
  },
} satisfies ArgsDef;

/** The whole input of `item read`. */
export const itemReadInput = z.object({
  project: z.string(),
  selector: selectorInput,
  format: z.string().optional(),
  ...fileTypeInput,
  ...textInput,
  'quiet-placeholders': z.boolean().optional(),
  notes: z.boolean().optional(),
});

/**
 * Runs `item read` on its input. The notes of an item need no compile, so they need no order.
 *
 * @param args - The command's input.
 * @param order - Where the command takes the order of the compile from.
 */
export async function runItemRead(
  args: z.infer<typeof itemReadInput>,
  order: OrderReader,
): Promise<void> {
  const selector = parseSelector(args.selector);
  if (args.notes) {
    const { project: opened, documents } = await readForEditing(await projectAt(args.project));
    refuseLeavingLinks(opened, { refusesOutsideFiles: args['refuse-outside-files'] });
    const item = await onlyItem({ project: opened, documents }, selector);
    await warnOfSynopses(opened, documents, [item]);
    process.stdout.write(`${await readNotesAsync(opened, documents.promises, item.id)}\n`);
    return;
  }
  const options = {
    ...args,
    ...textOptions(args),
    onLeftAsWritten: leftAsWritten(args['quiet-placeholders']),
    onWarning: printWarning,
  };
  const { project: held, model: read } = await modelAt(
    args.project,
    askedFormat(args),
    options.onWarning,
  );
  await takeInOutside(held, order.files);
  const model = await order.ordered(read);
  // One document compiles whatever the contents filter takes. Only a list of pages goes by the filter.
  const { filter: _filter, ...settings } = model.settings;
  const alone = { ...model, settings };
  await takeInImages(held, alone, options);
  const item = await onlyItem(model, selector);
  await warnOfSynopses(model.project, model.documents, [item]);
  const field = targetFileField(model.project);
  // The compile that lists the pages reports nothing: the item's own read reports its own.
  const { onLeftAsWritten: _left, onWarning: _warning, ...unreported } = options;
  const pages =
    field === undefined
      ? undefined
      : async () =>
          await itemPages(model, field, item, {
            ...unreported,
            selection: await filteredSelection(model),
          });
  process.stdout.write(await readText(alone, item, options, pages));
}
