/** The merge drivers: each merges three versions of one file of a project, as git gives them. */
import { dirname, extname, resolve } from 'node:path';
import type { ArgsDef } from 'citty';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { conflictLine } from '../compare/compare-lines.ts';
import { mergeScrivxText } from '../compare/scrivx-merge.ts';
import type { Sides } from '../compare/page-merge.ts';
import { mergeChecksumsFile, mergePageFile } from '../git/page-driver.ts';
import type { FileMerged } from '../git/page-driver.ts';
import { pageConflictWords } from '../git/page-conflict.ts';
import { mergeStylesFile } from '../git/styles-driver.ts';
import { inAnyCase } from '../project/in-any-case.ts';
import { diskCalls } from '../project/local-files.ts';
import { holdProjects } from '../project/project-lock.ts';
import { textBytes, utf8Text } from '../project/files.ts';
import { CONFLICTS, failOn, json } from './args.ts';
import { defineInputCommand } from './input-command.ts';
import { writeWhole } from './on-disk.ts';

/** A file that a merge driver takes, as its help names it: what the file is to the merge, and its kind. */
const mergedFile = (what: string, kind: string) =>
  ({ type: 'positional', description: `${what}: ${kind}`, required: true }) as const;

/** The arguments of a command that merges three versions of one file of the kind `kind`. */
const fileMergeArgs = (kind: string) =>
  ({
    base: mergedFile('The file both came from', kind),
    ours: mergedFile('The file to merge into', kind),
    theirs: mergedFile('The file to merge in', kind),
    path: {
      type: 'positional',
      description:
        'The path of the file in the repository, which git gives to a merge driver as %P. The command uses it to name the file in its messages.',
      required: false,
    },
    json: json('Print the conflicts as JSON.'),
  }) satisfies ArgsDef;

/** The whole input of a command that merges three versions of one file. */
const fileMergeInput = z.object({
  base: z.string(),
  ours: z.string(),
  theirs: z.string(),
  path: z.string().optional(),
  json: z.boolean().optional(),
});

/** The merge of three files' bytes, given the file's path in the repository, or ours without one. */
type FileMerge = (handed: Sides<Uint8Array>, path: string) => FileMerged | Promise<FileMerged>;

/** The `.scriv` folder that a file is in, if it is in one. */
function projectAround(file: string): string | undefined {
  const folder = dirname(file);
  if (folder === file) {
    return undefined;
  }
  return inAnyCase(extname(folder), '.scriv') ? folder : projectAround(folder);
}

/**
 * Runs the command `name`, which merges three versions of one file over ours with `merged`, and
 * gives back its exit code.
 */
async function runFileMerge(
  name: string,
  merged: FileMerge,
  args: z.infer<typeof fileMergeInput>,
): Promise<ExitCode> {
  const named = args.path ?? args.ours;
  const mergeOver = async () => {
    const handed: Sides<Uint8Array> = {
      base: await diskCalls.readFile(args.base),
      ours: await diskCalls.readFile(args.ours),
      theirs: await diskCalls.readFile(args.theirs),
    };
    const made = await merged(handed, named);
    await writeWhole(args.ours, made.bytes);
    return made;
  };
  // Git hands a driver a temporary file beside the project, and writes the project itself after.
  // So under git the driver writes no file of a project, and waits for no lock.
  const project = projectAround(resolve(args.ours));
  let result: FileMerged;
  try {
    result = await (project === undefined ? mergeOver() : holdProjects([project], mergeOver));
  } catch (error) {
    const why = String(Reflect.get(Object(error), 'message'));
    process.stderr.write(`scriv-tools ${name} could not merge ${named}: ${why}\n`);
    return EXIT.failed;
  }
  const { conflicts } = result;
  if (args.json) {
    printJson(conflicts);
  } else if (conflicts.length > 0 && !result.isSaidElsewhere) {
    const lines = conflicts.map((each) => `Conflict in ${named}: ${conflictLine(each)}\n`);
    process.stderr.write(
      (await pageConflictWords(named, conflicts, process.env)) ?? lines.join(''),
    );
  }
  return failOn(conflicts);
}

/**
 * A command that merges three versions of one file, as Git gives a merge driver them, over ours.
 *
 * @param name - The command, such as `version merge-page`, as its messages name it.
 * @param description - What the command does.
 * @param kind - What the file is, as its arguments name it.
 * @param merged - The merge of the three files' bytes.
 */
const fileMerge = (name: string, description: string, kind: string, merged: FileMerge) =>
  defineInputCommand({
    name: `scriv-tools ${name}`,
    meta: { description },
    args: fileMergeArgs(kind),
    input: fileMergeInput,
    run: (_context, args) => runFileMerge(name, merged, args),
  });

/** The merge of three versions of a .scrivx file, as UTF-8 text. */
function scrivxMerged({ base, ours, theirs }: Sides<Uint8Array>): FileMerged {
  const [baseText, ourText, theirText] = [base, ours, theirs].map((bytes) => utf8Text(bytes).text);
  const merged = mergeScrivxText(baseText!, ourText!, theirText!);
  return { bytes: textBytes(merged.text), conflicts: merged.conflicts };
}

const mergeScrivx = fileMerge(
  'version merge-scrivx',
  'Merge three versions of one .scrivx file, and write the result over ours. Items merge by their ID and field. ' +
    'The Draft, Research and Trash folders and the Binder and search results collections merge by kind, since a project has one of each. ' +
    `The time stamps that a save writes never conflict. ${CONFLICTS}`,
  'a .scrivx file',
  scrivxMerged,
);

/** What a driver that reads the rest of a page from git says of the commits it reads. */
const FROM_GIT =
  'It reads the rest of each version of the page from the commits that git merge joins: HEAD, the commit that git names for the driver, and their merge base. ' +
  'A rebase, cherry-pick or revert names no commit for a driver, so there the page stays in conflict, and the command says so. ' +
  'So does a version that git handed it that is not the file at its commit, as in a merge on a base that git makes itself.';

const mergeChecksums = fileMerge(
  'version merge-checksums',
  'Merge three versions of the Files/Data/docs.checksum file of a project, and write the result over ours. ' +
    'The checksum of each file comes from the side that changed it. ' +
    "Where both changed the checksum of a page's RTF, the line takes the checksum of the page as version merge-page merges it. " +
    `${FROM_GIT} ` +
    'Where both changed the checksum of another file, or the page does not merge, ours stays, the command prints the conflict, and it fails with exit code 5.',
  'a docs.checksum file',
  (handed, path) => mergeChecksumsFile(path, handed, process.env),
);

const mergePage = fileMerge(
  'version merge-page',
  'Merge three versions of one file of a page, its text or its notes, and write the result over ours: its RTF, its .styles or its .comments. ' +
    'The page merges by paragraph and word, as version merge merges the text of an item, and each file is written as the merged page has it. ' +
    `${FROM_GIT} ` +
    `RTF in no item's folder, such as a snapshot's, merges with no styles or comments. ${CONFLICTS}`,
  "a page's RTF, .styles or .comments file",
  (handed, path) => mergePageFile(path, handed, process.env),
);

const mergeStyles = fileMerge(
  'version merge-styles',
  'Merge three versions of the Files/styles.xml file of a project, and write the result over ours. ' +
    'Each style merges by its ID. A style that one side removed stays gone only where no merged page uses it. ' +
    'For that, the command reads the pages from the commits that git merge joins: HEAD, the commit that git names for the driver, and their merge base. ' +
    'A rebase, cherry-pick or revert names no commit for a driver, so there a list that a side removed a style from stays in conflict, and the command says why. ' +
    CONFLICTS,
  'a styles.xml file',
  (handed, path) => mergeStylesFile(path, handed, process.env),
);

/** The merge drivers, by the names of their commands in the `version` group. */
export const mergeDriverCommands = {
  'merge-scrivx': mergeScrivx,
  'merge-checksums': mergeChecksums,
  'merge-page': mergePage,
  'merge-styles': mergeStyles,
};
