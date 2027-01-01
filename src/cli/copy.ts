/** `copy`: an item and the items under it, copied into a different project. */
import { inCommandWords } from './command-words.ts';
import { looksInChild } from './looks-in-child.ts';
import * as path from 'node:path';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import { binderPlace } from '../binder/binder-edit.ts';
import { shownTitle, titled } from '../binder/item-refused.ts';
import { parseSelector } from '../binder/selector.ts';
import { readForEditing } from '../edit/editable.ts';
import { machineDevice } from '../project/local-files.ts';
import { isProjectFolder } from '../project/project-names.ts';
import { saveProject } from '../project/save.ts';
import { copySection, newProjectFromSection } from '../project/section-copy.ts';
import type { CopiedSection, SectionPlace } from '../project/section-copy.ts';
import {
  asOption,
  count,
  place,
  project,
  selectorOption,
  asksFirst,
  asksFirstInput,
  deleteAheadOfSave,
} from './args.ts';
import { wholeItemSelector, onlyItem, selected, selectorInput } from './selected.ts';
import type { SelectedFrom } from './selected.ts';
import { projectFor, saving, savingInput, tell } from './saving.ts';
import { AlreadyThereError } from '../project/already-there.ts';
import { isThere } from '../project/file-reads.ts';
import { defineInputCommand } from './input-command.ts';
import { projectAt } from './opened.ts';
import { withOwnEnding } from './typed-endings.ts';

/** Where `copy` puts the section in the target: under `--to`, or in the place of `--replace`. */
async function sectionPlace(
  target: SelectedFrom,
  args: { to?: string | undefined; replace?: string | undefined; index?: string | undefined },
): Promise<SectionPlace> {
  if (args.replace !== undefined) {
    if (args.index !== undefined) {
      throw new UsageError('Do not use --index with --replace.', ['index']);
    }
    return {
      replace: await asOption('replace', () => onlyItem(target, parseSelector([args.replace!]))),
    };
  }
  const parent = await asOption('to', () => onlyItem(target, parseSelector([args.to!])));
  return binderPlace(parent, count('index', args.index));
}

/** Names, each in quotation marks, in a list. */
const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

/** "1 link to an item" or "2 links to items", and the like, by the count. */
const counted = (total: number, one: string, many: string) =>
  `${total} ${total === 1 ? one : many}`;

/** How many names a message gives, before the count of the rest. */
const NAMES_SHOWN = 10;

/** The first names in quotation marks, and the count of the rest. */
function firstQuoted(names: string[]): string {
  const rest = names.length - NAMES_SHOWN;
  return `${quoted(names.slice(0, NAMES_SHOWN))}${rest > 0 ? `, and ${rest} more` : ''}`;
}

/** What a section copy did that the person should know, a line each. */
function copiedNotes(copied: CopiedSection): string[] {
  const notes: string[] = [];
  for (const [was, now] of copied.renamed) {
    notes.push(`The target project already uses the binder ID ${was}. The copy has the ID ${now}.`);
  }
  const kinds = [
    ['styles', copied.stylesAdded],
    ['section types', copied.sectionTypesAdded],
    ['section layouts', copied.layoutsAdded],
  ] as const;
  const { labels, statuses, keywords, choices } = copied.listsAdded;
  const added = [
    ...kinds.map(([what, all]) => [what, all.filter(({ name, from }) => name === from)] as const),
    ['custom fields', copied.fieldsAdded.map((name) => ({ name }))],
    ['labels', labels.map((name) => ({ name }))],
    ['statuses', statuses.map((name) => ({ name }))],
    ['keywords', keywords.map((name) => ({ name }))],
  ] as const;
  for (const [what, all] of added) {
    if (all.length > 0) {
      notes.push(`Added ${what}: ${quoted(all.map(({ name }) => name))}.`);
    }
  }
  if (choices.length > 0) {
    const listed = choices.map(({ field, choice }) => `"${choice}" (in "${field}")`);
    notes.push(`Added list choices: ${listed.join(', ')}.`);
  }
  const numbered = kinds.flatMap(([, all]) => all.filter(({ name, from }) => name !== from));
  if (numbered.length > 0) {
    const listed = numbered.map(({ name, from }) => `"${name}" (for "${from}")`);
    notes.push(
      `The target project has these names with different formatting, so the copy adds them with a number in brackets: ${listed.join(', ')}.`,
    );
  }
  const { bookmarksDropped: bookmarks, linksOut: links, titlesRehashed: titles } = copied;
  if (bookmarks > 0) {
    notes.push(
      `Removed ${counted(bookmarks, 'bookmark to an item', 'bookmarks to items')} that the command did not copy.`,
    );
  }
  if (links > 0) {
    const words = links === 1 ? 'The text of the link stays.' : 'The text of each link stays.';
    notes.push(
      `Removed ${counted(links, 'link to an item', 'links to items')} that the command did not copy. ${words}`,
    );
  }
  if (titles.length > 0) {
    notes.push(
      titles.length === 1
        ? `The compile writes the title ${quoted(titles)} with a different number of hashes than in the source. Its item is at a different level.`
        : `The compile writes ${titles.length} titles with a different number of hashes than in the source: ${firstQuoted(titles)}. Their items are at a different level.`,
    );
  }
  for (const { title, type } of copied.typesUnlisted) {
    const taken = type === undefined ? 'no section type' : `the section type "${type}"`;
    notes.push(
      `The source project does not list the section type of "${title}". In the new project, the item takes ${taken}.`,
    );
  }
  for (const { style, meaning } of copied.meaningsLost) {
    notes.push(
      `The compile format of the target project uses a different style for its ${meaning}. In the target, the compile does not write "${style}" as a ${meaning}.`,
    );
  }
  if (copied.settingsDiffering.length > 0) {
    notes.push(
      `These compile settings apply to the whole compile, and are different in the two projects. The copy can compile differently in the target: ${copied.settingsDiffering.map((setting) => `${setting.label} (${setting.place})`).join(', ')}.`,
    );
  }
  return notes;
}

/** The arguments of `item copy`. */
const itemCopyArgs = {
  project,
  selector: wholeItemSelector,
  target: {
    type: 'positional',
    description:
      'The project to copy into: its .scriv folder, or the .scrivx file in the .scriv. Put it last. With --new, the .scriv folder to make.',
    required: true,
  },
  to: selectorOption('The item in the target project to put the copy under, as a selector.'),
  index: place('the copy', 'under that item'),
  replace: selectorOption(
    'The item in the target project that the copy replaces, as a selector. The command deletes that item and the items under it. It does not move them to the Trash, so it asks first.',
  ),
  ...asksFirst,
  new: {
    type: 'boolean',
    description:
      'Make the target a new project, with the compile format and section types of the source. The copy goes into its Draft folder.',
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item copy`. */
const itemCopyInput = z.object({
  project: z.string(),
  selector: selectorInput,
  target: z.string(),
  to: z.string().optional(),
  index: z.string().optional(),
  replace: z.string().optional(),
  ...asksFirstInput,
  new: z.boolean().optional(),
  ...savingInput,
});

/** Runs `item copy` on its input. */
async function runItemCopy(
  _context: CommandContext<typeof itemCopyArgs>,
  args: z.infer<typeof itemCopyInput>,
) {
  const { project: opened, model, selector } = await selected(args);
  const section = await onlyItem(model, selector);
  const target = args.new ? withOwnEnding(args.target, '.scriv') : args.target;
  const given = [args.to, args.replace, args.new || undefined].filter((on) => on !== undefined);
  if (given.length !== 1) {
    throw new UsageError('Give one of --to, --replace or --new.', ['to', 'replace', 'new']);
  }
  if (args.new) {
    if (args.index !== undefined) {
      throw new UsageError('Do not use --index with --new.', ['index']);
    }
    // A new project holds nothing that a write cut short left.
    if (args['remove-leftovers']) {
      throw new UsageError('Do not use --remove-leftovers with --new.', ['remove-leftovers']);
    }
    if (!isProjectFolder(target)) {
      throw new UsageError(
        `With --new, the target is the .scriv folder to make. ${target} is not a .scriv folder.`,
        ['new'],
      );
    }
    // A dry run writes nothing, and still stops where a project is already there.
    if (await isThere(opened.fileSystem, target)) {
      throw new AlreadyThereError(path.resolve(target));
    }
    const made = await newProjectFromSection(
      model.project,
      section.id,
      path.dirname(target),
      path.basename(target, '.scriv'),
      await machineDevice(),
      args['dry-run'] ? undefined : opened.fileSystem,
    );
    const { id, titlesRehashed } = made.copied;
    const done = { written: made.written, removed: [], warnings: [] };
    tell(done, args, { id, more: { titlesRehashed }, warnings: copiedNotes(made.copied) });
    return;
  }
  const into = await readForEditing(await projectAt(target));
  const where = await sectionPlace(into, args);
  if ('replace' in where) {
    const what = `"${await shownTitle(into.project, where.replace)}" and all items under it in ${target}`;
    const more = ' The copy takes its place, and the items do not go to the Trash.';
    await deleteAheadOfSave(what, args, into.project, more);
  }
  const intoSaved = projectFor(into.project, args);
  const removeLeftovers = args['remove-leftovers'];
  const before = new Set(intoSaved.files.stamps().keys());
  const copied = await titled(into.project, () =>
    copySection(model.project, section.id, intoSaved, where, { removeLeftovers }),
  );
  const { documents, formats } = copied;
  const looksOutside = looksInChild();
  const changes = { documents, formats, removeLeftovers, looksOutside };
  const saved = await inCommandWords(() => saveProject(intoSaved, changes));
  // The save removes a file that the copy wrote and nothing uses. The target never had it.
  const made = new Set(copied.written.filter((file) => !before.has(file)));
  const gone = new Set(saved.removed);
  const written = [...new Set([...copied.written, ...saved.written])].filter(
    (file) => !gone.has(file),
  );
  const removed = [
    ...new Set([...copied.removed, ...saved.removed.filter((file) => !made.has(file))]),
  ];
  const done = { ...saved, written, removed };
  tell(done, args, { id: copied.id, warnings: copiedNotes(copied) });
}

/** `item copy`, which copies an item and the items under it into a different project. */
export const copyCommand = defineInputCommand({
  name: 'scriv-tools item copy',
  meta: {
    description:
      'Copy the item that a selector names, and all items under it in order, into a different project. ' +
      'Use one of --to, --replace or --new to tell where the copy goes. ' +
      'The command prints the ID of the copy on stdout. ' +
      'On stderr, it prints the path of each file that it writes, and "removed" before the path of each file that it removes. It also prints what it adds to the target project. ' +
      'With --dry-run, it writes nothing. ' +
      'Each item keeps its binder ID, unless the target project uses that ID. ' +
      'The copy brings the styles, section types, section layouts and custom fields that the target project does not have. ' +
      'If the target has one of these with the same name and different formatting, the copy adds it with a number in brackets after the name, such as "Heading 3 (2)".',
  },
  args: itemCopyArgs,
  input: itemCopyInput,
  run: runItemCopy,
});
