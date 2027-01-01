/**
 * What holds the changes of a compiled file together for a person who chooses among them: what the file
 * does as a whole, and the changes that go in, or stay out, only together.
 */
import { reasonText } from '../compile/reason-text.ts';
import type { LookChanges, NamedChange } from './changed-files.ts';
import { filePlaces } from './file-places.ts';
import { fileKey } from './left-changes.ts';

/** What a file does as a whole: it moved, it is new, or it went. */
export interface WholeFileChange {
  /** Names it, as the key of a change does. */
  key: string;
  /** Whether it can come into the project. */
  comesIn: boolean;
  /** Why it can't, in words. */
  why?: string;
  /** The text of a file that went, as the last commit's compile wrote it. */
  before?: string;
  /** The text of a new file. */
  after?: string;
}

/** Changes of one file that go in, or stay out, only together. */
export interface ChangesTogether {
  /** The key of each of the changes, as `ShownChange` has it. */
  keys: string[];
  /** Why, in words. */
  why: string;
}

/** Why some changes of a file can't part, in words. */
const SHARED_LINES = 'These changes share lines of the file, so they come in or stay out together.';

const PLACES_UNSURE =
  'The place of a change in the lines of this file is not sure. All its changes come in or stay out together.';

const TOOL_WROTE =
  'A tool after the compile wrote this file too, so the place of a change is not sure. All its changes come in or stay out together.';

/** A line that says why a new file can't come in. */
export const cannotComeIn = (file: string, why: string): string => `${file} cannot come in: ${why}`;

/** Why each new file that can't come in stays out, by its path. */
export function whyFilesStay({ set, leftFiles }: Pick<LookChanges, 'set' | 'leftFiles'>) {
  const why = new Map(leftFiles.map(({ file, problems }) => [file, problems]));
  for (const { file, noMapBack = [], unsureLinks = [] } of set.newFiles) {
    const links = unsureLinks.map((link) => ({ reason: 'unsure-link' as const, ...link }));
    const reasons = [...links, ...noMapBack].map(reasonText);
    if (reasons.length > 0) {
      why.set(file, reasons);
    }
  }
  return why;
}

/** What each file that moved, came or went does as a whole, by its path. */
export async function wholeChanges(found: LookChanges) {
  const { from, report } = found;
  const { output } = from.given;
  const { base, read } = from.input;
  const whole = new Map<string, WholeFileChange>();
  const put = (
    file: string,
    reasons: readonly string[] = [],
    text: Pick<WholeFileChange, 'before' | 'after'> = {},
  ) => {
    const comesIn = reasons.length === 0;
    const why = comesIn ? {} : { why: reasons.join(' ') };
    whole.set(file, { key: fileKey(output, file), comesIn, ...why, ...text });
  };
  for (const { file, items, reasons = [] } of report.moved) {
    put(file, [...reasons, ...items.flatMap((item) => item.reasons ?? [])]);
  }
  const stays = whyFilesStay(found);
  for (const { file } of report.newFiles) {
    put(file, stays.get(file), { after: (await read(file))! });
  }
  for (const { file, reasons } of report.gone) {
    const before = base?.(file) ?? from.models.written.get(file)!;
    put(file, reasons, { before });
  }
  return whole;
}

/** The changes of a file that share lines of it, or all of them where their places are not sure. */
export async function togetherIn(
  found: LookChanges,
  file: string,
  named: readonly NamedChange[],
): Promise<ChangesTogether[]> {
  if (named.length < 2) {
    return [];
  }
  const { stretches, byTool = false } = await filePlaces(found, file, named);
  if (stretches === undefined) {
    return [{ keys: named.map(({ key }) => key), why: byTool ? TOOL_WROTE : PLACES_UNSURE }];
  }
  return stretches
    .filter(({ keys }) => keys.length > 1)
    .map(({ keys }) => ({ keys, why: SHARED_LINES }));
}
