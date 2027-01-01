/**
 * The runs of the uncompile until no picked fix is left to take in. Each picked fix can bring
 * another choice, so the uncompile runs again after it.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { TieFix } from './apply-change-set.ts';
import type { ChangeSet } from './change-set.ts';
import { choiceStages } from './fix-choices.ts';
import type { ChangeFix, FixAnswer, FixChoice, OfferedChoice } from './fix-choice.ts';
import type { ChoiceStage } from './fix-choices.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** What the picked fixes say of what the files alone can't tell. */
export type Settled = Required<
  Pick<
    UncompileInput,
    | 'twoChanges'
    | 'takeWords'
    | 'linkAnswers'
    | 'headingAnswers'
    | 'sectionAnswers'
    | 'styleAnswers'
    | 'linksTakenOut'
    | 'linkPlaces'
    | 'commentAnswers'
    | 'tieAnswers'
    | 'leftTies'
  >
>;

/** Gives the fix that the person picks of a choice, or none, which leaves the change out. */
export type PicksFix = (choice: FixChoice) => Promise<ChangeFix | undefined>;

/** A change set with the picked fixes in it. */
export interface SettledSet {
  /** The changes that come in, and those that stay out. */
  set: ChangeSet;
  /** The picked fix of each tie, by its place in the change set's ties. */
  fixes: Map<number, TieFix>;
  /** What each picked fix says. */
  answers: readonly FixAnswer[];
  /** What the picked fixes said, for one more run on the same files. */
  settled: Settled;
  /** The choices that wait, since no fix of them is picked. */
  open: FixChoice[];
  /** Each choice that a run came to, also one that a picked fix then ruled out. */
  offered: OfferedChoice[];
}

/** The answers of one kind. */
const saying = <Says extends FixAnswer['says']>(answers: readonly FixAnswer[], says: Says) =>
  answers.filter((each): each is Extract<FixAnswer, { says: Says }> => each.says === says);

/** What the answers say, as the uncompile takes them. */
const settledBy = (answers: readonly FixAnswer[], leftTies: readonly string[] = []): Settled => ({
  twoChanges: saying(answers, 'two-changes').map(({ move }) => move),
  takeWords: saying(answers, 'file-words').map(({ words }) => words),
  linkAnswers: saying(answers, 'link').map(({ link }) => link),
  headingAnswers: saying(answers, 'heading').map(({ heading }) => heading),
  sectionAnswers: saying(answers, 'section').map(({ section }) => section),
  styleAnswers: saying(answers, 'style').map(({ style }) => style),
  linksTakenOut: new Set(saying(answers, 'link-out').map(({ number }) => number)),
  linkPlaces: new Map(saying(answers, 'link-place').map(({ number, place }) => [number, place])),
  commentAnswers: saying(answers, 'comment-place').map(({ comment }) => comment),
  tieAnswers: saying(answers, 'tie').map(({ item, fix }) => ({ item, fix })),
  leftTies,
});

/** The picked fix of each tie, by its place, where a later run can leave a tie out. */
export function tieFixes({ ties }: ChangeSet, answers: readonly FixAnswer[]): Map<number, TieFix> {
  const byItem = new Map(saying(answers, 'tie').map(({ item, fix }) => [item, fix]));
  return new Map(
    ties.flatMap(({ rename }, at) => {
      const fix = byItem.get(rename.item);
      return fix === undefined ? [] : [[at, fix]];
    }),
  );
}

/** The fixes that the person picks in the first stage with one, of the choices not `seen` before. */
async function pickedIn(
  stages: readonly ChoiceStage[],
  seen: Set<string>,
  pick: PicksFix,
): Promise<FixAnswer[]> {
  for (const { choices, isOneByOne } of stages) {
    const answers: FixAnswer[] = [];
    for (const choice of choices.filter(({ id }) => !seen.has(id))) {
      seen.add(choice.id);
      const fix = await pick(choice);
      if (fix !== undefined) {
        answers.push(fix.answer);
        if (isOneByOne) {
          break;
        }
      }
    }
    if (answers.length > 0) {
      return answers;
    }
  }
  return [];
}

/**
 * The change set once the person has picked a fix of each choice, or none. Each choice comes once.
 * The changes that go with a tie that has no fix stay out too.
 *
 * @param run - Runs the uncompile with what the picked fixes say so far.
 * @param binder - The binder of the project now.
 * @param output - The path that the compile writes to.
 * @param pick - Gives the fix of a choice.
 */
export async function settledSet(
  run: (settled: Settled) => Promise<ChangeSet>,
  binder: BinderItem[],
  output: string,
  pick: PicksFix,
): Promise<SettledSet> {
  const answers: FixAnswer[] = [];
  const seen = new Set<string>();
  // A later run can offer fewer fixes of a choice, so each run's stay.
  const offered: OfferedChoice[] = [];
  let leftTies: string[] = [];
  for (;;) {
    const settled = settledBy(answers, leftTies);
    const set = await run(settled);
    const stages = choiceStages(set, binder, output);
    const choices = stages.flatMap((stage) => stage.choices);
    offered.push(...choices.map((choice) => ({ choice, set })));
    const more = await pickedIn(stages, seen, pick);
    answers.push(...more);
    // A picked tie can show other places for a comment, so the uncompile runs again after it too.
    if (more.length > 0) {
      continue;
    }
    const fixes = tieFixes(set, answers);
    const left = set.ties.flatMap(({ rename }, at) => (fixes.has(at) ? [] : [rename.item]));
    // What stays out with a tie can bring choices of its own, so the uncompile runs again without it.
    if (left.some((item) => !leftTies.includes(item))) {
      leftTies = [...new Set([...leftTies, ...left])];
      continue;
    }
    const open = choices.filter(
      ({ fixes: own }) => !own.some(({ answer }) => isIn(answer, answers)),
    );
    return { set, fixes, answers, settled, open, offered };
  }
}

/** Whether an answer is among those picked. A tie stays in the change set with its fix picked. */
const isIn = (answer: FixAnswer, picked: readonly FixAnswer[]) =>
  answer.says === 'tie' &&
  saying(picked, 'tie').some(({ item, fix }) => item === answer.item && fix === answer.fix);
