/** The project's stylesheet: styles added, changed and deleted. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import {
  addStylesheetStyle,
  changeStylesheetStyle,
  removeStylesheetStyle,
  STYLE_ID_FORM,
  stylesheetChangeSchema,
} from '../binder/list-styles.ts';
import { STYLE_TYPES } from '../project/project-styles.ts';
import { argument, asksFirst, asksFirstInput, deleteAheadOfSave, project } from './args.ts';
import { save, saving, savingInput } from './saving.ts';
import { projectAt } from './opened.ts';
import { projectDocuments } from '../document/document.ts';
import { changing, colorOf, COLOR, IF_THERE, saves } from './list-options.ts';
import { defineInputCommand } from './input-command.ts';

const styleName = argument('The name of the style.');

/** The arguments of `style set`. */
const styleSetArgs = {
  project,
  style: styleName,
  name: {
    type: 'string',
    description: 'The new name of the style. The text in the style stays in it.',
  },
  next: {
    type: 'string',
    valueHint: 'style',
    description:
      'The paragraph style of the next paragraph, by its name. It can be the same style. "" removes the next style.',
  },
  shortcut: {
    type: 'string',
    valueHint: 'digit',
    description:
      'The digit of the keyboard shortcut. If a different style has this shortcut, that style loses it. "" removes the shortcut.',
  },
  box: {
    type: 'string',
    description: `The colour of the highlight box around the text: ${COLOR}. "" removes the box.`,
  },
  ...saving,
} satisfies ArgsDef;

/** What a change gives a stylesheet's style, as the library takes it. */
const styleChange = stylesheetChangeSchema.shape;

/** The whole input of `style set`, with the name, next style and shortcut as the library takes them. */
const styleSetInput = z.object({
  project: z.string(),
  style: z.string(),
  name: styleChange.name,
  next: styleChange.next,
  shortcut: styleChange.shortcut,
  box: z.string().optional(),
  ...savingInput,
});

/** Runs `style set` on its input. */
async function runStyleSet(
  _context: CommandContext<typeof styleSetArgs>,
  args: z.infer<typeof styleSetInput>,
) {
  const change = {
    name: args.name,
    next: args.next,
    shortcut: args.shortcut,
    box: colorOf('box', args.box),
  };
  await changing(args, (held) => changeStylesheetStyle(held, args.style, change));
}

/** The arguments of `style remove`. */
const styleRemoveArgs = {
  project,
  style: argument(`The name of the style, or ${STYLE_ID_FORM} and its ID.`),
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `style remove`. */
const styleRemoveInput = z.object({
  project: z.string(),
  style: z.string(),
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `style remove` on its input. */
async function runStyleRemove(
  _context: CommandContext<typeof styleRemoveArgs>,
  args: z.infer<typeof styleRemoveInput>,
) {
  const held = await projectAt(args.project);
  const documents = projectDocuments(held.dir, held.files);
  const before = held.styles;
  const changed = await removeStylesheetStyle(held, documents.promises, args.style);
  // The ID of a style that the stylesheet does not have goes from lists that make no use of it.
  const gone = before.find((style) => !held.styles.includes(style));
  if (gone !== undefined) {
    await deleteAheadOfSave(`the style "${gone.name}"`, args, held);
  }
  await save(held, { documents: changed }, args);
}

/** The arguments of `style add`. */
const styleAddArgs = {
  project,
  style: styleName,
  type: {
    type: 'string',
    description: `The type of the style: ${STYLE_TYPES.slice(0, -1).join(', ')} or ${STYLE_TYPES.at(-1)}.`,
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `style add`. */
const styleAddInput = z.object({
  project: z.string(),
  style: z.string(),
  type: z.enum(STYLE_TYPES).optional(),
  ...savingInput,
});

/** The `style` commands. */
export const styleCommand = defineCommand({
  meta: { description: 'Change the stylesheet of the project.' },
  subCommands: {
    add: defineInputCommand({
      name: 'scriv-tools style add',
      meta: {
        description: saves(
          'Add a style with no formatting. If you do not give --type, the name can set the type. ' +
            'A style with the name of a heading, a block quote, a code block or a code span gets that type. ' +
            "A style for code in a language, such as 'Code Block ts', gets the type of the Code Block style, and takes itself as its next style. " +
            IF_THERE('style'),
        ),
      },
      args: styleAddArgs,
      input: styleAddInput,
      run: (_context, args) =>
        changing(args, (held) => addStylesheetStyle(held, args.style, args.type)),
    }),
    set: defineInputCommand({
      name: 'scriv-tools style set',
      meta: {
        description: saves(
          'Change the name, keyboard shortcut, highlight box or next style of a style.',
        ),
      },
      args: styleSetArgs,
      input: styleSetInput,
      run: runStyleSet,
    }),
    remove: defineInputCommand({
      name: 'scriv-tools style remove',
      meta: {
        description: saves(
          'Delete a style. The text in the style keeps its formatting. Each text or notes that lists the style, but does not use it, then lists only the styles it uses. If a different style names this style as its next style, the command fails. ' +
            `${STYLE_ID_FORM}<ID> names a style by its ID. If the stylesheet has no style with that ID, the command takes the ID out of each list that names it, but does not use it. If no list changes, the command fails.`,
        ),
      },
      args: styleRemoveArgs,
      input: styleRemoveInput,
      run: runStyleRemove,
    }),
  },
});
