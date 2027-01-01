/** `format fix-ids`: gives the compile formats that share an ID new ones. */
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import { fixFormatIds } from '../compile/format-ids.ts';
import { projectAt } from './opened.ts';
import { project } from './args.ts';
import { saves } from './format-options.ts';
import { save, saving, savingInput, tell, wrote } from './saving.ts';
import { defineInputCommand } from './input-command.ts';

/** What `format fix-ids` says when no two formats share an ID. */
export const NONE_SHARE = 'No two compile formats of the project share an ID.';

/** The arguments of `format fix-ids`. */
const formatFixIdsArgs = { project, ...saving } satisfies ArgsDef;

/** The whole input of `format fix-ids`. */
const formatFixIdsInput = z.object({ project: z.string(), ...savingInput });

/** Runs `format fix-ids` on its input. With no format to fix, it writes nothing. */
async function runFormatFixIds(
  _context: CommandContext<typeof formatFixIdsArgs>,
  args: z.infer<typeof formatFixIdsInput>,
) {
  const held = await projectAt(args.project);
  const { formats, warnings } = await fixFormatIds(held);
  if (formats.length === 0) {
    tell(wrote([]), args, { warnings: [NONE_SHARE] });
    return;
  }
  await save(held, { formats, warnings }, args);
}

export const formatFixIdsCommand = defineInputCommand({
  name: 'scriv-tools format fix-ids',
  meta: {
    description: saves(
      'Give each compile format of the project that shares its ID with another a new ID, every one of them. ' +
        "The project's choices for the old ID go, so the section types lose their layouts in those formats. Give them again with scriv-tools format assign. " +
        'A last-used format of the old ID becomes the first of those formats in format list, under its new ID, and the command says so.',
    ),
  },
  args: formatFixIdsArgs,
  input: formatFixIdsInput,
  run: runFormatFixIds,
});
