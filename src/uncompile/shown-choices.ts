/** What a look leaves to the person to decide, each choice with the changes that wait for it. */
import { changesAbout, ownersOf } from '../compile/asked-now.ts';
import type { ChangeSet, UncompiledChange } from '../compile/change-set.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type {
  ChangeFix,
  ChangeInFile,
  FixAnswer,
  FixChoice,
  OfferedChoice,
} from '../compile/fix-choice.ts';
import type { HeadingKey } from '../compile/heading-rules.ts';
import type { NoMapBack } from '../compile/no-map-back.ts';
import { sameLink } from '../compile/page-links.ts';
import { sameText } from '../markdown/style-fits.ts';
import type { NamedChange } from './changed-files.ts';
import { inOne, meet } from './setting-choices.ts';
import type { WaitingChanges } from './uncompile-changes.ts';

/** A choice of a look, for a screen. */
export interface ShownChoice extends Omit<FixChoice, 'fixes'> {
  /** The fixes to pick one of, each in words. */
  fixes: Omit<ChangeFix, 'answer'>[];
  /**
   * The key of each change that it is about, in every file: those that wait for it, or that its fix
   * brought in. None where it is about no one change, or where the change is gone.
   */
  keys: string[];
  /** The ID of the picked fix, where one is. */
  answer?: string;
}

/** Whether a reason why a change stays out is the one that an answer settles. */
function settles({ ties, unsureComments }: ChangeSet, answer: FixAnswer) {
  return (why: NoMapBack): boolean => {
    switch (why.reason) {
      case 'maybe-moved':
        return (
          answer.says === 'two-changes' &&
          why.was === answer.move.was &&
          why.now === answer.move.now
        );
      case 'tool-words':
        return (
          answer.says === 'file-words' &&
          why.tool === answer.words.tool &&
          why.now === answer.words.now
        );
      case 'unsure-link':
        return answer.says === 'link' && sameLink(why, answer.link);
      case 'several-styles':
        return answer.says === 'style' && sameText(why, answer.style);
      case 'section-gone':
        return answer.says === 'section' && why.item === answer.section.item;
      case 'renamed-or-new':
        return (
          answer.says === 'tie' &&
          why.tie !== undefined &&
          ties[why.tie]!.rename.item === answer.item
        );
      case 'comment-places':
        return (
          answer.says === 'comment-place' &&
          unsureComments.some(
            ({ id, text, words }) =>
              id === answer.comment.id && text === why.comment && words === why.words,
          )
        );
      default:
        return false;
    }
  };
}

/** Whether a change waits for what the person says of a new heading. */
const isOfHeading = ({ reason }: NoMapBack) =>
  reason === 'several-places' || reason === 'title-case';

/** The changes of a new heading that waits: the heading, and what follows it up to the next one. */
function ofHeading(set: ChangeSet, { file, heading, nth }: HeadingKey): UncompiledChange[] {
  const text = set.now.texts.get(file)!;
  const waiting = changesAbout(set, file, isOfHeading);
  const headings = set.unsureHeadings.filter((each) => each.file === file);
  const isHeading = ({ now }: UncompiledChange, markdown: string) =>
    now !== undefined && text.slice(now.start, now.end).trimEnd() === markdown;
  const alike = waiting.flatMap((change, at) => (isHeading(change, heading) ? [at] : []));
  const start = alike[nth]!;
  const isNext = (change: UncompiledChange) =>
    headings.some((each) => isHeading(change, each.heading));
  const next = waiting.findIndex((change, at) => at > start && isNext(change));
  return waiting.slice(start, next === -1 ? undefined : next);
}

/** The text of a file that a change put there. */
const textOf = (set: ChangeSet, { file, change: { now } }: ChangeInFile) =>
  now && set.now.texts.get(file)!.slice(now.start, now.end);

/** Whether a change of a file, whose text there is `text`, has the place that an answer is about. */
function hasPlace(
  set: ChangeSet,
  own: string,
  answer: FixAnswer,
  change: ChangeInFile,
  text: string,
) {
  if (answer.says === 'two-changes') {
    return change.file === own && text === answer.move.now;
  }
  const comment = set.unsureComments.find(
    ({ file, id }) => answer.says === 'comment-place' && file === own && id === answer.comment.id,
  );
  return (
    comment !== undefined &&
    ownersOf([change.change]).some((id) => comment.holders.includes(id)) &&
    comment.places.some(({ words }) => text.includes(words))
  );
}

/**
 * The changes that put the paragraph of a possible move, or the words of a comment, in a file. Such a
 * change can stay out for another reason first, and then it does not name the move or the comment.
 */
const arrivalsOf = (set: ChangeSet, { file: own, fixes }: FixChoice): readonly ChangeInFile[] =>
  set.files
    .flatMap(({ file, changes }) => changes.map((change) => ({ file, change })))
    .filter((each) => {
      const text = textOf(set, each)?.trimEnd();
      return (
        text !== undefined && fixes.some(({ answer }) => hasPlace(set, own, answer, each, text))
      );
    });

/** The changes that waited for a choice as the uncompile came to it. */
function waitingFor({ choice, set, brings }: OfferedChoice): readonly ChangeInFile[] {
  if (brings !== undefined || set === undefined) {
    return brings ?? [];
  }
  // A paragraph that may have moved, and the words of a comment, can wait in another file.
  const filesOf = ({ says }: FixAnswer) =>
    says === 'two-changes' || says === 'comment-place'
      ? set.files.map(({ file }) => file)
      : [choice.file];
  const waiting = choice.fixes.flatMap(({ answer }) =>
    filesOf(answer).flatMap((file) => {
      const changes =
        answer.says === 'heading'
          ? ofHeading(set, answer.heading)
          : changesAbout(set, file, settles(set, answer));
      return changes.map((change) => [change, { file, change }] as const);
    }),
  );
  return waiting.length > 0 ? [...new Map(waiting).values()] : arrivalsOf(set, choice);
}

/** The lines of a file's text that a change put there. */
function linesOf(text: string, { start, end }: BlockPlace): BlockPlace {
  const before = text.slice(0, start).split('\n').length;
  return { start: before, end: before + text.slice(start, end).trimEnd().split('\n').length };
}

/**
 * Whether a change of one set is a block of another set. A fix leaves the files as they are, so the
 * text stands at the same place. A setting can give the footnotes other names, which leaves the lines.
 */
function isBlock(one: ChangeSet, was: ChangeInFile, set: ChangeSet, block: UncompiledChange) {
  const { now } = was.change;
  if (now === undefined) {
    return block.now === undefined && inOne(was.change, block) && isSameLoss(was.change, block);
  }
  const [text, other] = [one, set].map((each) => each.now.texts.get(was.file)!);
  return (
    block.now !== undefined &&
    (text === other ? meet(now, block.now) : meet(linesOf(text!, now), linesOf(other!, block.now)))
  );
}

/** Whether two changes took the same text away. */
const isSameLoss = (one: UncompiledChange, other: UncompiledChange) =>
  one.was !== undefined && other.was !== undefined && meet(one.was, other.was);

/** The keys of the changes that a choice is about. */
function keysOf(offered: OfferedChoice, set: ChangeSet, changes: readonly NamedChange[]): string[] {
  const waited = waitingFor(offered);
  return changes
    .filter(({ change: { file }, blocks }) =>
      waited.some(
        (was) =>
          was.file === file && blocks.some((block) => isBlock(offered.set!, was, set, block)),
      ),
    )
    .map(({ key }) => key);
}

/**
 * The files with a change that a picked fix settled. A setting can leave a file with no change, though
 * it differs from the last commit's compile until the setting is in the project.
 */
export const settledFiles = (
  { offered }: Pick<WaitingChanges, 'offered'>,
  picked: ReadonlySet<string> = new Set(),
): string[] =>
  offered
    .filter(({ choice }) => choice.fixes.some(({ id }) => picked.has(id)))
    .flatMap((each) => waitingFor(each).map(({ file }) => file));

/** The ID of the picked fix of a choice, where one is. */
const answerIn = ({ choice: { fixes } }: OfferedChoice, picked?: ReadonlySet<string>) =>
  fixes.find(({ id }) => picked?.has(id))?.id;

/** The choices that wait and those with a picked fix, in the order that they came up. */
export function shownChoices(
  {
    set,
    open,
    offered,
    picked,
  }: Pick<WaitingChanges, 'set' | 'open' | 'offered'> & {
    picked?: ReadonlySet<string>;
  },
  changes: readonly NamedChange[],
): ShownChoice[] {
  // Each run can offer other fixes of a choice. The first with the picked one counts, or else the first.
  return [...Map.groupBy(offered, ({ choice }) => choice.id)].flatMap(([id, offers]) => {
    const each = offers.find((offer) => answerIn(offer, picked)) ?? offers[0]!;
    const answer = answerIn(each, picked);
    const choice = answer === undefined ? open.find((waits) => waits.id === id) : each.choice;
    if (choice === undefined) {
      return [];
    }
    return [
      {
        ...choice,
        fixes: choice.fixes.map(({ answer: _answer, ...fix }) => fix),
        keys: keysOf(each, set, changes),
        ...(answer === undefined ? {} : { answer }),
      },
    ];
  });
}

/**
 * The choices of each file that a screen shows. One stands at the first file with a change that it is
 * about, or else at its own, or at the first of all.
 */
export function choicesAt(
  choices: readonly ShownChoice[],
  files: readonly string[],
  changes: readonly NamedChange[],
) {
  const fileOf = new Map(changes.map(({ key, change }) => [key, change.file]));
  return Map.groupBy(choices, ({ keys, file }) => {
    const about = new Set(keys.map((key) => fileOf.get(key)));
    const own = files.includes(file) ? file : files[0]!;
    return files.find((each) => about.has(each)) ?? own;
  });
}
