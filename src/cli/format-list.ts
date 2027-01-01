/** `format list`: the compile formats of a project, and those that share an ID. */
import type { ArgsDef, CommandContext } from 'citty';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { listFormats } from '../compile/compile-format.ts';
import { sharingIds } from '../compile/format-ids.ts';
import { project } from './args.ts';
import { defineInputCommand } from './input-command.ts';
import { projectAt } from './opened.ts';

/** The arguments of `format list`. */
const formatListArgs = {
  project,
  json: {
    type: 'boolean',
    description:
      'Print the formats as a JSON array, with the fields name, file and sharesId. sharesId is true for a format that shares its ID with another.',
  },
} satisfies ArgsDef;

/** The whole input of `format list`. */
const formatListInput = z.object({ project: z.string(), json: z.boolean().optional() });

/** The mark of a format that shares its ID with another, in the third column of `format list`. */
export const SHARES_ID = 'shares its ID';

/** What `format list` says after its lines when formats share an ID. */
export const FIX_IDS =
  'Two or more formats share an ID. Give them new IDs with scriv-tools format fix-ids.';

/** Runs `format list` on its input. It marks each format that shares its ID with another. */
async function runFormatList(
  _context: CommandContext<typeof formatListArgs>,
  args: z.infer<typeof formatListInput>,
) {
  const formats = await listFormats(await projectAt(args.project));
  const sharing = new Set(sharingIds(formats));
  if (args.json) {
    printJson(
      formats.map((found) => ({
        name: found.name,
        file: found.file,
        sharesId: sharing.has(found),
      })),
    );
    return;
  }
  const lines = formats.map((found) =>
    [found.name, found.file, ...(sharing.has(found) ? [SHARES_ID] : [])].join('\t'),
  );
  process.stdout.write(`${lines.join('\n')}\n`);
  if (sharing.size > 0) {
    process.stderr.write(`${FIX_IDS}\n`);
  }
}

/** `format list`. */
export const formatListCommand = defineInputCommand({
  name: 'scriv-tools format list',
  meta: {
    description:
      "Print the project's compile formats. Each line gives the name and the file of one format, with a tab between them. " +
      `A format that shares its ID with another has a third column, "${SHARES_ID}".`,
  },
  args: formatListArgs,
  input: formatListInput,
  run: runFormatList,
});
