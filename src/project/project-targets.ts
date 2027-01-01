/** The project's writing targets and its recent writing history, as its `.scrivx` file holds them. */
import {
  attribute,
  child,
  element,
  integer,
  string,
  text,
  textChild,
  yesNo,
} from '../xml/xml-codec.ts';

/** The draft's target: a count to reach, and an optional deadline. */
export interface DraftTarget {
  /** What the target counts: `Words`, `Characters` or another of Scrivener's choices. */
  type: string;
  /** Whether only items included in the compile count. */
  countIncludedOnly: boolean;
  /** Whether only the compile's chosen group counts, not the whole Draft. */
  currentCompileGroupOnly: boolean;
  /** The deadline, as Scrivener stamps a date. */
  deadline: string;
  /** Whether the deadline is off. */
  ignoreDeadline: boolean;
  /** The count to reach. */
  count: number;
}

/** The target for one writing session, and when a session starts again. */
export interface SessionTarget {
  /** What the target counts: `Words`, `Characters` or another of Scrivener's choices. */
  type: string;
  /** Whether only text written in the Draft counts, not anywhere in the project. */
  countDraftOnly: boolean;
  /** Whether the session's count can drop below zero. */
  allowNegatives: boolean;
  /** When the session's count next starts again, as Scrivener stamps a date. */
  nextResetDate: string;
  /** When the count starts again: at a set time, as the project closes, the next day, or never. */
  resetType: string;
  /** The time of day the count starts again, for a reset at a set time. */
  resetTime: string;
  /** Whether Scrivener works out the target from the draft's deadline. */
  determinedFromDeadline: boolean;
  /** The days of the week that count as writing days, for a target from the deadline. */
  writingDays: string;
  /** Whether the deadline's own day counts as a writing day. */
  canWriteOnDeadlineDate: boolean;
  /** The count to reach. */
  count: number;
}

/** The counts of the last session. */
export interface PreviousSession {
  /** The words written. */
  words: number;
  /** The characters written. */
  characters: number;
  /** When it was, as Scrivener stamps a date. */
  date: string;
}

/** The project's writing targets: the draft's, the session's, and the last session's counts. */
export interface ProjectTargets {
  /** Whether Scrivener notifies when the writer reaches or loses a target. */
  notify: boolean;
  /** The draft's target. */
  draft: DraftTarget;
  /** The session's target. */
  session: SessionTarget;
  /** The last session's counts. */
  previousSession: PreviousSession;
}

/** The day's counts, for the writing history. */
export interface RecentWritingHistory {
  /** The day, as Scrivener stamps a date. */
  date: string;
  /** The words written in the Draft. */
  draftWordCount: number;
  /** The characters written in the Draft. */
  draftCharCount: number;
  /** The words written elsewhere in the project. */
  otherWordCount: number;
  /** The characters written elsewhere in the project. */
  otherCharCount: number;
}

/**
 * What a person chose of the session's target: without the date that Scrivener next starts the
 * count again on, and without the count, where Scrivener works it out from the draft's deadline.
 */
export function chosenSession({ nextResetDate: _date, count, ...session }: SessionTarget) {
  return session.determinedFromDeadline ? session : { ...session, count };
}

/** What a person chose of the targets, without what Scrivener records of the sessions. */
export const chosenTargets = ({ notify, draft, session }: ProjectTargets) => ({
  notify,
  draft,
  session: chosenSession(session),
});

/** `targets` with what Scrivener records of the sessions as `held` has it. */
export const withRecordsOf = (held: ProjectTargets, targets: ProjectTargets): ProjectTargets => ({
  ...targets,
  session: { ...targets.session, nextResetDate: held.session.nextResetDate },
  previousSession: held.previousSession,
});

/** Reads and writes the project's targets. */
export const projectTargets = element<ProjectTargets>('ProjectTargets', {
  notify: attribute('Notify', yesNo),
  draft: child(
    element<DraftTarget>('DraftTarget', {
      type: attribute('Type', string),
      countIncludedOnly: attribute('CountIncludedOnly', yesNo),
      currentCompileGroupOnly: attribute('CurrentCompileGroupOnly', yesNo),
      deadline: attribute('Deadline', string),
      ignoreDeadline: attribute('IgnoreDeadline', yesNo),
      count: text(integer),
    }),
  ),
  session: child(
    element<SessionTarget>('SessionTarget', {
      type: attribute('Type', string),
      countDraftOnly: attribute('CountDraftOnly', yesNo),
      allowNegatives: attribute('AllowNegatives', yesNo),
      nextResetDate: attribute('NextResetDate', string),
      resetType: attribute('ResetType', string),
      resetTime: attribute('ResetTime', string),
      determinedFromDeadline: attribute('DeterminedFromDeadline', yesNo),
      writingDays: attribute('WritingDays', string),
      canWriteOnDeadlineDate: attribute('CanWriteOnDeadlineDate', yesNo),
      count: text(integer),
    }),
  ),
  previousSession: child(
    element<PreviousSession>('PreviousSession', {
      words: attribute('Words', integer),
      characters: attribute('Characters', integer),
      date: attribute('Date', string),
    }),
  ),
});

/** Reads and writes the day's counts. */
export const writingHistory = element<RecentWritingHistory>('RecentWritingHistory', {
  date: attribute('Date', string),
  draftWordCount: textChild('DraftWordCount', integer),
  draftCharCount: textChild('DraftCharCount', integer),
  otherWordCount: textChild('OtherWordCount', integer),
  otherCharCount: textChild('OtherCharCount', integer),
});
