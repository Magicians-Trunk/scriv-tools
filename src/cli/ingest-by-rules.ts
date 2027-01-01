/**
 * `item ingest` in an order whose Source step has settings: the files come in by its rules.
 * With `--dry-run`, it prints how each file classifies.
 */
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import * as path from 'pathe';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { terminalAnswers } from '@magicians/command-line/questions';
import type { Answers, Asking } from '@magicians/command-line/questions';
import type { Selector } from '../binder/selector.ts';
import type { FileType } from '../compile/file-type.ts';
import { targetFileField } from '../compile/target-file.ts';
import { classifyFolder } from '../markdown/classify-folder.ts';
import { ingestByRules, stopped } from '../markdown/ingest-by-rules.ts';
import type { IngestedByRules } from '../markdown/ingest-by-rules.ts';
import { changedKinds } from '../markdown/changed-kinds.ts';
import type { TriedIngest } from '../markdown/changed-kinds.ts';
import { unmatchedConstructs } from '../markdown/unmatched-constructs.ts';
import type { LinkAsking } from '../markdown/link-questions.ts';
import { heldNames } from '../markdown/ignored-files.ts';
import { landingLevels } from '../markdown/landing-levels.ts';
import { movedLine } from '../markdown/moved-in.ts';
import { readModel, withMarkdownStyle } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ReadProject } from '../project/open-project.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { folderStyle } from '../markdown/folder-style.ts';
import type { FolderStyle } from '../markdown/folder-style.ts';
import { askedFormat, rolesOf } from './args.ts';
import { markdownStyleOf } from './markdown-style-args.ts';
import type { StyleInput } from './markdown-style-args.ts';
import { inCommandWords } from './command-words.ts';
import { stopOnCommittedChoice } from './committed-choice.ts';
import {
  classLines,
  otherwiseLines,
  classReport,
  addedStyleLines,
  untoldLines,
  changeLines,
  standingLines,
  linksOutLines,
  linksPlainLines,
  commentsMovedLines,
  titleLines,
} from './class-report.ts';
import type { ClassReport } from './class-report.ts';
import { placeInKept } from './kept-folder.ts';
import { askedAgain, placesLink, takesLinkOut } from './link-questions.ts';
import { movedInto } from './ingest-moved-files.ts';
import { stillAsRead } from '../git/still-as-read.ts';
import type { MovedInto } from './ingest-moved-files.ts';
import { checkReadings, givenReadings, howToPick, picksReading } from './reading-questions.ts';
import type { ReadingAsking } from '../markdown/unsure-files.ts';
import { askingSides, checkSides, howToChoose } from './side-questions.ts';
import { nothingSettled, settledSides } from '../both-sides/settled-sides.ts';
import type { SettledSides, SidesSource } from '../both-sides/settled-sides.ts';
import { behindLine, openSideLine, writtenLine } from '../both-sides/side-questions.ts';
import type { TextRecords } from '../both-sides/text-records.ts';
import type { SideQuestion } from '../both-sides/side-questions.ts';
import { withHeldEmptyLines } from '../markdown/held-empty-lines.ts';
import { takeInFormat } from '../compile/take-in.ts';
import { saveEdits, tell, wrote } from './saving.ts';
import type { SaveOutput } from './saving.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { onlyItem } from './selected.ts';
import { ingestTaken } from './taken-in.ts';
import { markdownNow, markdownOf, takeInUnread } from './found-markdown.ts';

/** Why no file can come in by the rules, where no field can keep its path. */
const NO_FIELD =
  'The project has no TargetFile field to keep the path of each file. Add a custom field of the Text type with the title TargetFile, or name another field with --field.';

/** The pairing of an ingest that has no field to keep a path. */
const NOTHING_MOVED: MovedInto = { pairs: [], moved: [], leftOut: new Map(), warnings: [] };

/** What the ingest by rules takes of the command's input. */
interface RulesInput extends SaveOutput, Pick<Asking, 'no-input'>, StyleInput {
  path: string;
  format?: string | undefined;
  'file-type'?: FileType | undefined;
  mapping?: string | undefined;
  field?: string | undefined;
  reading: readonly string[];
  side: readonly string[];
}

/** The settings of the Source step that the files come in by, and where the compile's order comes from. */
interface ByRules {
  source: SourceSettings;
  order: OrderReader;
}

/**
 * Runs `item ingest` by the rules of the Source step.
 *
 * @param project - The project, as `projectAt` read it.
 * @param selector - The selector of the item that new items go under.
 * @param by - The settings of the Source step, and where the order of the compile comes from. The
 *   command's own mapping and field win over those of the settings.
 * @param args - The command's input.
 * @returns The exit code: failed where a dry run finds what stops the ingest, or where the ingest
 *   leaves out a file or a change to one.
 * @throws Error What stops the ingest, where the run is not a dry run.
 */
export async function runIngestByRules(
  project: ReadProject,
  selector: Selector,
  { source: settings, order }: ByRules,
  args: RulesInput,
): Promise<ExitCode> {
  const answers = terminalAnswers();
  try {
    return await ingestAnswered(project, selector, { source: settings, order }, args, answers);
  } finally {
    answers.close();
  }
}

/** A script reads the output of --json, so nobody answers there. */
const quietly = (args: RulesInput) => ({
  'no-input': args['no-input'] === true || args.json === true,
});

/** How the ingest asks the person at the terminal. A dry run asks nothing. */
function askingOf(args: RulesInput, answers: Answers): LinkAsking & ReadingAsking {
  const how = { howToTakeOut: askedAgain(args), howToPick: howToPick(args) };
  if (args['dry-run']) {
    return how;
  }
  return {
    ...how,
    takesLinkOut: (link) => takesLinkOut(link, args, answers),
    placesLink: (link, places) => placesLink(link, places, args, answers),
    picksReading: (place) => picksReading(place, quietly(args), answers),
  };
}

/** The line of each style that the ingest added to the project, where a run that saves added one. */
const addedLines = (ingested: IngestedByRules, args: SaveOutput): string[] =>
  args['dry-run'] ? [] : addedStyleLines(ingested);

/** What the JSON says of an ingest. */
const savedReport = (
  into: MovedInto,
  ingested: Awaited<ReturnType<typeof ingestByRules>>,
  leftOut: readonly string[],
) => ({
  ...(ingested.rawStyle ? { rawStyle: ingested.rawStyle } : {}),
  ...(ingested.tagStyle ? { tagStyle: ingested.tagStyle } : {}),
  moved: into.moved.map(({ from, to, items }) => ({ from, to, items: items.map(({ id }) => id) })),
  leftOut,
  standing: ingested.standing,
  linksOut: ingested.linksOut,
  linksPlain: ingested.linksPlain,
  commentsMoved: ingested.commentsMoved,
  questions: ingested.questions,
  writtenOtherwise: ingested.writtenOtherwise,
  newItems: ingested.newItems,
  changedItems: ingested.changedItems,
  titles: ingested.titles,
});

/**
 * The report of a dry run, which it prints where the result is no JSON. Where something stops the
 * ingest, the report has no change of the compile.
 */
async function reported(
  project: ReadProject,
  rules: Parameters<typeof classReport>[1],
  tried: Omit<TriedIngest, 'field' | 'ingested'> & {
    field: string | undefined;
    ingested: Awaited<ReturnType<typeof ingestByRules>>;
  },
  ownStyle: FolderStyle | undefined,
  { json }: RulesInput,
): Promise<ClassReport> {
  const { ingested, root, field, model } = tried;
  const classification = withHeldEmptyLines(tried.classification, ingested.emptyLines);
  const compile = { ...SCRIVENER_STYLE, ...model.format.markdown };
  const report = classReport(
    project,
    rules,
    classification,
    await unmatchedConstructs(project.files.promises, root, classification),
    ingested,
    field === undefined || ingested.problems.length > 0
      ? []
      : await changedKinds({ ...tried, classification, field }),
    ownStyle && { files: { ...compile, ...ownStyle }, compile },
  );
  if (!json) {
    for (const line of classLines(report)) {
      process.stdout.write(`${line}\n`);
    }
  }
  return report;
}

/** The files that come in: each that no question stops. */
const filesIn = (
  { files }: { files: readonly { file: string }[] },
  { questions }: Pick<Awaited<ReturnType<typeof ingestByRules>>, 'questions'>,
): string[] =>
  files.map(({ file }) => file).filter((file) => !questions.some((each) => each.file === file));

/**
 * The style of the lists and tables of an ingest's files, and the model that the ingest compares the
 * files with. The model has that style where the order takes it, and an option of the command wins.
 */
async function inStyle(
  model: ScrivenerModel,
  order: Pick<OrderReader, 'takesStyle'>,
  { source, ignore }: { source: string; ignore: readonly string[] | undefined },
  args: StyleInput,
) {
  const ownStyle = await folderStyle(model.project.files.promises, source, ignore);
  order.takesStyle?.(ownStyle);
  const taken = withMarkdownStyle(model, order.takesStyle && ownStyle);
  return { ownStyle, model: withMarkdownStyle(taken, markdownStyleOf(args)) };
}

/**
 * The model of the project and the Markdown files that the command line names, once the last commit
 * has the same choices. `stopOnChanges` stops where one of them is no longer as it was read.
 */
async function foundIn(project: ReadProject, order: OrderReader, args: RulesInput) {
  const asked = askedFormat(args);
  await takeInFormat(project, asked);
  const read = await readModel(project, asked);
  const kept = await order.ingestsFrom?.(project);
  const source = await placeInKept(project.fileSystem, path.resolve(args.path), kept);
  const stopOnChanges = await stillAsRead(project.dir, () => markdownNow(project, source));
  const found = await markdownOf(project, source, kept);
  await inCommandWords(() =>
    stopOnCommittedChoice(project, read, asked, order, { source, ...found }),
  );
  return { read, source, found, stopOnChanges };
}

/** The project, whose files hold each settled file as the disk had it. */
function asOnDisk(
  project: ReadProject,
  root: string,
  { asRead }: Pick<SettledSides, 'asRead'>,
): ReadProject {
  for (const [file, bytes] of asRead) {
    project.files.takeIn(path.join(root, file), bytes);
  }
  return project;
}

/**
 * What the command says of an ingest that is no failure.
 *
 * @param untold - The project, where no record says which side of a page changed.
 */
const noteLines = (
  ingested: Awaited<ReturnType<typeof ingestByRules>>,
  args: SaveOutput,
  untold: Parameters<typeof untoldLines>[0] | undefined,
): string[] => [
  ...changeLines(ingested),
  ...(untold === undefined ? [] : untoldLines(untold, ingested)),
  ...standingLines(ingested),
  ...linksOutLines(ingested),
  ...linksPlainLines(ingested),
  ...commentsMovedLines(ingested),
  // The report of a dry run names them among all else that the compile writes otherwise.
  ...(args['dry-run'] ? [] : otherwiseLines(ingested)),
];

/** The files of an ingest, and what the settle of both sides goes by. */
interface SidesGiven extends Pick<SidesSource, 'model' | 'roles' | 'root' | 'names' | 'moved'> {
  field: string | undefined;
  /** The files that come in, by their paths from the folder. */
  files: readonly string[];
}

/** What the settle came to, with the questions that nobody answered. */
interface SidesFound extends SettledSides {
  open: SideQuestion[];
  /** What the record had of the files. None where the order keeps no record. */
  last: TextRecords | undefined;
}

/**
 * Settles the files that the project and the folder both hold, by what the order's record has of them.
 * With no record at all, each change of a file comes in.
 */
async function sidesSettled(
  project: ReadProject,
  { lastTexts }: Pick<OrderReader, 'lastTexts'>,
  { field, files, names, ...given }: SidesGiven,
  args: RulesInput,
  answers: Answers,
): Promise<SidesFound> {
  const asking = askingSides(args, answers);
  const last = await lastTexts?.(given.root);
  const settled =
    last === undefined || field === undefined
      ? nothingSettled()
      : await settledSides({
          ...given,
          ...asking,
          field,
          files: project.files,
          names: new Set(files.filter((file) => names.has(file))),
          last,
        });
  checkSides(asking.answers, settled.questions);
  return { ...settled, open: settled.questions.filter(({ taken }) => taken === undefined), last };
}

/** What the report has of the pages that both sides have. */
const sidesReport = ({ questions, written }: SidesFound) => ({
  sides: questions,
  ...(written.length > 0 ? { writtenSince: written } : {}),
});

/** The place that each question names, with how a person answers it. */
const openLines = ({ open }: SidesFound, args: RulesInput): string[] =>
  open.map((question) => openSideLine(question, howToChoose(args)(question)));

/** Runs `item ingest` by the rules, whose questions all read `answers`. */
async function ingestAnswered(
  project: ReadProject,
  selector: Selector,
  { source: settings, order }: ByRules,
  args: RulesInput,
  answers: Answers,
): Promise<ExitCode> {
  const given = givenReadings(args.reading);
  const { read, source, found, stopOnChanges } = await foundIn(project, order, args);
  const inOrder = await order.ordered(read);
  const parent = await onlyItem(inOrder, selector);
  const roles = await rolesOf(inOrder, args.mapping, settings.mapping);
  const { root } = found;
  const field = args.field ?? settings.field ?? targetFileField(project);
  const into =
    field === undefined
      ? NOTHING_MOVED
      : await movedInto(project, inOrder, field, found, settings.movedFiles, args, answers);
  const files = found.files.filter((file) => !into.leftOut.has(file));
  await takeInUnread(project, { root, files });
  // With each file left out, the project's files in memory hold no folder to read.
  const none = files.length === 0;
  const { ownStyle, model } = none
    ? { ownStyle: undefined, model: inOrder }
    : await inStyle(inOrder, order, { source, ignore: settings.ignore }, args);
  const held = await heldNames(none ? undefined : { model }, field);
  const landsAt = field === undefined ? undefined : landingLevels(model, parent, field, held);
  const settling = { model, field, roles, root, names: held, moved: into.pairs, files };
  const sides = await sidesSettled(project, order, settling, args, answers);
  const classification = none
    ? { files: [] }
    : await classifyFolder(model, source, roles, { landsAt, answers: given, folder: root });
  checkReadings(given, classification, held);
  let ingested = stopped(field === undefined ? [NO_FIELD] : []);
  const cameIn = files.filter((file) => held.has(file));
  if (field !== undefined && !none) {
    const made = new Set(sides.last?.made);
    const from = { moved: into.pairs, folder: root, made, ...askingOf(args, answers) };
    const classified = { classification, model, held, ...from };
    const taken = await ingestByRules(model, parent, source, classified, roles, field);
    ingested = { ...taken, standing: [...taken.standing, ...sides.behind.map(behindLine)] };
  }
  const tried = { editing: model, ingested, model, classification, root, field };
  const leftOut = [
    ...into.leftOut.values(),
    ...found.broken,
    ...ingested.leftOut,
    ...openLines(sides, args),
  ];
  const more = {
    ...(args['dry-run']
      ? { classification: await reported(project, settings.rules, tried, ownStyle, args) }
      : {}),
    ...savedReport(into, ingested, leftOut),
    ...sidesReport(sides),
  };
  if (args['dry-run'] && ingested.problems.length > 0) {
    tell(wrote([]), args, { more, warnings: ingested.problems });
    return EXIT.failed;
  }
  const added = addedLines(ingested, args);
  const told = {
    warnings: [...into.warnings, ...added, ...titleLines(ingested), ...leftOut],
    notes: [
      ...into.moved.map(movedLine),
      ...sides.written.map(writtenLine),
      ...noteLines(ingested, args, order.lastTexts === undefined ? model.project : undefined),
    ],
  };
  await saveEdits(model, ingested, args, more, {
    ...told,
    beforeSave: order.beforeSave,
    cameIn: filesIn(classification, ingested),
    ...(await ingestTaken(tried, sides, [...cameIn, ...ingested.cameWhole], args['dry-run'])),
    lastly: () => inCommandWords(() => stopOnChanges(asOnDisk(project, root, sides))),
  });
  return leftOut.length > 0 ? EXIT.failed : EXIT.done;
}
