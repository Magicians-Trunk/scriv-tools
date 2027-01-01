/**
 * The choices of a change that one setting keeps out of the project. Each fix is tried first: the
 * project of the last commit compiles with the setting changed, and the uncompile compares the files
 * with that. A fix that does not bring its changes back, or that changes anything else in the same
 * file, is not offered. Its reason still says it in words.
 */
import { readModel } from '../project/model.ts';
import * as path from 'pathe';
import { choiceOf, fileIn, LEAVE_OUT, sealedChoice } from '../compile/fix-choice.ts';
import type { FixChoice, NewFix, OfferedChoice } from '../compile/fix-choice.ts';
import { firstNamed, listed } from '../compile/copy-choice.ts';
import { ownersOf } from '../compile/asked-now.ts';
import type { ChangeSet, UncompiledChange } from '../compile/change-set.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { OrderError } from '../compile/order-reader.ts';
import { changeNames } from '../compile/drift-lines.ts';
import { compileCommitted, withOwnFiles } from '../compile/other-choice.ts';
import { endedFile } from '../compile/plain-file.ts';
import { reasonText } from '../compile/reason-text.ts';
import { othersText } from '../compile/section-choice.ts';
import { settingFixes } from '../compile/setting-fixes.ts';
import type { FixedSetting } from '../compile/fixed-setting.ts';
import type { SettingFix } from '../compile/setting-fixes.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { textPairs } from './text-pairs.ts';
import { withOwnEdits } from './kept-edits.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { modelsWith, openedAgain } from './uncompile-models.ts';

/** One setting that a person can pick, with the changes of each file that it brings in. */
export interface SettingToPick {
  change: FixedSetting;
  /** What it does, in words, with the other files that it changes. */
  words: string;
  fixes: readonly SettingFix[];
  /** The files whose changes it is a fix of. */
  own: ReadonlySet<string>;
}

/** A choice of settings, with the setting of each fix, by the fix's ID. */
export interface SettingChoice {
  choice: FixChoice;
  settings: ReadonlyMap<string, SettingToPick>;
}

/** A setting that brings changes back. */
interface TriedSetting extends SettingToPick {
  /** The other compiled files that the setting changes, edited or not. */
  others: string[];
}

/** The other files that a setting changes, each with the places of the edits that it takes out. */
type OtherFiles = ReadonlyMap<string, readonly BlockPlace[]>;

/** Whether two texts are the same file, but for what an editor changes on its own. */
const isSameFile = (one: string | undefined, other: string | undefined) =>
  one !== undefined && other !== undefined && endedFile(one) === endedFile(other);

/** What a trial of a compile gives, or none where a tool of its order fails. A fault goes on up. */
export async function unlessToolFails<Result>(
  { given: { order } }: UncompileRead,
  work: () => Promise<Result>,
): Promise<Result | undefined> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OrderError && !order.stop?.aborted) {
      return undefined;
    }
    throw error;
  }
}

/**
 * What the uncompile reads with a setting changed. Another file that the setting changes reads as the
 * compile then writes it, with a person's own edits in it, since only a compile writes it anew.
 *
 * @param read - What the uncompile read.
 * @param setting - The setting, and the files whose changes it is a fix of. Those read as they are.
 * @returns What it reads then, with the other files that change, or none where the project can't take
 *   the setting.
 */
export async function readWith(
  read: UncompileRead,
  { change, own }: Pick<SettingToPick, 'change' | 'own'>,
): Promise<{ read: UncompileRead; others: OtherFiles } | undefined> {
  const models = await modelsWith(read.models, read.given, change);
  if (models === undefined) {
    return undefined;
  }
  const { texts: before } = read.models;
  const { texts, whole, committed, model } = models;
  const wraps = await read.wraps.by(models);
  const [reads, others] = [new Map<string, string>(), new Map<string, readonly BlockPlace[]>()];
  for (const [file, text] of texts) {
    if (own.has(file) || !before.has(file) || isSameFile(before.get(file), text)) {
      continue;
    }
    const [was, then] = [read.wraps.joined(file, before.get(file))!, wraps.joined(file, text)!];
    const now = await read.input.read(file);
    if (now !== undefined) {
      const { text: merged, lost } = isSameFile(now, was)
        ? { text: then, lost: [] }
        : withOwnEdits(was, now, then);
      reads.set(file, merged);
      others.set(file, lost);
    }
  }
  const changed = readingAs({ ...read, wraps }, reads);
  const rewritten = new Set([...changed.rewritten].filter((file) => !others.get(file)?.length));
  const input = {
    ...changed.input,
    committed,
    project: model,
    base: (file: string) => wraps.joined(file, whole?.texts.get(file)),
  };
  return { read: { ...changed, rewritten, models, input }, others };
}

/** The text of each file that the project compiles to as it is now, with the tools of its order. */
async function textsNow({ models: { held, options, asked }, given }: UncompileRead) {
  const now = await openedAgain(held);
  const order = given.order.again?.(asked) ?? given.order;
  const compile = { last: withOwnFiles(now), order, output: given.output, options };
  return (await compileCommitted(await readModel(now, asked), compile)).texts;
}

/**
 * What the uncompile reads, without the files that the project now compiles to with a setting of its
 * own. Such a file reads as the last commit wrote it, so none of its changes waits again.
 *
 * @param read - What the uncompile read.
 * @param set - Its change set.
 * @returns The same read where no such file is there, or where a tool fails in that compile.
 */
export async function withoutHeld(read: UncompileRead, set: ChangeSet): Promise<UncompileRead> {
  const { given, models } = read;
  const fixes = await settingFixes(set, models.committed, given.output, await pairsOf(read, set));
  const waiting = new Set(fixes.map(({ file }) => file));
  if (waiting.size === 0) {
    return read;
  }
  const texts = await unlessToolFails(read, () => textsNow(read));
  const held = new Set<string>();
  for (const file of waiting) {
    if (isSameFile(await read.input.read(file), read.wraps.joined(file, texts?.get(file)))) {
      held.add(file);
    }
  }
  return held.size === 0 ? read : readingAs(read, writtenIn(read, held, read.models.texts));
}

/** Which new file each file that went can be, by their texts, where more than one new file came. */
async function pairsOf({ input, models }: UncompileRead, set: ChangeSet): Promise<FileMove[]> {
  const gone = set.gone.filter(({ noMapBack }) => noMapBack !== undefined);
  if (gone.length === 0 || set.newFiles.length < 2) {
    return [];
  }
  const came = new Map<string, string>();
  for (const { file } of set.newFiles) {
    came.set(file, (await input.read(file))!);
  }
  return textPairs(new Map(gone.map(({ file }) => [file, models.texts.get(file)!])), came).pairs;
}

/** The text of some files as a compile wrote them, with their wrapped lines joined. */
export const writtenIn = (
  { wraps }: UncompileRead,
  files: ReadonlySet<string>,
  texts: ReadonlyMap<string, string>,
): Map<string, string> =>
  new Map([...files].map((file) => [file, wraps.joined(file, texts.get(file))!]));

/** What the uncompile reads where some files read as other texts. */
export function readingAs(read: UncompileRead, texts: ReadonlyMap<string, string>): UncompileRead {
  const input = {
    ...read.input,
    read: async (file: string) => texts.get(file) ?? (await read.input.read(file)),
  };
  return { ...read, input, rewritten: new Set([...read.rewritten, ...texts.keys()]) };
}

/** Whether two places of one text share some of it. */
export const meet = (one: BlockPlace, other: BlockPlace) =>
  one.start < other.end && other.start < one.end;

/** Whether two changes are to the same part of one item, such as its text. */
export const inOne = (one: UncompiledChange, other: UncompiledChange) =>
  one.part.kind === other.part.kind && ownersOf([one]).some((id) => ownersOf([other]).includes(id));

/** Whether two changes are to the same text of a file, or to the same part where one took text away. */
const isSame = (one: UncompiledChange, other: UncompiledChange) =>
  one.now === undefined || other.now === undefined ? inOne(one, other) : meet(one.now, other.now);

/** The changes of a file in a change set. */
const changesOf = ({ files }: ChangeSet, name: string): readonly UncompiledChange[] =>
  files.filter(({ file }) => file === name).flatMap(({ changes }) => changes);

/**
 * Whether the setting brings no change of another part of the project, such as a title that the layout
 * wrote in capitals. Such a change would come into the project with a person's own.
 */
function bringsNoOther(before: ChangeSet, after: ChangeSet): boolean {
  return after.files.every(({ file, changes }) => {
    const was = changesOf(before, file);
    return changes.every((change) =>
      was.some((each) => isSame(each, change) || inOne(each, change)),
    );
  });
}

/**
 * Whether the changes of a fix come back.
 *
 * @param output - The path that the compile writes to.
 * @param fix - The fix.
 * @param now - The change set, with its setting or with another one that brings them in too.
 */
export function comesBack(
  output: string,
  { file, change, changes }: SettingFix,
  now: ChangeSet,
): boolean {
  if (change.of === 'target-file') {
    const target = path.join(output, change.value);
    return changesOf(now, target).every(({ noMapBack }) => noMapBack === undefined);
  }
  const isOut = (each: UncompiledChange) =>
    each.noMapBack !== undefined && changes.some((one) => isSame(one, each));
  return !changesOf(now, file).some(isOut);
}

/** The text of a change in a file now. */
const textOf = (set: ChangeSet, file: string, { now }: UncompiledChange) =>
  now && set.now.texts.get(file)!.slice(now.start, now.end);

/**
 * The changes of a file that a setting's change keeps out: those of words that it takes out, and those
 * that come in without it.
 *
 * @param file - The file.
 * @param lost - Where the file has edits of words that the setting takes out.
 * @param before - The change set without the setting's change.
 * @param after - The change set with it.
 */
function staysOut(
  file: string,
  lost: readonly BlockPlace[],
  before: ChangeSet,
  after: ChangeSet,
): UncompiledChange[] {
  const was = changesOf(before, file);
  const wasOut = was.filter(({ noMapBack }) => noMapBack !== undefined);
  const gone = was.filter(({ now }) => now && lost.some((place) => meet(now, place)));
  const out = changesOf(after, file).filter(
    (change) =>
      change.noMapBack !== undefined &&
      was.some((each) => each.noMapBack === undefined && inOne(each, change)) &&
      !wasOut.some((each) => textOf(before, file, each) === textOf(after, file, change)),
  );
  return [...gone, ...out];
}

/** What says that a setting's change keeps out changes that come in without it. */
async function stayingText(
  { models: { model } }: UncompileRead,
  file: string,
  changes: readonly UncompiledChange[],
): Promise<string> {
  const names = await changeNames(changes, model.project.binder, model.documents.promises);
  const what = names.length === 1 ? 'The change' : 'The changes';
  return `${what} to ${listed(names, 'and')} in ${file} would stay out.`;
}

/** Whether a setting's change is a new text. */
const holdsText = (change: FixedSetting) =>
  change.of === 'text' || (change.of === 'row' && change.change.with !== undefined);

/** Each other file that a new text changes. */
const eachOther = (others: readonly string[]) =>
  `It changes ${others.length === 1 ? 'another compiled file' : 'other compiled files'}: ${listed(others, 'and')}.`;

/** A setting as a fix, whose ID holds the other files that change. */
const asNewFix = (output: string, { change, words, others }: TriedSetting): NewFix => ({
  kind: 'setting',
  words,
  answer: { says: 'setting', change },
  of: [change, others.map((file) => fileIn(output, file))],
});

/** One choice of the settings that bring the same changes in. */
function choiceFor(
  set: ChangeSet,
  output: string,
  settings: readonly TriedSetting[],
): SettingChoice {
  const { fixes } = settings[0]!;
  const files = [...new Set(fixes.map(({ file }) => file))];
  const changes = fixes.flatMap((fix) => fix.changes);
  const said = fixes.map(({ file, changes: own }) =>
    own.map((change) => textOf(set, file, change)),
  );
  const reasons = settings.flatMap((setting) => setting.fixes.map(({ reason }) => reason));
  const why = [...new Set(reasons.map(reasonText))].join(' ');
  const question = `${listed(firstNamed(files), 'and')}: ${why} Which fix?`;
  const choice = sealedChoice(
    choiceOf(
      output,
      { file: files[0]!, files, question, leave: LEAVE_OUT },
      { settings: why, files: files.map((file) => fileIn(output, file)) },
      settings.map((setting) => asNewFix(output, setting)),
    ),
    {
      items: ownersOf(changes).map((id) => set.now.items.get(id)!.seal),
      text: said,
    },
  );
  return {
    choice,
    settings: new Map(choice.fixes.map(({ id }, at) => [id, settings[at]!])),
  };
}

/**
 * The choices of the changes that one setting keeps out, one for all the files that a setting brings
 * back. Settings that bring back the same changes are fixes of one choice. A setting whose compile
 * fails, by a tool of the order, is not offered.
 *
 * @param read - What the uncompile read, with each setting that is picked already.
 * @param set - Its change set.
 * @param again - Gives the change set of another read, with the same picks.
 * @param only - The changes to give the choices of. By default, every change of the set.
 */
export async function settingChoices(
  read: UncompileRead,
  set: ChangeSet,
  again: (read: UncompileRead) => Promise<ChangeSet>,
  only?: ReadonlySet<UncompiledChange>,
): Promise<SettingChoice[]> {
  const { output } = read.given;
  const found = await settingFixes(set, read.models.committed, output, await pairsOf(read, set));
  const isAsked = ({ changes }: SettingFix) =>
    only === undefined || changes.some((change) => only.has(change));
  const tried: TriedSetting[] = [];
  for (const alike of Map.groupBy(found, ({ change }) => JSON.stringify(change)).values()) {
    if (!alike.some(isAsked)) {
      continue;
    }
    const { change, words } = alike[0]!;
    const own = new Set(alike.map(({ file }) => file));
    const changed = await unlessToolFails(read, () => readWith(read, { change, own }));
    if (changed === undefined) {
      continue;
    }
    const others = [...changed.others.keys()];
    const now = await again(changed.read);
    const fixes =
      change.of === 'target-file' || bringsNoOther(set, now)
        ? alike.filter((fix) => comesBack(output, fix, now))
        : [];
    if (fixes.length > 0) {
      const more =
        others.length === 0 ? [] : [holdsText(change) ? eachOther(others) : othersText(others)];
      for (const [file, lost] of changed.others) {
        const out = staysOut(file, lost, set, now);
        if (out.length > 0) {
          more.push(await stayingText(read, file, out));
        }
      }
      tried.push({ change, words: [words, ...more].join(' '), fixes, own, others });
    }
  }
  const forSame = Map.groupBy(tried, ({ fixes }) =>
    JSON.stringify(
      fixes.map(({ file, changes }) => [file, changes.map(({ now, was }) => [now, was])]),
    ),
  );
  return [...forSame.values()].map((own) => choiceFor(set, output, own));
}

/** The choices of some settings, each with the changes of every file that it brings in. */
export const offeredBy = (choices: readonly SettingChoice[], set: ChangeSet): OfferedChoice[] =>
  choices.map(({ choice, settings }) => ({
    choice,
    set,
    // The settings of one choice bring the same changes in.
    brings: settings
      .get(choice.fixes[0]!.id)!
      .fixes.flatMap(({ file, changes }) => changes.map((change) => ({ file, change }))),
  }));
