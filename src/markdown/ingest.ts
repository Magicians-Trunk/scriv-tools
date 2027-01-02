/**
 * Markdown and MDX files taken into a project: a file updates the item it belongs to, or becomes a
 * new one, and a folder becomes a folder. Each file goes through the Markdown form, so it changes
 * only what differs. Every file reads, or the CLI takes in none, and the project stays as it was.
 *
 * A file or folder ties to its item by the binder ID at the end of its name, as in
 * `Chapter [ID].md`. It never ties by its title, since titles need not be unique. Scrivener's Sync
 * with External Folder ties its files the same way, and a new name gives the item a new title. A
 * file or folder with no ID becomes a new item, and takes a name that carries the new item's ID.
 */
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { isFolderThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import type { EditingModel } from '../edit/editable.ts';
import { commentMoveLine, commentOutLine } from '../compile/comment-out.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import { readItems } from './item-forms.ts';
import type { Refusal } from './item-forms.ts';
import { writingOf } from './compile-writing.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import { otherNumbers } from '../compile/list-numbers.ts';
import { withLineBreaks } from '../compile/section-breaks.ts';
import { AlertReader } from './file-alerts.ts';
import { checkingModel } from './checking-model.ts';
import { blockEdits } from './block-edits.ts';
import { leftAgain, saidAgain } from './taken-again.ts';
import type { TakenAgain } from './taken-again.ts';
import { writtenRoles } from './written-roles.ts';
import { changedFormats, documentsAgain, passedOverOf, withFormats } from './documents-again.ts';
import { tagStyleOf } from './inline-tags.ts';
import { styleEnds } from './style-ends.ts';
import type { StyleEnds } from './style-ends.ts';
import type { StyleRoles } from './style-mapping.ts';
import { triedTexts, unread, withNewComments } from './new-file-comments.ts';
import type { NewTexts } from './new-file-comments.ts';
import { classifiedOf, heldNames, ignoredOf, unreadOf } from './ignored-files.ts';
import type { IgnoredFiles } from './ignored-files.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { heldEmptyLines } from './held-empty-lines.ts';
import { takenAsFirst, takenPlain } from './first-files.ts';
import { heldFiles } from './held-files.ts';
import { levelWritten, unknownLevelLine } from './list-levels.ts';
import { followedLinks } from './followed-links.ts';
import { linkPlan } from './kept-links.ts';
import type { KeptLink } from './kept-links.ts';
import { linksTakenOut, settledLinks } from './link-questions.ts';
import { heldItems } from './held-items.ts';
import { commit } from './intake-commit.ts';
import { INGEST_SETTINGS } from './ingest-settings.ts';
import type { IngestSettings } from './ingest-settings.ts';
import { guardedChanges } from './guarded-changes.ts';
import type { NewFilesRead } from './guarded-changes.ts';
import { placedIn, placedItems } from './intake-files.ts';
import type { Intake, SharedIntake } from './intake-files.ts';
import type { Ingested } from './ingested.ts';

/** An item alone, so it reads as one document whatever is under it. */
const alone = (item: BinderItem): BinderItem => ({ ...item, children: [] });

/** How deep a path is: a path inside a folder is deeper than the folder. */
const depth = (file: string) => file.split('/').length;

/** What an intake does with a file that no item keeps, by the setting. */
const NEW_FILE = { items: placedItems } satisfies Record<IngestSettings['newFile'], unknown>;

/**
 * What comes in of the files that items already hold. Where the compile converts no links, it asks
 * `takesLinkOut` of each link that a file lacks and the project would keep, once. A link that the
 * person takes out changes what the file changed, so the read runs again. Then it asks
 * `placesLink` of each link whose words can be at more than one place.
 */
async function takenAgain(
  intake: Intake,
  classified: ClassifiedSource,
  whole: string | undefined,
  roles: StyleRoles,
  settings: IngestSettings,
  newFiles: NewFilesRead,
): Promise<TakenAgain | undefined> {
  const { model, reads, root, field, heldFiles: files } = intake;
  if (field === undefined || (files.size === 0 && whole === undefined)) {
    return undefined;
  }
  const place = { reads, root, field, files, whole };
  const names = [...files].map((file) => path.relative(root, file));
  const named = (file: string) => path.relative(root, file);
  const asked = new Set<number>();
  const takenOut = new Map<number, KeptLink>();
  for (;;) {
    const plan = await linkPlan(classified.model, { reads, root, field, names }, takenOut.keys());
    const source = { ...classified, model: plan.model };
    const again = await heldFiles(model, source, place, roles, settings);
    const { set, comments, left, linksPlain, compiled } =
      again.changed.size > 0
        ? await guardedChanges(intake, again, settings, newFiles)
        : {
            set: undefined,
            comments: new Map(),
            left: [],
            linksPlain: [],
            compiled: new Map(
              [...again.marked].map(([file, marked]) => [file, withLineBreaks(marked)]),
            ),
          };
    const followed = set && (await followedLinks(plan, set, named, new Map()));
    const out = await linksTakenOut({ plan, followed }, asked, classified.takesLinkOut);
    if (out.size === 0) {
      const settled = await settledLinks({ plan, followed }, named, classified, takenOut);
      const { commentsOut = [], commentMoves = [] } = set ?? {};
      return {
        again,
        ...settled,
        comments,
        linksPlain,
        numbers: [...again.read].flatMap(([file, text]) =>
          otherNumbers(text, compiled.get(file)!).map((line) => `${named(file)}: ${line}`),
        ),
        emptyLines: new Map(
          [...again.read].map(([file, text]) => [
            named(file),
            heldEmptyLines(text, compiled.get(file)!),
          ]),
        ),
        left: [...left, ...settled.left],
        linksOut: [...settled.linksOut, ...commentsOut.map((each) => commentOutLine(each, named))],
        commentsMoved: commentMoves.map((each) => commentMoveLine(each, named)),
      };
    }
    out.forEach((link, number) => takenOut.set(number, link));
  }
}

/**
 * Takes a Markdown or MDX file, or a folder of them, in under `parent`. `field` names a custom
 * field that holds each file's and folder's path from the folder, which finds its item wherever it
 * has moved to, and keeps its name as it is. The project changes only where nothing stops the
 * intake: then its new items are in the binder when this returns. It changes once every read ends,
 * so a read that fails leaves the project, and `roles`, as they were. The edits are for `applyEdits`,
 * and the renames are for once the project is saved. Each problem names its file.
 *
 * With a classification of the same file or folder, as `classifyFolder` gives it, each paragraph,
 * heading and code block takes the style that a prefix rule or the format gives it, without the
 * text that gave it. Each construct with no place in a project comes in as it stands, in the style
 * that a prefix rule gives it, or else the format's raw markup style. Each section of a file
 * comes in to an item of its own, with the title that its layout writes, without the text that
 * its layout writes, and with its section type, where it has one. A file's own front matter comes
 * in, in the raw markup style, to an item before them. Such a file needs `field`, which ties each
 * of its items to it: see `sectionItems`. A file that the classification leaves out by the Source
 * node's `ignore` setting does not come in, and a folder that none of the files comes in from gets no
 * item.
 * Without one, an alert, such as `> [!NOTE]`, takes the style of the compile format that writes it,
 * and else comes in as raw markup. `asked` names that format, which is the last used by default. A
 * quote of more than one paragraph in a list item is raw markup too, and so is an item that starts with a
 * list. `markdownStyle` is how the compile writes lists, which says whether a list keeps its numbers.
 * Given only the ignored files and the model, the intake leaves them out the same way, and
 * applies no classification. A file that the model's compile writes still comes in, to its item.
 */
export async function ingestMarkdown(
  model: EditingModel,
  parent: BinderItem,
  source: string,
  roles: StyleRoles,
  field?: string,
  classifiedOrIgnored?: ClassifiedSource | IgnoredFiles,
  asked?: FormatRequest,
  markdownStyle?: MarkdownStyle,
): Promise<Ingested> {
  const shared = {
    asked,
    markdownStyle,
    held: await heldNames(classifiedOrIgnored, field),
    items: heldItems(model.project, field),
    looks: new PlainLooks(model.project, model.documents.promises),
  };
  const take = (given: ClassifiedSource | IgnoredFiles | undefined, ends?: StyleEnds) =>
    intakeOf(model, parent, source, roles, { ...shared, ends }, field, given);
  const classified = classifiedOf(classifiedOrIgnored);
  return classified
    ? await takenAsFirst(model.project, classified, (given) => take(given))
    : await takenPlain(model, asked, (format) =>
        take(classifiedOrIgnored, styleEnds(format, roles)),
      );
}

/** An intake that has taken nothing in yet. */
function newIntake(
  model: EditingModel,
  reads: FileReads,
  { held, items, links, asked, markdownStyle = {}, ids = [] }: Omit<SharedIntake, 'looks'>,
  field: string | undefined,
  classifiedOrIgnored: ClassifiedSource | IgnoredFiles | undefined,
  root: string,
  roles: StyleRoles,
): Intake {
  const classified = classifiedOf(classifiedOrIgnored);
  let compiling: Promise<ScrivenerModel> | undefined;
  return {
    model,
    compiling: () => {
      compiling ??= classified
        ? Promise.resolve(classified.model)
        : readModel(model.project, asked);
      return compiling;
    },
    reads,
    root,
    field,
    added: [],
    renames: [],
    problems: [],
    items,
    named: new Map(),
    made: [],
    changes: [],
    classified: classified !== undefined,
    tied: classified?.tied,
    held,
    heldFiles: new Set(),
    links,
    alerts: new AlertReader(model.project, roles, asked),
    markdownStyle,
    ids,
    ignored: new Set(ignoredOf(classifiedOrIgnored)),
    unread: unreadOf(classified?.classification),
    filesOnly: classifiedOrIgnored !== undefined,
  };
}

/** The raw markup style of an intake, and the model that classified its files, where one did. */
const comesInBy = ({ alerts }: Intake, classified: ClassifiedSource | undefined) => ({
  rawStyle: classified ? classified.classification.rawStyle : alerts.rawStyle,
  tagStyle: classified && tagStyleOf(classified.model.format),
  model: classified?.model,
});

/** An intake that problems stop, which changes nothing. */
const stoppedBy = (problems: string[], added: string[]): Ingested => ({
  edits: [],
  problems,
  added,
  renames: [],
});

/** What the files say that the project does not take as they have it, and each level that they can't show. */
function leftBy(
  { items }: Intake,
  {
    read,
    made,
    taken,
  }: {
    read: { left: string[] };
    made: Awaited<ReturnType<typeof blockEdits>>;
    taken: TakenAgain | undefined;
  },
  isClassified: boolean,
  inFile: (each: Refusal) => string,
): string[] {
  const levels = made.unknownLevels.map(({ item, ...unknown }) => ({
    item,
    reason: unknownLevelLine(items.byId.get(item)!.title ?? '', unknown),
  }));
  return [
    ...read.left,
    ...(isClassified ? made.left : []).concat(levels).map(inFile),
    ...leftAgain(taken),
  ];
}

/**
 * Takes a file or folder in as `ingestMarkdown` does, with what the intakes of one project share, and
 * by the settings of the ingest.
 */
export async function intakeOf(
  model: EditingModel,
  parent: BinderItem,
  source: string,
  roles: StyleRoles,
  { looks, makesFolders, ends, ...shared }: SharedIntake,
  field?: string,
  classifiedOrIgnored?: ClassifiedSource | IgnoredFiles,
  settings: IngestSettings = INGEST_SETTINGS,
): Promise<Ingested> {
  const reads = model.project.files.promises;
  const whole = (await isFolderThere(reads, source)) ? source : undefined;
  const classified = classifiedOf(classifiedOrIgnored);
  const intake = newIntake(
    model,
    reads,
    shared,
    field,
    classifiedOrIgnored,
    classified?.folder ?? whole ?? path.dirname(source),
    roles,
  );
  const placed = await placedIn(intake, parent, source, { whole, makesFolders });
  const { added, problems } = intake;
  if (problems.length > 0) {
    return stoppedBy(problems, added);
  }
  const read = await NEW_FILE[settings.newFile](intake, placed, classified);
  const { groups, fileOf, problems: unreadable } = read;
  if (unreadable.length > 0) {
    return stoppedBy(unreadable, added);
  }
  const newItems = new Map(intake.made.map(({ item }) => [item.id, item]));
  const writing = classified && (await writingOf(classified.model));
  const madeIn = (name: string) =>
    new Set([...newItems.keys()].filter((item) => fileOf.get(item) === name));
  const newTexts: NewTexts = (files) =>
    triedTexts(files, { intake, groups, madeIn, classified: classified!, roles, looks });
  const taken =
    classified &&
    (await takenAgain(intake, classified, whole, roles, settings, { newTexts, links: read.links }));
  const again = taken?.again;
  for (const { item, blocks, file } of again?.fronts ?? []) {
    groups.push({ item, blocks });
    fileOf.set(item, file);
  }
  const before = [...fileOf.keys()].flatMap((id) => shared.items.byId.get(id) ?? []);
  if (before.length > 0) {
    // The look of an item in the binder goes by its place, which the intakes before this one move.
    looks.moved();
  }
  const held = await readItems(model, before.map(alone));
  const forms = [...held, ...[...newItems.values()].map(unread)];
  const checking = checkingModel(model, groups, comesInBy(intake, classified));
  // The CLI makes every change or none: an item that its edits would not give its file stops them
  // all.
  const checkingRoles = classified ? writtenRoles(classified.model, roles) : { ...roles };
  const levels = levelWritten(model.project, writing?.markdown ?? intake.markdownStyle);
  const reading = { looks, writing, levelWritten: levels, ends };
  const made = await blockEdits(checking, forms, groups, checkingRoles, reading);
  const edits = withNewComments(made.edits, taken?.comments, madeIn);
  const inFile = ({ item, reason }: Refusal) => `${fileOf.get(item)}: ${reason}`;
  const stopped = made.refused.map(inFile);
  if (stopped.length > 0) {
    return stoppedBy(stopped, added);
  }
  commit(intake, checking.project.styles);
  roles.languages = checkingRoles.languages;
  const heldAgain = await documentsAgain(intake, classified, taken, roles);
  const left = leftBy(intake, { read, made, taken }, classified !== undefined, inFile);
  const linksPlain = [...read.linksPlain, ...(taken?.linksPlain ?? [])];
  // A folder's files go to their new names before the folder does.
  const renames = intake.renames.toSorted((a, b) => depth(b.from) - depth(a.from));
  return {
    edits,
    problems: [],
    added,
    fileOf,
    renames,
    ...changedFormats(withFormats(made, heldAgain), intake.alerts),
    ...passedOverOf(made, heldAgain),
    ...(taken?.set ? { uncompiled: taken.set } : {}),
    ...(heldAgain.documents ? { documents: heldAgain.documents } : {}),
    ...(linksPlain.length > 0 ? { linksPlain } : {}),
    ...(classified || left.length > 0 ? { left } : {}),
    ...saidAgain(taken, intake.root, heldAgain.formed),
  };
}
