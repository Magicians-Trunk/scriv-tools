/** The fixes that a person picks by their IDs, and what stops an ID that fixes nothing. */
import { listed } from './copy-choice.ts';
import type { ChangeFix, FixChoice } from './fix-choice.ts';
import type { PicksFix } from './settled-fixes.ts';

/** Why the IDs that a person gives can't all be made. */
export type FixPickProblem =
  | {
      /** Two of the IDs are fixes of one change. */
      kind: 'two-fixes';
      /** The fixes that the IDs name, each with what it does. */
      fixes: Pick<ChangeFix, 'id' | 'words'>[];
      /** The change, as its question. */
      question: string;
    }
  | {
      /** Another given fix rules this one out. */
      kind: 'ruled-out';
      /** The ID of the fix that is ruled out. */
      id: string;
      /** What the fix does, in words. */
      words: string;
      /** The change of the fix, as its question. */
      question: string;
      /** The other fix, with its change. */
      by: {
        /** The ID of the other fix. */
        id: string;
        /** What the other fix does, in words. */
        words: string;
        /** The change of the other fix, as its question. */
        question: string;
      };
      /** Whether the fix can be made with no other left out than that one. */
      isByOne: boolean;
    }
  | {
      /** No change of the files has these fixes, or has them now. */
      kind: 'unknown';
      /** The IDs that fix nothing. */
      ids: string[];
    }
  | {
      /** Two new files are both given as one file that went. */
      kind: 'same-file';
      /** The paths of the two new files. */
      files: [string, string];
      /** The path of the file that went. */
      went: string;
    };

/** What a fix that others rule out says: the one that does, with the change of each, or that the others do. */
export const ruledOutText = ({
  id,
  words,
  question,
  by,
  isByOne,
}: Extract<FixPickProblem, { kind: 'ruled-out' }>): string =>
  isByOne
    ? `The fixes ${id} and ${by.id} exclude each other. Leave out one of them. The change of ${id}: ${question} The fix: ${words} The change of ${by.id}: ${by.question} The fix: ${by.words}`
    : `The other picked fixes rule out the fix ${id}. Leave out one of them. The change: ${question} The fix: ${words}`;

/** What a problem says to a person who picked the fixes. */
function problemText(problem: FixPickProblem): string {
  switch (problem.kind) {
    case 'two-fixes':
      return `One change has more than one picked fix: ${listed(
        problem.fixes.map(({ id }) => id),
        'and',
      )}. Pick one. The change: ${problem.question}`;
    case 'ruled-out':
      return ruledOutText(problem);
    case 'unknown':
      return `No change of the files has the fix ${listed(problem.ids, 'or')}. The change is gone, or its file or the project's text differs now.`;
    default:
      return `The picked fixes say of both ${problem.files.join(' and ')} that it is ${problem.went}. Each file that went is one new file at most.`;
  }
}

/** A stop on picked fixes that can't all be made. Nothing is written. */
export class FixPickError extends Error {
  /** Which IDs stopped the run, and why, for a caller that shows its own words. */
  readonly problem: FixPickProblem;

  constructor(problem: FixPickProblem) {
    super(problemText(problem));
    this.problem = problem;
  }
}

/** The fixes of one run. */
export interface FixPicks {
  /** Gives the fix of a choice that the IDs name, or none. It asks nothing. */
  given: (choice: FixChoice) => ChangeFix | undefined;
  /** Gives the fix of a choice that the IDs name, or else the one that the person picks. */
  pick: PicksFix;
  /** The IDs that named a fix of the choices so far, in the order that they were given. */
  used: () => string[];
  /** The IDs that named no fix of them. */
  unused: () => string[];
  /** The picks of some of the IDs alone, for a trial. It asks nothing. */
  only: (isPicked: (id: string) => boolean) => FixPicks;
}

/**
 * The fixes that a person picks: those of the IDs, in any order, and else what `ask` gives. A run of the
 * uncompile takes new picks.
 *
 * @param ids - The ID of each picked fix.
 * @param ask - Gives the fix of a choice that no ID names. By default, none, so the change waits.
 */
export function pickedFixes(
  ids: ReadonlySet<string> = new Set(),
  ask: PicksFix = async () => undefined,
): FixPicks {
  const used = new Set<string>();
  const given = (choice: FixChoice) => {
    const named = choice.fixes.filter(({ id }) => ids.has(id));
    if (named.length > 1) {
      const { question } = choice;
      const fixes = named.map(({ id, words }) => ({ id, words }));
      throw new FixPickError({ kind: 'two-fixes', fixes, question });
    }
    const [fix] = named;
    if (fix !== undefined) {
      used.add(fix.id);
    }
    return fix;
  };
  return {
    given,
    pick: async (choice) => given(choice) ?? (await ask(choice)),
    used: () => [...ids].filter((id) => used.has(id)),
    unused: () => [...ids].filter((id) => !used.has(id)),
    only: (isPicked) => pickedFixes(new Set([...ids].filter(isPicked))),
  };
}
