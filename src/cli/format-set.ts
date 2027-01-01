/** `format set`: the settings of a compile format, and any part of its design from a JSON file. */
import type { ArgsDef, CommandContext } from 'citty';
import { checkInput } from '@magicians/command-line/input';
import { z } from 'zod';
import { changeFormat, formatDesignChangeSchema } from '../compile/format-changes.ts';
import { projectAt } from './opened.ts';
import { project, jsonFile, yesNo, YES_NO } from './args.ts';
import { save, saving, savingInput } from './saving.ts';
import { formatInput, keyValue, lastFormat, saves, yesNoFlag } from './format-options.ts';
import { defineInputCommand } from './input-command.ts';
import { formatNameOf } from './typed-endings.ts';

/** An option that names the style of the format for one of MultiMarkdown's meanings. */
const styleMeaning = (meaning: string, does = '') =>
  ({
    type: 'string',
    valueHint: 'style',
    description: `The style of the format for ${meaning}, by its name. ${does}"" removes it.`,
  }) as const;

/** The arguments of `format set`. */
const formatSetArgs = {
  project,
  format: lastFormat,
  name: {
    type: 'string',
    description: 'The new name of the format, with or without .scrformat at its end.',
  },
  'project-metadata': {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Give the format a place for the project metadata, with its own metadata: yes or no. Without this place, a compile writes no project metadata.',
  },
  key: { type: 'string', description: 'A metadata key of the format.' },
  value: keyValue,
  'paragraph-spacing': yesNoFlag(
    'Make "Convert to plain text" change paragraph spacing into empty lines',
  ),
  pandoc: {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Write Pandoc syntax, not MultiMarkdown syntax: yes or no. With yes, links to headings go to their anchors, as [text](#anchor).',
  },
  'closing-hashes': yesNoFlag('End each title with the hashes that start it'),
  'block-quote': styleMeaning('block quotes', 'It starts each line with "> ". '),
  'code-block': styleMeaning('code blocks', 'It starts each line with a tab. '),
  'code-span': styleMeaning('code spans', 'It puts backticks around the text. '),
  caption: styleMeaning('captions'),
  design: {
    type: 'string',
    valueHint: 'file',
    description:
      'A JSON file with all or part of a design, in the form that format show prints. The parts in the file change.',
  },
  ...saving,
} satisfies ArgsDef;

/** What `format set` changes of a format, as the library takes it. */
const designChange = formatDesignChangeSchema.shape;

/** The metadata key that `format set` sets, as the library takes it. */
const metadataKey = designChange.metadataKey.unwrap().shape;

/** The whole input of `format set`, with what it changes of the format as the library takes it. */
const formatSetInput = z.object({
  ...formatInput,
  name: designChange.name,
  'project-metadata': z.enum(YES_NO).optional(),
  key: metadataKey.key.optional(),
  value: metadataKey.value,
  'paragraph-spacing': z.enum(YES_NO).optional(),
  pandoc: z.enum(YES_NO).optional(),
  'closing-hashes': z.enum(YES_NO).optional(),
  'block-quote': designChange.blockQuoteStyle,
  'code-block': designChange.codeBlockStyle,
  'code-span': designChange.codeSpanStyle,
  caption: designChange.captionStyle,
  design: z.string().optional(),
  ...savingInput,
});

/** The design in the file that `--design` names, as the library takes it. */
const designFileInput = z.object({ design: designChange.design });

/**
 * The part of a design that the file `--design` names holds. A value that the schema of a design
 * refuses stops the command, and the error names each one in the file.
 */
async function designOf(file: string) {
  const given = { design: await jsonFile('design', file) };
  return checkInput('scriv-tools format set', designFileInput, given, formatSetArgs).design;
}

/** Runs `format set`. */
async function runFormatSet(
  _context: CommandContext<typeof formatSetArgs>,
  args: z.infer<typeof formatSetInput>,
) {
  const held = await projectAt(args.project);
  const { key, value } = args;
  const change = {
    name: args.name === undefined ? undefined : formatNameOf(args.name),
    paragraphSpacing: yesNo(args['paragraph-spacing']),
    usePandocSyntax: yesNo(args.pandoc),
    addClosingHashes: yesNo(args['closing-hashes']),
    blockQuoteStyle: args['block-quote'],
    codeBlockStyle: args['code-block'],
    codeSpanStyle: args['code-span'],
    captionStyle: args.caption,
    projectMetadata: yesNo(args['project-metadata']),
    metadataKey: key === undefined ? undefined : { key, value },
    design: args.design ? await designOf(args.design) : undefined,
  };
  await save(held, await changeFormat(held, change, args.format), args);
}

/** Changes the settings of a compile format of the project. */
export const formatSetCommand = defineInputCommand({
  name: 'scriv-tools format set',
  meta: {
    description: saves(
      'Change a compile format of the project. Only the parts that you give change. ' +
        'Use --design to change, from a JSON file, the parts of the design that no option names.',
    ),
  },
  args: formatSetArgs,
  input: formatSetInput,
  run: runFormatSet,
});
