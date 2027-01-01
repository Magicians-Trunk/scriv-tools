/** What `item ingest` takes on its command line, and what its help says. */
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import { fileTypeArgs, fileTypeInput, format, mapping, project } from './args.ts';
import { markdownStyleArgs, markdownStyleInput } from './markdown-style-args.ts';
import { readingArgs, readingInput } from './reading-questions.ts';
import { outsidePicturesArg, outsidePicturesInput } from './outside-pictures.ts';
import { sideArgs, sideInput } from './side-questions.ts';
import { saving, savingInput } from './saving.ts';
import { selectorInput, wholeItemSelector } from './selected.ts';

/** What the help of `item ingest` says that it does. */
export const ITEM_INGEST =
  'Put a Markdown or MDX file, or a folder of them, into the project, under the item that a selector names, and save the project. ' +
  'A file or folder finds its item by the binder ID in brackets at the end of its name, as in "Chapter [ID].md", wherever the item is. ' +
  'A file changes the parts of its item that differ, and its name gives the item its title. ' +
  'A file with no ID becomes a new item, and a folder with no ID becomes a binder folder. ' +
  'The command then renames each of them to carry its new ID, and prints its new path. ' +
  'If the command cannot make a change, it saves nothing and renames nothing.';

/** The arguments of `item ingest`. */
export const itemIngestArgs = {
  project,
  selector: wholeItemSelector,
  path: {
    type: 'positional',
    description: 'The Markdown or MDX file, or the folder of them. Put it last.',
    required: true,
  },
  format,
  ...fileTypeArgs,
  mapping,
  field: {
    type: 'string',
    valueHint: 'field ID',
    description:
      'The ID of a custom field that holds the path of each file and folder. The command finds the item of each one with no ID in its name by this field. It records the path on a new item, and renames nothing.',
  },
  ...markdownStyleArgs,
  ...readingArgs,
  ...sideArgs,
  ...outsidePicturesArg,
  ...saving,
  'dry-run': {
    type: 'boolean',
    description:
      'Write nothing. Print the path of each file that the command would write, and "removed" before the path of each file that it would remove.',
  },
  'no-input': {
    type: 'boolean',
    description:
      'Ask nothing, also in a terminal. Each file that the command asks about stays out of the project, and the command exits with 1. Such a file can be a file that moved, with other text or with the same bytes as another. It can also be a file with a place that reads in two ways, which --reading can answer. Where the project and a file both changed the same text, the project keeps its own there, the other changes of the file come in, and the command exits with 1. --side can answer that. Where the compile converts no links, two kinds of link of the project keep no other edit out, and the command names each. One that a file has as plain words beside a link of its own stays in the project. One whose words can be at more than one place goes out of it.',
  },
} satisfies ArgsDef;

/** The whole input of `item ingest`. */
export const itemIngestInput = z.object({
  project: z.string(),
  selector: selectorInput,
  path: z.string(),
  format: z.string().optional(),
  ...fileTypeInput,
  mapping: z.string().optional(),
  field: z.string().optional(),
  ...outsidePicturesInput,
  ...markdownStyleInput,
  ...readingInput,
  ...sideInput,
  'no-input': z.boolean().optional(),
  ...savingInput,
});
