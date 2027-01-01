/**
 * The trial of the places that a new heading can take. The compile can write the heading alike from
 * each, and still compile to other text than the file holds, so each is tried first. The change set
 * offers those that the compile bears out. Where one alone does, nothing is left to ask.
 */
import { emptySet } from './change-set.ts';
import type { ChangeSet, UncompiledChange } from './change-set.ts';
import { markdownHeadings } from './heading-anchors.ts';
import { documentName } from './heading-rules.ts';
import type {
  FileHeadings,
  HeadingAnswer,
  PlaceChoice,
  RuledOut,
  UnsureHeading,
} from './heading-rules.ts';
import type { NoMapBack } from './no-map-back.ts';

/** What a trial says of the headings of the file. */
type Trial = Pick<FileHeadings, 'answers' | 'trial'>;

/** Puts the changes of one file into a change set, with what a trial says. */
export type TriesFile = (set: ChangeSet, more: Trial) => Promise<void>;

/** The reasons that another answer settles, so that a trial with one of them is not over. */
const OPEN_REASONS: ReadonlySet<NoMapBack['reason']> = new Set([
  'several-styles',
  'several-places',
  'binder-move',
  'title-case',
  'unsure-link',
  'maybe-moved',
  'comment-places',
  'tool-words',
  'tool-words-half',
  'words-half',
  'paragraph-half',
  'footnote-half',
]);

/** Where a change is in the file now, and where its block was. */
const placeOf = ({ was, at, now }: UncompiledChange) => JSON.stringify([was, at, now]);

/** The changes of a file's part of a change set. */
const changesIn = ({ files }: ChangeSet, file: string) =>
  files.find((each) => each.file === file)!.changes;

/** Why the changes at some places stay out in a trial, where no other answer can bring them in. */
function refusal(
  trial: ChangeSet,
  file: string,
  places: ReadonlySet<string>,
): NoMapBack[] | undefined {
  return changesIn(trial, file)
    .filter((change) => places.has(placeOf(change)))
    .map(({ noMapBack }) => noMapBack)
    .find((why) => why !== undefined && !why.some(({ reason }) => OPEN_REASONS.has(reason)));
}

/**
 * The changes that wait for the place of a heading: its own, and those of the text under it, up to
 * the next heading that waits. They have the heading's reason.
 */
function waitingFor(
  set: ChangeSet,
  file: string,
  start: number,
  starts: readonly number[],
): UncompiledChange[] {
  const end = Math.min(...starts.filter((each) => each > start));
  const under = changesIn(set, file).filter(
    ({ now }) => now !== undefined && now.start >= start && now.start < end,
  );
  const why = JSON.stringify(under[0]!.noMapBack);
  return under.filter(({ noMapBack }) => JSON.stringify(noMapBack) === why);
}

/**
 * The heading with those of its places whose trial compiles to the file. Each other heading that
 * waits goes beside it in the trial, or where it can, since it can wait for this one. Where the
 * file then compiles otherwise, the others wait.
 */
async function triedHeading(
  heading: UnsureHeading,
  tries: TriesFile,
  waiting: readonly UncompiledChange[],
): Promise<UnsureHeading[]> {
  if (!('places' in heading)) {
    return [heading];
  }
  const { file, nth, heading: words } = heading;
  const starts = new Set(waiting.map(placeOf));
  const kept: PlaceChoice[] = [];
  const refused: NoMapBack[][] = [];
  for (const place of heading.places) {
    const { into } = place;
    const whyOf = async (others: Pick<Trial, 'trial'>) => {
      const trial = emptySet();
      await tries(trial, { answers: [{ file, heading: words, nth, into }], ...others });
      return refusal(trial, file, starts);
    };
    const why = (await whyOf({ trial: into })) && (await whyOf({}));
    if (why === undefined) {
      kept.push(place);
    } else {
      refused.push(why);
    }
  }
  if (kept.length > 0) {
    return [{ ...heading, places: kept }];
  }
  for (const change of waiting) {
    change.noMapBack = refused[0]!;
  }
  return [];
}

/** The one place that is left of a heading, where it moves no item in the binder. */
function onlyPlace(heading: UnsureHeading): HeadingAnswer[] {
  const { file, heading: words, nth } = heading;
  const [only, ...others] = 'places' in heading ? heading.places : [];
  return only === undefined || others.length > 0 || only.moves.length > 0
    ? []
    : [{ file, heading: words, nth, into: only.into }];
}

/** The headings, whose places rule out only places that are left of the headings before them. */
function withRuledOut(headings: readonly UnsureHeading[]): UnsureHeading[] {
  const isLeft = ({ heading, place }: RuledOut) =>
    headings.some(
      (each) =>
        'places' in each &&
        documentName(each) === documentName(heading) &&
        each.places.some(({ into }) => into === place.into),
    );
  return headings.map((each) =>
    'places' in each
      ? {
          ...each,
          places: each.places.map(({ ruledOut = [], ...place }) => {
            const left = ruledOut.filter(isLeft);
            return left.length === 0 ? place : { ...place, ruledOut: left };
          }),
        }
      : each,
  );
}

/**
 * Leaves in a change set only the places of one file's new headings that compile to it. Where none
 * does, the changes of the heading say why.
 *
 * @param set - The change set, with the file's changes in it.
 * @param file - The file, by its path now.
 * @param markdown - The file's text, where its headings are.
 * @param tries - Puts the file's changes into a new change set, with one more answer.
 * @returns The answers that the compile alone gives: the one place that is left.
 */
async function keepBorneOut(
  set: ChangeSet,
  file: string,
  markdown: string,
  tries: TriesFile,
): Promise<HeadingAnswer[]> {
  const others = set.unsureHeadings.filter((unsure) => unsure.file !== file);
  const waiting = set.unsureHeadings.filter((unsure) => unsure.file === file);
  const starts = waiting.map((unsure) => startOf(markdown, unsure));
  const headings: UnsureHeading[] = [];
  for (const [at, unsure] of waiting.entries()) {
    headings.push(
      ...(await triedHeading(unsure, tries, waitingFor(set, file, starts[at]!, starts))),
    );
  }
  set.unsureHeadings = [...others, ...withRuledOut(headings)];
  return headings.flatMap(onlyPlace);
}

/** Where a heading starts in its file: that of the headings with its words, by its turn. */
const startOf = (markdown: string, { heading, nth }: UnsureHeading): number =>
  markdownHeadings(markdown, true).filter(
    ({ start, end }) => markdown.slice(start, end) === heading,
  )[nth]!.start;

/** A change set with lists of its own, so that a run into the first one can be taken back. */
const heldSet = (set: ChangeSet): ChangeSet => ({
  ...set,
  files: [...set.files],
  items: [...set.items],
  documents: [...set.documents],
  ties: [...set.ties],
  sections: [...set.sections],
  unsureMoves: [...set.unsureMoves],
  unsureWords: [...set.unsureWords],
  unsureLinks: [...set.unsureLinks],
  unsureHeadings: [...set.unsureHeadings],
});

/**
 * Puts the changes of one file into a change set, with only the fixes that compile to the file. It
 * runs again with each fix that is the only one left, until none is.
 *
 * @param set - The change set.
 * @param file - The file, by its path now.
 * @param markdown - The file's text, where its headings are.
 * @param tries - Puts the file's changes into a change set, with what more is known.
 */
export async function settledFile(
  set: ChangeSet,
  file: string,
  markdown: string,
  tries: TriesFile,
): Promise<void> {
  const before = heldSet(set);
  let known: readonly HeadingAnswer[] = [];
  for (;;) {
    const own = known;
    await tries(set, { answers: own });
    const answers = await keepBorneOut(set, file, markdown, (into, { answers: more, trial }) =>
      tries(into, { answers: [...own, ...more], trial }),
    );
    if (answers.length === 0) {
      return;
    }
    known = [...own, ...answers];
    Object.assign(set, heldSet(before));
  }
}
