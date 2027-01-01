/** What the compiled files come to with the fixes that a person picked so far. It writes nothing. */
import type { FixKind } from '../compile/fix-choice.ts';
import { FixPickError, pickedFixes } from '../compile/fix-picks.ts';
import type { FixPickProblem } from '../compile/fix-picks.ts';
import { inRun } from '../markdown/run-reads.ts';
import { settingsAsked } from './change-choices.ts';
import type { ChangedFile } from './changed-files.ts';
import { apartRead, saidFiles } from './files-to-bring-back.ts';
import { HeldRuns } from './held-runs.ts';
import type { DriftLook, FolderDrift } from './folder-drift.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { settledChanges } from './uncompile-changes.ts';
import type { SettledChanges } from './uncompile-changes.ts';
import type { UncompileFiles } from './uncompile-models.ts';

/** A fix that a person picked, as a look gave it. */
export interface PickedFix {
  /** The ID of the fix, which stays the same while its change does. */
  id: string;
  /** What sort of fix it is. */
  kind: FixKind;
  /** The file of its choice. */
  file: string;
}

/** What a person asked of a look. */
export interface LookPicks {
  /** The fixes that they picked, in the order that they did. */
  picks?: readonly PickedFix[];
  /** The key of each change whose settings to try. Each trial compiles the project again. */
  of?: readonly string[];
}

/** A picked fix that is not made. */
export interface DroppedFix {
  /** The ID of the fix. */
  id: string;
  /** Which later pick excludes it, in words. None where its change is not the same any more. */
  why?: string;
}

/** The files with the picked fixes. */
export interface PickedLook {
  /** Each file that differs, with where its changes map once the fixes are made. */
  files: ChangedFile[];
  /** Each fix that is not made. */
  dropped: DroppedFix[];
}

/** The picks that a problem takes out, so that the others can be made. The later of two holds. */
export function outBy(problem: FixPickProblem, picks: readonly PickedFix[]): readonly PickedFix[] {
  switch (problem.kind) {
    case 'unknown':
      return picks.filter(({ id }) => problem.ids.includes(id));
    case 'two-fixes':
      return picks.filter(({ id }) => problem.fixes.some((fix) => fix.id === id)).slice(0, -1);
    case 'ruled-out':
      return picks.filter(({ id }) => id === problem.id || id === problem.by.id).slice(0, 1);
    default:
      return picks
        .filter(({ kind, file }) => kind === 'moved' && problem.files.includes(file))
        .slice(0, 1);
  }
}

/** Why a pick goes, in words, with the one that holds in its place. */
function whyOut({ problem, message }: FixPickError, { id }: PickedFix): string {
  if (problem.kind === 'two-fixes') {
    const went = problem.fixes.find((fix) => fix.id === id)!;
    const holds = problem.fixes.find((fix) => fix.id !== id)!;
    return `One change takes one fix, so the one picked later holds: ${holds.words} The one picked earlier went: ${went.words} The change: ${problem.question}`;
  }
  if (problem.kind !== 'ruled-out') {
    return `${message} The one picked later holds.`;
  }
  const { by } = problem;
  const [went, holds] = id === by.id ? [by, problem] : [problem, by];
  return `Two picked fixes exclude each other, so the one picked later holds: ${holds.words} Its change: ${holds.question} The one picked earlier went: ${went.words} Its change: ${went.question}`;
}

/** The changes with each pick that can be made. */
export async function changesWith(read: UncompileRead, picks: readonly PickedFix[]) {
  const dropped: DroppedFix[] = [];
  const runs = new HeldRuns();
  let left = picks;
  let found: SettledChanges | undefined;
  while (found === undefined) {
    try {
      const files = left.filter(({ kind }) => kind === 'setting').map(({ file }) => file);
      const ids = left.map(({ id }) => id);
      found = await settledChanges(read, pickedFixes(new Set(ids)), new Set(files), runs);
    } catch (error) {
      if (!(error instanceof FixPickError)) {
        throw error;
      }
      const out = outBy(error.problem, left);
      const isUnknown = error.problem.kind === 'unknown';
      dropped.push(
        ...out.map((pick) => ({
          id: pick.id,
          ...(isUnknown ? {} : { why: whyOut(error, pick) }),
        })),
      );
      left = left.filter((pick) => !out.includes(pick));
    }
  }
  return { found, dropped, picked: new Set(left.map(({ id }) => id)) };
}

/**
 * Lets what waits run, such as the message that stops the look, and then stops where the signal says so.
 * A look that has what it reads in memory would hold the thread until its end.
 */
async function turn(stop: AbortSignal) {
  const { port1, port2 } = new MessageChannel();
  await new Promise((resolve) => {
    port1.addEventListener('message', resolve, { once: true });
    port1.start();
    port2.postMessage(undefined);
  });
  port1.close();
  stop.throwIfAborted();
}

/** What an uncompile read, whose comparisons the signal stops. */
export const stoppingRead = (read: UncompileRead, stop: AbortSignal | undefined): UncompileRead =>
  stop === undefined ? read : { ...read, beforeRun: () => turn(stop) };

/**
 * What the files of a look come to with the fixes that a person picked, and with the settings that they
 * asked for. A pick whose change is not the same any more is let go.
 *
 * @param given - What the look read.
 * @param drift - What it found.
 * @param asked - What the person picked and asked.
 * @param look - A signal that stops it.
 * @throws The signal's reason, where it stops the look.
 * @example
 * ```ts
 * const drift = await folderDrift(given);
 * if (drift.state === 'compared') {
 *   const { files, dropped } = await pickedLook(given, drift, { picks });
 * }
 * ```
 */
export async function pickedLook(
  given: UncompileFiles,
  { changed, kept }: Extract<FolderDrift, { state: 'compared' }>,
  { picks = [], of = [] }: LookPicks,
  { stop }: Pick<DriftLook, 'stop'> = {},
): Promise<PickedLook> {
  if (picks.length === 0 && of.length === 0) {
    return { files: changed, dropped: [] };
  }
  return await inRun(async () => {
    const apart = [...(kept.found?.apart.keys() ?? [])];
    const read = stoppingRead(await apartRead(given, kept.last.compile, apart), stop);
    const { found, dropped, picked } = await changesWith(read, picks);
    const asked = await settingsAsked(found, of);
    const open = [...found.open, ...asked.map(({ choice }) => choice)];
    const offered = [...found.offered, ...asked];
    return { files: await saidFiles({ ...found, open, offered, picked }, read, apart), dropped };
  });
}
