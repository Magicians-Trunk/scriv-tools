/**
 * The ingest of a folder of Markdown files by the rules of the compile's Source step: the files come in, each tied to its
 * item by its path, and each item takes the section type that the classification gives its file.
 */
import { addedStyles, needingStyle } from './added-styles.ts';
import { writingOf } from './compile-writing.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { EditingModel } from '../edit/editable.ts';
import * as path from 'pathe';
import { UNCOMPILE_SNAPSHOT } from '../compile/apply-change-set.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { driftLines } from '../compile/drift-lines.ts';
import { driftReport } from '../compile/drift-report.ts';
import type { UpdatedFile } from '../compile/updated-files.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { FolderClassification } from './classify-folder.ts';
import { takenAsFirst } from './first-files.ts';
import { heldItems } from './held-items.ts';
import type { HeldItems } from './held-items.ts';
import { heldNames, unreadOf } from './ignored-files.ts';
import { nameParts } from './intake-files.ts';
import { intakeOf } from './ingest.ts';
import type { ClassifiedSource } from './classified-source.ts';
import type { Ingested } from './ingested.ts';
import { itemsByPath, severalKept } from './items-by-path.ts';
import { pathsFrom } from './markdown-files.ts';
import { INGEST_SETTINGS } from './ingest-settings.ts';
import type { IngestSettings } from './ingest-settings.ts';
import type { AddedRawStyle } from './raw-style.ts';
import { formatForRawStyle, rawStyleFor, withStyleIn, withRawStyle } from './raw-style.ts';
import { tagModel } from './inline-tags.ts';
import type { TagModel } from './inline-tags.ts';
import { withHeldLinks } from './moved-links.ts';
import { changedCount, changedTitles, shownItems } from './shown-items.ts';
import type { ChangedTitle, ShownItem } from './shown-items.ts';
import type { StyleRoles } from './style-mapping.ts';
import { settledOutsideTrash } from './trashed-files.ts';
import type { PlaceQuestion } from './unsure-files.ts';
import { inRun } from './run-reads.ts';
import type { HeldEmptyLines } from './held-empty-lines.ts';
import { typeItems } from './typed-items.ts';

/** What the ingest by the rules comes to. */
export interface IngestedByRules extends Ingested {
  /** The style for the HTML tags in a sentence that the compile format got, where a file needed one. */
  tagStyle?: AddedRawStyle;
  /**
   * How many sections of a file, from its first, belong to items that the project had before, by the
   * file's path. Such an item takes the section type of a rule alone, and keeps its own where only a
   * layout gives one. A file with no such item is not in it.
   */
  heldSections: Record<string, number>;
  /** The documents to save with the edits: the uncompile's, and a snapshot of each text changed. */
  documents: Map<string, ItemDocumentsChange>;
  /**
   * Each change to a file that items already hold that does not come in, in words: the file, the
   * part of the item, and why. It names each file that is not in UTF-8 too. The items and the files
   * stay as they are.
   */
  leftOut: string[];
  /**
   * What stands between the folder and the project with no change to a file, in words. It is no
   * failure: the text of an item that the compile leaves out, and a file that the folder lacks.
   */
  standing: string[];
  /**
   * Each link that went out of the project since its file no longer has its words, in words, where
   * the compile converts no links, so that the file showed none. Each comment that went out follows,
   * with its whole text and why.
   */
  linksOut: string[];
  /**
   * Each link of a new file to a file of the folder that stays an address, in words, with why. The
   * compile writes it as the file has it. Such a link does not follow a file that moves.
   */
  linksPlain: string[];
  /** Each comment that went with its words to another item, with its whole text, in words. */
  commentsMoved: string[];
  /**
   * Each place that reads in two ways with no reading picked, whose readings conflict. Its file stays
   * out, and `leftOut` says so.
   */
  questions: PlaceQuestion[];
  /**
   * What the compile writes otherwise of the levels of the headings and of the wrapped lines of each new
   * file that comes in, one line for each file with such a heading or line. Then what it writes
   * otherwise of the wrapped lines and the empty lines of each file that items already hold.
   */
  writtenOtherwise: string[];
  /**
   * The empty lines of each file that items already hold, where the compile writes more or fewer once
   * the ingest is in, by the file's path from the folder. `withHeldEmptyLines` puts them in the
   * classification.
   */
  emptyLines: ReadonlyMap<string, HeldEmptyLines>;
  /** Each file that stays out since its items are all in the Trash, by its path from the folder. */
  trashed: string[];
  /** How many items the ingest makes. */
  newItems: number;
  /** How many of the project's items it changes: their title, section type, text, synopsis or notes. */
  changedItems: number;
  /** Each title that it changes. No snapshot keeps a title, so the report names each one. */
  titles: ChangedTitle[];
  /**
   * Each file that changed items that the project had, by its path from the folder. Where the ingest
   * leaves something out, it says of none that all of it came in.
   */
  updated: UpdatedFile[];
  /**
   * Each file whose text is in the project as a whole, by its path from the folder: a new one, one with
   * no change, and one whose every change came in.
   */
  cameWhole: string[];
}

/** The lines of the changes of a change set that cannot map back, each with its file's path. */
async function leftOutLines(
  { project, documents }: EditingModel,
  set: ChangeSet,
  root: string,
): Promise<string[]> {
  const report = driftReport(set);
  const changes = report.changes
    .filter(({ maps }) => maps === 'none')
    .map((change) => ({ ...change, file: path.relative(root, change.file) }));
  const left = { changes, conflicts: [], moved: [], newFiles: [], gone: [], trashed: [] };
  return await driftLines(left, project.binder, documents.promises);
}

/**
 * What an ingest takes from its caller: what hears how far it got, the questions that it can ask a person of
 * links, and the items that the record proves an ingest made.
 */
const askedBy = ({ takesLinkOut, placesLink, howToTakeOut, onLooked, made }: ClassifiedSource) => ({
  onLooked,
  ...(takesLinkOut ? { takesLinkOut } : {}),
  ...(placesLink ? { placesLink } : {}),
  ...(howToTakeOut === undefined ? {} : { howToTakeOut }),
  ...(made ? { made } : {}),
});

/** An ingest that a problem stops, which changes nothing. */
export const stopped = (
  problems: string[],
  heldSections: IngestedByRules['heldSections'] = {},
): IngestedByRules => ({
  heldSections,
  edits: [],
  documents: new Map(),
  problems,
  added: [],
  renames: [],
  leftOut: [],
  standing: [],
  linksOut: [],
  linksPlain: [],
  commentsMoved: [],
  questions: [],
  writtenOtherwise: [],
  emptyLines: new Map(),
  trashed: [],
  newItems: 0,
  changedItems: 0,
  updated: [],
  cameWhole: [],
  titles: [],
});

/**
 * The documents to save with an ingest's edits: those of the uncompile, and a snapshot of each item
 * whose text an edit writes over, as the uncompile takes one.
 */
function withSnapshots(
  { edits, documents }: Ingested,
  before: ReadonlyMap<string, ShownItem>,
): Map<string, ItemDocumentsChange> {
  const saved = new Map(documents);
  for (const { item } of edits) {
    if (before.has(item)) {
      saved.set(item, { ...saved.get(item), snapshot: UNCOMPILE_SNAPSHOT });
    }
  }
  return saved;
}

/** What an ingest does with a title that the file's heading differs from, by the setting. */
const CHANGED_TITLE = { file: changedTitles } satisfies Record<
  IngestSettings['changedTitle'],
  unknown
>;

/** Which snapshots an ingest takes, by the setting. */
const SNAPSHOT = { 'changed-text': withSnapshots } satisfies Record<
  IngestSettings['snapshot'],
  unknown
>;

/** What an ingest does with a change that can't map back, by the setting. */
const LOST_CHANGE = { name: leftOutLines } satisfies Record<IngestSettings['lostChange'], unknown>;

/**
 * How many sections of each file, from its first, belong to items of the project (`heldSections`).
 * A file that the compile writes has an item for each. Another file has one, where an item keeps its
 * path or its name gives an item's ID.
 */
function sectionsHeld(
  { files }: ClassifiedSource['classification'],
  held: ReadonlySet<string>,
  items: HeldItems,
  tied: ReadonlyMap<string, BinderItem>,
): Record<string, number> {
  const hasItem = (file: string) => {
    const { id } = nameParts(path.basename(file, path.extname(file)));
    return id === undefined ? tied.has(file) : items.byId.has(id);
  };
  return Object.fromEntries(
    files.flatMap(({ file, sections }): [string, number][] => {
      if (held.has(file)) {
        return [[file, sections.length]];
      }
      return hasItem(file) ? [[file, 1]] : [];
    }),
  );
}

/** Each change that does not come in, in words. Two changes of one item can have the same words. */
async function linesLeftOut(
  model: EditingModel,
  { uncompiled, left = [] }: Ingested,
  root: string,
  { lostChange }: IngestSettings,
): Promise<string[]> {
  const lost = uncompiled ? await LOST_CHANGE[lostChange](model, uncompiled, root) : [];
  return [...new Set([...lost, ...left])];
}

/**
 * Takes a Markdown or MDX file, or a folder of them, in under `parent` by its classification, as
 * `ingestMarkdown` applies it: a style for each construct, and an item for each section. Each
 * file's path from the folder is the value of `field` on its items, so no file gets a new name.
 *
 * A file that the project compiles comes in again through the uncompile. The result names each
 * change that cannot map back. A file that the project does not compile goes to the item outside
 * the Trash that keeps its path, and more than one such item stops the ingest. Text with no place
 * in a project takes the format's raw markup style. Where the format has none, it gets one.
 *
 * The first files of a blank project give the format the settings of `keepFileLines`, among the
 * formats to save. A project is blank where no item has a title or text, and the format is as a new
 * project has it.
 *
 * The project changes only where nothing stops the ingest, once every read ends.
 *
 * @param model - The project to take the files into.
 * @param parent - The item that new items go under.
 * @param source - The folder or file that `classifyFolder` read.
 * @param classified - Its classification, the model that read it, and the files that moved.
 * @param roles - The style that each kind of Markdown means in the project.
 * @param field - The ID of the custom field that holds each path: the project's TargetFile field.
 * @param settings - What the ingest does with each file, title, snapshot and change that can't map
 *   back. The default is `INGEST_SETTINGS`.
 * @returns The edits for `applyEdits`, the documents and formats to save with them, and each
 *   problem that stops the ingest.
 * @throws Error When the read of a file fails, as the project's files give it.
 */
export async function ingestByRules(
  model: EditingModel,
  parent: BinderItem,
  source: string,
  classified: ClassifiedSource,
  roles: StyleRoles,
  field: string,
  settings: IngestSettings = INGEST_SETTINGS,
): Promise<IngestedByRules> {
  return await inRun(() =>
    takenAsFirst(model.project, classified, (given) =>
      ingestedByRules(model, parent, source, given, roles, field, settings),
    ),
  );
}

/** Each new file with a heading that the compile writes at another level, or a wrapped line, in words. */
const otherwiseSaid = ({ files }: FolderClassification, held: ReadonlySet<string>): string[] =>
  files.flatMap(({ file, writtenOtherwise }) =>
    writtenOtherwise === undefined || held.has(file) ? [] : [`${file}: ${writtenOtherwise}`],
  );

/**
 * What an intake says of the files that items already hold, in lists that can be empty. No file came in
 * whole where the ingest leaves something out.
 */
const saidOf = (
  {
    standing = [],
    linksOut = [],
    linksPlain = [],
    commentsMoved = [],
    emptyLines = new Map(),
    updated = [],
  }: Ingested,
  settled: Pick<Awaited<ReturnType<typeof settledOutsideTrash>>, 'standing' | 'trashed'>,
  leavesOut: boolean,
) => ({
  standing: [...settled.standing, ...standing],
  trashed: settled.trashed,
  linksOut,
  linksPlain,
  commentsMoved,
  emptyLines,
  updated: updated.map((each) => ({ ...each, isWhole: each.isWhole && !leavesOut })),
});

/** What the ingest comes to, as `ingestByRules` gives it. */
async function ingestedByRules(
  model: EditingModel,
  parent: BinderItem,
  source: string,
  classified: ClassifiedSource,
  roles: StyleRoles,
  field: string,
  settings: IngestSettings,
): Promise<IngestedByRules> {
  const { moved = [] } = classified;
  const { tagStyle } = classified.classification;
  const tags: TagModel = tagStyle ? await tagModel(classified.model) : { model: classified.model };
  const held = await heldNames(classified, field);
  const reads = model.project.files.promises;
  const root = await pathsFrom(reads, source, classified.folder);
  const byPath = itemsByPath(model.project, field);
  const from = { reads, root, field, held, byPath };
  const settled = await settledOutsideTrash(model, classified, from, roles);
  const { classification, questions } = settled;
  const unread = unreadOf(classification);
  const readable = new Set([...held].filter((file) => !unread.has(file)));
  const reading = await withHeldLinks(tags.model, reads, root, readable, moved);
  const tied = new Map([...byPath].map(([file, [item]]) => [file, item!]));
  const items = heldItems(model.project, field);
  const heldSections = sectionsHeld(classification, held, items, tied);
  const unclear = severalKept(classification, held, byPath);
  if (unclear.length > 0) {
    return stopped(unclear, heldSections);
  }
  const writing = await writingOf(reading);
  const needing = await needingStyle(classification, held, writing, { reads, root });
  const rawStyle = needing.length > 0 ? rawStyleFor(reading) : undefined;
  const format = rawStyle && (await formatForRawStyle(reading, classification.rawStyle));
  if (typeof format === 'string') {
    return stopped(
      needing.map(({ file }) => `${file}: ${format}`),
      heldSections,
    );
  }
  const styled = rawStyle ? withRawStyle(classification, rawStyle.style) : classification;
  const looks = new PlainLooks(model.project, model.documents.promises);
  const before = shownItems(model.project);
  const tiedSource = {
    classification: styled,
    model: format && rawStyle ? withStyleIn(reading, format, rawStyle.style) : reading,
    tied,
    folder: root,
    ...askedBy(classified),
  };
  const ingested = await intakeOf(
    model,
    parent,
    source,
    roles,
    { held, items, looks, makesFolders: true },
    field,
    tiedSource,
    settings,
  );
  if (ingested.problems.length > 0) {
    return stopped(ingested.problems, heldSections);
  }
  const leftOut = [...settled.leftOut, ...(await linesLeftOut(model, ingested, root, settings))];
  const taken = classification.files.filter(({ file }) => held.has(file));
  typeItems(model.project, taken, field);
  const { writtenOtherwise: wrapped = [] } = ingested;
  const documents = SNAPSHOT[settings.snapshot](ingested, before);
  const after = shownItems(model.project);
  return {
    ...ingested,
    heldSections,
    documents,
    leftOut,
    ...saidOf(ingested, settled, leftOut.length > 0),
    questions,
    cameWhole: [
      ...classification.files.flatMap(({ file }) =>
        held.has(file) || settled.parted.includes(file) ? [] : [file],
      ),
      ...(ingested.heldWhole ?? []),
    ],
    writtenOtherwise: [...otherwiseSaid(classification, held), ...wrapped],
    newItems: [...after.keys()].filter((id) => !before.has(id)).length,
    changedItems: changedCount(before, after, documents),
    titles: CHANGED_TITLE[settings.changedTitle](before, after),
    ...addedStyles(ingested, { rawStyle, format }, tags),
  };
}
