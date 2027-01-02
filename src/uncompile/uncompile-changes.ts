/**
 * The second step of an uncompile: the change set of what it read, with the picked fixes in it, the
 * choices that wait, and what stays out with its reason. It writes nothing, and it can run again
 * with other picks on the same read.
 */
import type { TieFix } from '../compile/apply-change-set.ts';
import type { ChangeSet, NewFile, UncompiledChange } from '../compile/change-set.ts';
import { driftLines } from '../compile/drift-lines.ts';
import { driftReport } from '../compile/drift-report.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import type { ChangeFix, FixChoice, OfferedChoice } from '../compile/fix-choice.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import type { FixPicks } from '../compile/fix-picks.ts';
import { languagesBack } from '../compile/languages-back.ts';
import type { LanguagesBack } from '../compile/languages-back.ts';
import { newFileLines, ingestNewFiles } from '../compile/new-files-in.ts';
import type { NewFilesIn } from '../compile/new-files-in.ts';
import { withReplacedLinks } from '../compile/new-item-links.ts';
import { settledSet, tieFixes } from '../compile/settled-fixes.ts';
import type { Settled } from '../compile/settled-fixes.ts';
import { uncompile } from '../compile/uncompile.ts';
import type { UnsureFile } from '../git/file-likeness.ts';
import { inRun } from '../markdown/run-reads.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { comesBack, offeredBy, readWith, settingChoices, withoutHeld } from './setting-choices.ts';
import type { SettingChoice, SettingToPick } from './setting-choices.ts';
import { HeldRuns } from './held-runs.ts';
import { readLeaving } from './left-changes.ts';
import { checkPicks } from './picks-check.ts';
import { settledCopies } from './settled-copies.ts';
import { wrappedLines } from './wrapped-lines.ts';

/** What an uncompile found. */
export interface UncompileChanges {
  /** What the uncompile read, with each picked setting in the project in memory. */
  from: UncompileRead;
  /** The change set, with the picked fixes in it. */
  set: ChangeSet;
  /** The picked fix of each tie, by its place in the change set's ties. */
  fixes: ReadonlyMap<number, TieFix>;
  /** The new files that can be files that went, where nobody said which. */
  unsure: readonly UnsureFile[];
  /** The choices that wait for the person. */
  open: readonly FixChoice[];
  /** The new files that the ingest can't take in, each with why. */
  leftFiles: NewFilesIn['problems'];
  /** Where each change maps, and why one stays out. */
  report: DriftReport;
  /** The report in lines, which name each item as the project holds it before the edit. */
  lines: string[];
  /** The languages of code that the changes bring, with the formats that take them. */
  languages: LanguagesBack;
  /** Gives a compiled file without the changes that the caller leaves out. */
  readFile: UncompileRead['input']['read'];
}

/** What the caller asks of an uncompile, beside the fixes. */
export interface ChangesAsked {
  /** The keys of the changes to leave out, as `folderDrift` gives them. By default, none. */
  leave?: readonly string[];
  /** The files whose changes to try the settings of. By default, every file. */
  triesIn?: ReadonlySet<string>;
}

/** The words of a caller for what a person does with it. */
export interface UncompileWords {
  /** How a person takes out a link that stays, for the line that names it. */
  howToTakeOut?: string;
}

/**
 * What the ingest of the new files comes to, by a trial of it that changes nothing. It tries no file
 * that the change set keeps out, or whose link the person has yet to place: a later run says again
 * why it stays out.
 */
async function triedFiles(
  model: ScrivenerModel,
  { newFiles }: { newFiles: readonly NewFile[] },
  output: string,
): Promise<NewFilesIn> {
  const trial = { ...model, project: { ...model.project } };
  const comeIn = newFiles.filter(
    ({ noMapBack, unsureLinks }) => noMapBack === undefined && unsureLinks === undefined,
  );
  return await ingestNewFiles(trial, comeIn, output, styleRoles(model.project));
}

/** The change set, with the fix of each choice that the picks give. */
async function pickedSet(
  { input, copies, models: { options }, beforeRun }: UncompileRead,
  picks: Picks,
  { howToTakeOut }: UncompileWords,
  runs: HeldRuns,
) {
  const same = await settledCopies(input, copies, options, picks);
  const { moved, unsure, fresh } = same;
  const files = {
    ...input,
    moved: [...input.moved, ...moved],
    unsure,
    freshFiles: fresh,
    newTexts: async (newFiles: readonly NewFile[]) =>
      (await triedFiles(input.project, { newFiles }, input.output)).edits,
    ...(howToTakeOut === undefined ? {} : { howToTakeOut }),
  };
  const run = async (settled: Settled & { leftFiles?: string[] }) => {
    await beforeRun?.();
    return await runs.of(
      input,
      { settled, copies: { moved, unsure, fresh }, howToTakeOut },
      async () => await uncompile({ ...files, ...settled }, options),
    );
  };
  const { binder } = input.project.project;
  const found = await settledSet(run, binder, input.output, picks.pick);
  const offered = [...same.offered, ...found.offered];
  const open = [...same.open, ...found.open];
  const { problems: leftFiles } = await triedFiles(input.project, found.set, input.output);
  if (leftFiles.length === 0) {
    return { set: found.set, fixes: found.fixes, unsure, open, offered, leftFiles };
  }
  const set = await run({ ...found.settled, leftFiles: leftFiles.map(({ file }) => file) });
  return { set, fixes: tieFixes(set, found.answers), unsure, open, offered, leftFiles };
}

/** The picks of one run of the uncompile. */
type Picks = Pick<FixPicks, 'given' | 'pick'>;

/** The picks, which ask the person of each choice once, though the uncompile runs again. */
function askedOnce({ given, pick }: Picks): Picks {
  const answers = new Map<string, Promise<ChangeFix | undefined>>();
  const once = (choice: FixChoice) => {
    const answer = answers.get(choice.id) ?? pick(choice);
    answers.set(choice.id, answer);
    return answer;
  };
  return { given, pick: once };
}

/** The picks of a trial, which asks nothing: the fixes that are picked already. */
function pickedAlready(answered: ReadonlySet<string>): Picks {
  const given = ({ fixes }: FixChoice) => fixes.find(({ id }) => answered.has(id));
  return { given, pick: async (choice) => given(choice) };
}

/** The picks, which note the ID of each fix that they give in `answered`. */
function noted({ given, pick }: Picks, answered: Set<string>): Picks {
  const noting = (fix: ChangeFix | undefined) => {
    if (fix !== undefined) {
      answered.add(fix.id);
    }
    return fix;
  };
  return {
    given: (choice) => noting(given(choice)),
    pick: async (choice) => noting(await pick(choice)),
  };
}

/**
 * What the uncompile goes by before any pick: the read, without the files that the project compiles to
 * already, and the change set of it, where that is known.
 */
async function startedFrom(read: UncompileRead, words: UncompileWords, runs: HeldRuns) {
  const first = await pickedSet(read, pickedAlready(new Set()), words, runs);
  const from = await withoutHeld(read, first.set);
  return { from, known: from === read ? first : undefined };
}

/** The change set of a read with no fix picked. */
export const unpickedSet = async (read: UncompileRead): Promise<ChangeSet> =>
  (await pickedSet(read, pickedAlready(new Set()), {}, new HeldRuns())).set;

/**
 * What the uncompile finds where nobody picks a fix. It tries no setting, so the choices of the
 * settings are not in it. `settingChoicesOf` gives those of one change.
 */
export async function waitingChanges(read: UncompileRead): Promise<WaitingChanges> {
  return await inRun(async () => {
    const runs = new HeldRuns();
    const { from, known } = await startedFrom(read, {}, runs);
    const found = known ?? (await pickedSet(from, pickedAlready(new Set()), {}, runs));
    const { set, fixes, open, offered, leftFiles } = found;
    const report = driftReport(set, fixes, open);
    return { from, set, fixes, open, offered, leftFiles, report };
  });
}

/** The setting of a picked fix of a choice. */
const settingOf = ({ settings }: SettingChoice, fix: ChangeFix | undefined): SettingToPick[] =>
  fix === undefined ? [] : [settings.get(fix.id)!];

/** The settings that the picks name by their IDs, or else the first that the person picks. */
async function pickedSettings(
  choices: readonly SettingChoice[],
  { given, pick }: Picks,
): Promise<SettingToPick[]> {
  const named = choices.flatMap((each) => settingOf(each, given(each.choice)));
  if (named.length > 0) {
    return named;
  }
  for (const each of choices) {
    const picked = settingOf(each, await pick(each.choice));
    if (picked.length > 0) {
      return picked;
    }
  }
  return [];
}

/**
 * The change set, with the fix of each choice that the picks give, and with each picked setting. A
 * setting can bring other changes back, so the uncompile runs again after each. A picked setting whose
 * changes another one brought in has nothing left to do.
 *
 * @param tried - Gives the changes of a set to try the settings of. By default, every change.
 */
async function settingsPicked(
  given: UncompileRead,
  picks: Picks,
  words: UncompileWords,
  runs: HeldRuns,
  tried: (set: ChangeSet) => ReadonlySet<UncompiledChange> | undefined = () => undefined,
) {
  const answered = new Set<string>();
  const noting = noted(askedOnce(picks), answered);
  const again = async (read: UncompileRead) =>
    (await pickedSet(read, pickedAlready(answered), words, runs)).set;
  const offered: OfferedChoice[] = [];
  const settings: string[] = [];
  const { output } = given.given;
  const started = await startedFrom(given, words, runs);
  let { from } = started;
  // With nothing to ask and nothing left out, the first change set is the one to go on with.
  let known = started.known?.open.length === 0 ? started.known : undefined;
  const queue: SettingToPick[] = [];
  for (;;) {
    const found = known ?? (await pickedSet(from, noting, words, runs));
    known = undefined;
    offered.push(...found.offered);
    const isMade = ({ fixes }: SettingToPick) =>
      fixes.every((fix) => comesBack(output, fix, found.set));
    let next = queue.shift();
    while (next !== undefined && isMade(next)) {
      next = queue.shift();
    }
    if (next === undefined) {
      const choices = await settingChoices(from, found.set, again, tried(found.set));
      offered.push(...offeredBy(choices, found.set));
      queue.push(...(await pickedSettings(choices, noting)));
      next = queue.shift();
      if (next === undefined) {
        return {
          ...found,
          from,
          offered,
          ofSettings: choices.map(({ choice }) => choice),
          settings,
          again,
        };
      }
    }
    settings.push(next.words);
    // Its trial made the change in this project, so the project can take it.
    from = (await readWith(from, next))!.read;
  }
}

/** The change set with the picks, once the check says that each was made. */
async function checkedPicks(
  read: UncompileRead,
  picks: FixPicks,
  words: UncompileWords,
  runs: HeldRuns,
  tried?: (set: ChangeSet) => ReadonlySet<UncompiledChange>,
  most?: number,
) {
  const { offered, ...made } = await settingsPicked(read, picks, words, runs, tried);
  const trial = async (some: FixPicks) =>
    (await settingsPicked(read, some, words, runs, tried)).offered;
  const others = await checkPicks(picks, offered, trial, most);
  return { ...made, offered: [...offered, ...others] };
}

/** The changes of a set in some files. */
const changesIn = (set: ChangeSet, files: ReadonlySet<string>) =>
  new Set(set.files.filter(({ file }) => files.has(file)).flatMap(({ changes }) => changes));

/**
 * How many of the latest picks a look leaves out in turn, where another pick is not made. The picks held
 * before the latest one, so one that they exclude is news of it, or of the one before it.
 */
const LATEST = 2;

/** What a look finds. */
export interface WaitingChanges extends Omit<
  UncompileChanges,
  'unsure' | 'lines' | 'languages' | 'readFile'
> {
  /** Each choice that came up, also one with a picked fix. */
  offered: readonly OfferedChoice[];
}

/** What a look finds with some fixes picked. */
export interface SettledChanges extends WaitingChanges {
  /** Gives the change set of another read with the same picks. */
  again: (read: UncompileRead) => Promise<ChangeSet>;
}

/**
 * What the uncompile finds with the picked fixes, for a look. It tries the settings of the changes in
 * `files` alone, or of every change with no files given. The choices of the settings are not in it.
 *
 * @param read - What the uncompile read.
 * @param picks - The picked fixes.
 * @param files - The files whose changes to try the settings of.
 * @param runs - The runs that the look made before, such as with a pick that it then let go.
 * @throws {@link FixPickError} When the picked fixes can't all be made.
 */
export async function settledChanges(
  read: UncompileRead,
  picks: FixPicks,
  files?: ReadonlySet<string>,
  runs = new HeldRuns(),
): Promise<SettledChanges> {
  return await inRun(async () => {
    const tried = files && ((set: ChangeSet) => changesIn(set, files));
    const found = await checkedPicks(read, picks, {}, runs, tried, LATEST);
    const { from, fixes, open, offered, leftFiles, again } = found;
    const set = withReplacedLinks(found.set, fixes);
    const report = driftReport(set, fixes, open);
    return { from, set, fixes, open, offered, leftFiles, report, again };
  });
}

/** The line of each setting that a picked fix changes. */
export const settingLines = ({ settings = [] }: DriftReport): string[] =>
  settings.map((each) => `A picked fix changes a setting of the compile: ${each}`);

/**
 * Compares what an uncompile read, and gives each change with where it maps.
 *
 * @param given - What `readUncompile` read.
 * @param picks - The fixes that the person picks. By default, none, so each choice waits.
 * @param words - The caller's words.
 * @param asked - The changes to leave out. Each file reads with the text of the last commit in their
 *   place, so they still show as a difference after.
 * @returns The changes, for a person to look at, and for `applyUncompile`.
 * @throws {@link FixPickError} When the picked fixes can't all be made.
 */
export async function uncompileChanges(
  given: UncompileRead,
  picks: FixPicks = pickedFixes(),
  words: UncompileWords = {},
  { leave = [], triesIn }: ChangesAsked = {},
): Promise<UncompileChanges> {
  return await inRun(async () => {
    const tried = triesIn && ((set: ChangeSet) => changesIn(set, triesIn));
    const read =
      leave.length === 0
        ? given
        : await readLeaving(given, await settledChanges(given, picks, triesIn), new Set(leave));
    const {
      set: found,
      from,
      settings,
      ofSettings,
      ...picked
    } = await checkedPicks(read, picks, words, new HeldRuns(), tried);
    const { fixes, unsure, leftFiles } = picked;
    const open = [...picked.open, ...ofSettings];
    const { committed, model } = from.models;
    const set = withReplacedLinks(found, fixes);
    const wrapped = await wrappedLines(from, set.newFiles);
    const report = {
      ...driftReport(set, fixes, open),
      ...(wrapped.length === 0 ? {} : { writtenOtherwise: wrapped }),
      ...(settings.length === 0 ? {} : { settings }),
    };
    const lines = [
      ...settingLines(report),
      ...(await driftLines(report, model.project.binder, model.documents.promises)),
    ];
    const languages = await languagesBack(model, set, committed.project, fixes);
    const readFile = read.input.read;
    return { from, set, fixes, unsure, open, leftFiles, report, lines, languages, readFile };
  });
}

/**
 * What a person should know before the write, beside the report: each format that keeps what it has,
 * since it can't take a style for a code language, and each that the new files give a style to.
 */
export async function uncompileWarnings(
  { given: { output } }: UncompileRead,
  { from, set, languages }: UncompileChanges,
): Promise<string[]> {
  const { model } = from.models;
  const styles = [...model.project.styles, ...languages.styles];
  const styled = { ...model, project: { ...model.project, styles } };
  const tried = await triedFiles(styled, set, output);
  return [...languages.passedOver, ...newFileLines(tried)];
}
