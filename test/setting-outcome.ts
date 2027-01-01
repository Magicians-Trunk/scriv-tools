/** What a trial of the register shows, and what each state of a setting must show. */
import type { FileType } from '../src/compile/file-type.ts';
import { SETTINGS } from '../src/compile/register/register.ts';
import type { SettingEntry, SettingState } from '../src/compile/register/setting-entry.ts';
import { UnsupportedError } from '../src/project/unsupported.ts';
import { compileOff, compileOn } from './setting-trial.ts';
import type { Trial, TrialResult } from './setting-trial.ts';

/** What a compile gave: its text and warnings, or the stop. */
type Result = TrialResult | UnsupportedError;

/** Compiles, and gives a stop on a setting as its result. */
async function resultOf(compile: Promise<TrialResult>): Promise<Result> {
  try {
    return await compile;
  } catch (error) {
    if (error instanceof UnsupportedError) {
      return error;
    }
    throw error;
  }
}

/** Whether a result is a stop. */
const isStop = (result: Result): result is UnsupportedError => result instanceof UnsupportedError;

/** Whether a compile warned of a setting by its name. */
const warnsOf = (result: Result, { name }: SettingEntry) =>
  !isStop(result) && result.warnings.some(({ message }) => message.includes(`“${name}”`));

/** The setting whose warning or stop counts for this one: its own, or the one it is a part of. */
function named(entry: SettingEntry): SettingEntry {
  const { state } = entry;
  const partOf = state.is === 'warns' || state.is === 'stops' ? state.partOf : undefined;
  return partOf === undefined ? entry : SETTINGS.get(partOf)!;
}

/** What a trial showed: how each compile ended, and how the two differ. */
export type Outcome = Awaited<ReturnType<typeof outcome>>;

/** What the project that a trial starts from compiles to, by the file type. */
const plainResults = new Map<FileType | undefined, Promise<TrialResult>>();

/** Compiles a trial with the setting off. Each trial with no base of its own shares one compile. */
function offOf(trial: Trial, fileType?: FileType): Promise<TrialResult> {
  if (trial.base) {
    return compileOff(trial, fileType);
  }
  const plain = plainResults.get(fileType) ?? compileOff({}, fileType);
  plainResults.set(fileType, plain);
  return plain;
}

/**
 * Compiles a trial with its setting off and on, and says how the two differ.
 *
 * @param entry - The setting.
 * @param trial - Its trial.
 * @param fileType - The file type of the format, in place of the trial's own.
 */
export async function outcome(entry: SettingEntry, trial: Trial, fileType?: FileType) {
  const off = await resultOf(offOf(trial, fileType));
  const on = await resultOf(compileOn(trial, fileType));
  const both = !isStop(off) && !isStop(on);
  return {
    off: isStop(off) ? 'stops' : 'compiles',
    on: isStop(on) ? 'stops' : 'compiles',
    stopsOnIt: isStop(on) && on.message.includes(`“${named(entry).name}” (${named(entry).pane})`),
    warnsOff: warnsOf(off, named(entry)),
    warnsOn: warnsOf(on, named(entry)),
    changesText: both && on.text !== off.text,
    changesWarnings: both && JSON.stringify(on.warnings) !== JSON.stringify(off.warnings),
    text: isStop(on) ? undefined : on.text,
    leavesPlaceholders: !isStop(on) && on.leftAsWritten.length > 0,
    keepsAsWritten: (trial.asWritten ?? []).every(
      (typed) => !isStop(on) && on.text.includes(typed) && on.leftAsWritten.includes(typed),
    ),
  };
}

/** What a trial must show for each state. The setting off compiles, unless the trial says. */
const EXPECTED: Record<SettingState['is'], Partial<Outcome>> = {
  written: { on: 'compiles', warnsOn: false, changesText: true, leavesPlaceholders: false },
  stops: { on: 'stops', stopsOnIt: true },
  warns: { on: 'compiles', warnsOn: true },
  'no effect': { on: 'compiles', changesText: false, changesWarnings: false },
};

/** What a trial must show for a placeholder with no effect, which stays in the text as written. */
const AS_WRITTEN: Partial<Outcome> = { on: 'compiles', changesWarnings: false };

/** What a trial must show where the compile stops with the setting off. */
const STOPS_OFF: Partial<Outcome> = { off: 'stops', on: 'compiles', warnsOn: false };

/** What the trial of a setting must show, by the state of the setting. */
export function expectedOutcome({ state }: SettingEntry, trial: Trial): Partial<Outcome> {
  if (trial.stopsOff) {
    return STOPS_OFF;
  }
  return {
    off: 'compiles',
    warnsOff: false,
    keepsAsWritten: true,
    ...(trial.asWritten ? AS_WRITTEN : EXPECTED[state.is]),
  };
}
