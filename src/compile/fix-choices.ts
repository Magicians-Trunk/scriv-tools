/**
 * The choices that a change set leaves to the person, each with its fixes: a kind, an ID and words.
 * The command line and an editor show the same choices in the same words, and take an answer by the
 * ID of its fix. An ID stands for one fix of one change in one file.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { indexBinder } from '../project/project.ts';
import { sameText } from '../markdown/style-fits.ts';
import { changesAbout, ownersOf } from './asked-now.ts';
import { ofItem } from './compiled-changes.ts';
import type { ChangeSet, RenameTie, UnsureMove, UnsureWords } from './change-set.ts';
import { choiceOf, LEAVE_OUT, sealedChoice } from './fix-choice.ts';
import type { FixChoice, NewFix } from './fix-choice.ts';
import type { PlaceChoice, TitleCaseRule, UnsureHeading } from './heading-rules.ts';
import { commentPlaceChoice } from './comment-choice.ts';
import { linkOutChoice, linkPlaceChoice } from './link-choices.ts';
import type { NoMapBack } from './no-map-back.ts';
import { sameLink } from './page-links.ts';
import type { UnsureLink, UnsureLinkCause } from './page-links.ts';
import { toolNamed } from './reason-text.ts';
import { sectionChoice } from './section-choice.ts';

/** Whether two paragraphs are two changes, not one that moved. */
function moveChoice(output: string, move: UnsureMove): FixChoice {
  const { file, was, now } = move;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the paragraph "${was}" went from one place, and "${now}" came at another. The change at one of the two places cannot map back. Is this one paragraph that moved?`,
      leave: 'Yes, it is one move. Change neither place.',
    },
    { was, now },
    [
      {
        kind: 'two-changes',
        words: 'No, they are two changes. Make the one that maps back.',
        answer: { says: 'two-changes', move },
      },
    ],
  );
}

/** Whether words that a tool changed too count as the file has them. */
function wordsChoice(output: string, words: UnsureWords): FixChoice {
  const { file, tool, now } = words;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: ${toolNamed(words)} wrote "${tool}", and the file now has "${now}". Which words go into the project?`,
      leave: 'None. Leave the change out.',
    },
    { tool, now },
    [
      {
        kind: 'file-words',
        words: "The file's words, with what the tool wrote in them.",
        answer: { says: 'file-words', words },
      },
    ],
  );
}

/** How the question of a link says why its item can't be told. */
const LINK_CAUSES: Record<UnsureLinkCause, string> = {
  'several-items': 'which holds more than one item',
  'letter-case': "whose capitals differ from those of the item's address",
  'new-file': "where a new file stands since the item's file moved",
};

/**
 * Which item a link goes to. An item that the edit makes has no lasting ID, so its title names it.
 * The items whose links compile to the file are the fixes. Where there are none, each item is one,
 * and its words say what the compile writes.
 */
function linkChoice(output: string, unsure: UnsureLink): FixChoice {
  const { file, link, text, items, titles, writes, cause } = unsure;
  const fits = writes.includes(link);
  const offered = items.flatMap((item, at): NewFix[] =>
    fits && writes[at] !== link
      ? []
      : [
          {
            kind: 'link-item',
            words: `"${titles[at]!}" [${item}].${fits ? '' : ` The compile then writes ${writes[at]!}.`}`,
            answer: { says: 'link', link: { file, link, text, item } },
            of: item,
          },
        ],
  );
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the link "${text}" goes to ${link}, ${LINK_CAUSES[cause]}. Which item does it go to?`,
      leave: LEAVE_OUT,
    },
    { link, text },
    [
      ...offered,
      {
        kind: 'link-as-written',
        words: 'None. Keep the link as written.',
        answer: { says: 'link', link: { file, link, text } },
      },
    ],
  );
}

/** Which it is of the choices of a file about the same words, where there are more. */
function whichOf(kind: 'text' | 'heading', same: readonly unknown[], one: unknown): string {
  return same.length === 1
    ? ''
    : ` (${kind} ${same.indexOf(one) + 1} of ${same.length} with these words)`;
}

type SeveralStyles = Extract<NoMapBack, { reason: 'several-styles' }>;

/** Which style a text takes that several fit. `which` tells it from those with the same words. */
function styleChoice(
  output: string,
  file: string,
  which: string,
  { in: owner, words, nth, more, styles }: SeveralStyles,
): FixChoice {
  const run =
    more === 0 ? '' : ` and the ${more === 1 ? 'paragraph' : `${more} paragraphs`} after it`;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: several styles fit the text "${words}"${which}${run}, and none of them wins. Which style ${more === 0 ? 'does it' : 'do they'} take?`,
      leave: LEAVE_OUT,
    },
    { style: words, in: owner, nth, more },
    styles.map((style): NewFix => ({
      kind: 'style',
      words: `The style "${style}".`,
      answer: { says: 'style', style: { file, in: owner, words, nth, style } },
      of: style,
    })),
  );
}

/** An item by the title that the binder has for it, or its ID with none. */
function titleIn(binder: BinderItem[]) {
  const { byId } = indexBinder(binder);
  return (id: string) => `"${byId.get(id)?.title || id}"`;
}

/** How the question of a title names each case. */
const CASE_NAMES: Record<TitleCaseRule, string> = {
  'as-written': 'as the file has it',
  'title-case': 'a capital on each word',
  'sentence-case': 'a capital on the first word',
};

/** A place in or after an item, in words. */
const placeIn = ({ place, title }: Pick<PlaceChoice, 'place' | 'title'>) =>
  `${'under' in place ? 'in' : 'after'} "${title}"`;

/** How the question of a new heading names a place. */
function placeName({ place, title, moves, ruledOut = [] }: PlaceChoice): string {
  const named = placeIn({ place, title });
  return [
    `${named[0]!.toUpperCase()}${named.slice(1)}.`,
    ...(moves.length === 0 ? [] : ['Its subdocuments move into the new document.']),
    ...ruledOut.map(
      ({ heading, place: other }) =>
        `It can't go there where the new heading "${heading.heading}" goes ${placeIn(other)}.`,
    ),
  ].join(' ');
}

/**
 * Where a new heading goes, or which title it stands for. `which` tells it from those with the same
 * words.
 */
function headingChoice(output: string, which: string, unsure: UnsureHeading): FixChoice {
  const { file, heading, nth, under } = unsure;
  const key = { file, heading, nth };
  if ('places' in unsure) {
    const many = unsure.places.length > 1;
    return choiceOf(
      output,
      {
        file,
        question: many
          ? `${file}: the new heading "${heading}"${which} can go to more than one place in the binder. Where does it go?`
          : `${file}: the new heading "${heading}"${which} makes a new document only where the subdocuments after it move into it. Where does it go?`,
        leave: LEAVE_OUT,
      },
      { heading, nth, under, asks: 'place' },
      unsure.places.map((place): NewFix => ({
        kind: 'heading-place',
        words: placeName(place),
        answer: { says: 'heading', heading: { ...key, into: place.into } },
        of: place.into,
      })),
    );
  }
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the compile changes the case of titles, so the case of the new heading "${heading}"${which} is lost. Which title does the new document take?`,
      leave: LEAVE_OUT,
    },
    { heading, nth, under, asks: 'title' },
    unsure.titles.map(({ title, titleCase }): NewFix => ({
      kind: 'title-case',
      words: `"${title}", ${CASE_NAMES[titleCase]}.`,
      answer: { says: 'heading', heading: { ...key, titleCase } },
      of: title,
    })),
  );
}

/** Whether a heading that changed in place with its text renames its item or replaces it. */
function tieChoice(
  output: string,
  { rename, replace }: RenameTie,
  titled: (id: string) => string,
): FixChoice {
  const { file, item } = rename;
  const was = titled(item);
  const now = `"${replace.document.item.title!}"`;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the heading of ${was} changed to ${now}, and its text changed too. Which fix?`,
      leave: 'Leave it, and change neither.',
    },
    { item, now },
    [
      {
        kind: 'rename',
        words: `Rename ${was} to ${now}, with the new text.`,
        answer: { says: 'tie', item, fix: 'rename' },
      },
      {
        kind: 'replace',
        words: `Move ${was} to the Trash, and put a new document ${now} in its place.`,
        answer: { says: 'tie', item, fix: 'replace' },
      },
    ],
  );
}

/** Choices that go together. */
export interface ChoiceStage {
  /** The choices, in the order to ask them. */
  choices: FixChoice[];
  /** An answer to one can change the ones after it, so the uncompile runs again before the next. */
  isOneByOne: boolean;
}

/** Each choice once, by its ID. */
const once = (choices: readonly FixChoice[]) => [
  ...new Map(choices.map((choice) => [choice.id, choice])).values(),
];

/** The reasons of one kind in a change set, each with its file. */
function reasonsIn<Kind extends NoMapBack['reason']>({ files }: ChangeSet, kind: Kind) {
  type Reason = Extract<NoMapBack, { reason: Kind }>;
  return files.flatMap(({ file, changes }) =>
    changes.flatMap(({ noMapBack = [] }) =>
      noMapBack
        .filter((each): each is Reason => each.reason === kind)
        .map((reason) => ({ file, reason })),
    ),
  );
}

/** A choice whose question and IDs hold what the project and the files have now. */
type Sealing = (choice: FixChoice, items: readonly string[], text?: unknown) => FixChoice;

/** Seals the choices of a change set by the items that their fixes act on. */
function sealing({ now }: ChangeSet, titled: (id: string) => string): Sealing {
  return (choice, items, text) => {
    const held = items.filter((id) => now.items.has(id));
    const ahead = held.filter((id) => now.items.get(id)!.isAhead).map(titled);
    const seals = held.map((id) => now.items.get(id)!.seal);
    const said = ahead.map((title) => `The project has changes to ${title} that no commit has.`);
    const question = [choice.question, ...said].join(' ');
    return sealedChoice({ ...choice, question }, { items: seals, text });
  };
}

/** What a file has now at each change to one item. */
const textsOf = ({ files, now: { texts } }: ChangeSet, file: string, item: string) =>
  files
    .filter((each) => each.file === file)
    .flatMap(({ changes }) => changes.filter((change) => ofItem(change, item)))
    .map(({ now }) => now && texts.get(file)!.slice(now.start, now.end));

/** Seals a choice by the changes that wait for it: their items, and what the file has there. */
function sealedBy(
  set: ChangeSet,
  seal: Sealing,
  choice: FixChoice,
  isAbout: (reason: NoMapBack) => boolean,
): FixChoice {
  const changes = changesAbout(set, choice.file, isAbout);
  const text = set.now.texts.get(choice.file);
  const said = changes.map(({ now }) => now && text?.slice(now.start, now.end));
  return seal(choice, ownersOf(changes), said);
}

/** The choices of the texts that several styles fit, each once, though more changes wait for it. */
function styleChoices(output: string, set: ChangeSet, seal: Sealing): FixChoice[] {
  const reasons = reasonsIn(set, 'several-styles');
  const keyOf = ({ file, reason: { in: owner, words, nth } }: (typeof reasons)[number]) =>
    JSON.stringify([file, owner, words, nth]);
  const texts = [...new Map(reasons.map((each) => [keyOf(each), each])).values()];
  const wordsOf = ({ file, reason }: (typeof texts)[number]) =>
    JSON.stringify([file, reason.words]);
  const alike = Map.groupBy(texts, wordsOf);
  const which = (each: (typeof texts)[number]) => whichOf('text', alike.get(wordsOf(each))!, each);
  return texts.map((each) =>
    sealedBy(
      set,
      seal,
      styleChoice(output, each.file, which(each), each.reason),
      (reason) => reason.reason === 'several-styles' && sameText(reason, each.reason),
    ),
  );
}

/** A heading's Markdown with its file. */
const headingIn = ({ file, heading }: UnsureHeading) => JSON.stringify([file, heading]);

/** The choices of the new headings. */
function headingChoices(
  output: string,
  unsure: readonly UnsureHeading[],
  seal: Sealing,
): FixChoice[] {
  const alike = Map.groupBy(unsure, headingIn);
  const which = (each: UnsureHeading) => whichOf('heading', alike.get(headingIn(each))!, each);
  return unsure.map((each) => seal(headingChoice(output, which(each), each), [each.in]));
}

/** The choices of one stage, each once. */
const stage = (choices: readonly FixChoice[], isOneByOne = false): ChoiceStage => ({
  choices: once(choices),
  isOneByOne,
});

/**
 * The choices that a change set leaves to the person, in the order to ask them.
 *
 * @param set - The change set, as `uncompile` gives it.
 * @param binder - The binder of the project now, whose titles name the items.
 * @param output - The path that the compile writes to.
 */
export function choiceStages(set: ChangeSet, binder: BinderItem[], output: string): ChoiceStage[] {
  const titled = titleIn(binder);
  const sections = Map.groupBy(
    reasonsIn(set, 'section-gone').filter(({ reason }) => reason.fixes.length > 0),
    ({ file, reason }) => JSON.stringify([file, reason.item]),
  );
  const seal = sealing(set, titled);
  const { kept = [], unsure = [], items = new Map<number, string>() } = set.wordLinks ?? {};
  return [
    stage([
      ...set.unsureWords.map((words) =>
        sealedBy(
          set,
          seal,
          wordsChoice(output, words),
          (reason) =>
            reason.reason === 'tool-words' &&
            reason.tool === words.tool &&
            reason.now === words.now,
        ),
      ),
      ...set.unsureMoves.map((move) =>
        sealedBy(
          set,
          seal,
          moveChoice(output, move),
          (reason) =>
            reason.reason === 'maybe-moved' && reason.was === move.was && reason.now === move.now,
        ),
      ),
      ...set.unsureLinks.map((link) =>
        sealedBy(
          set,
          seal,
          linkChoice(output, link),
          (reason) => reason.reason === 'unsure-link' && sameLink(reason, link),
        ),
      ),
      ...styleChoices(output, set, seal),
    ]),
    // An answer to one can change the places that another can go to.
    stage(
      set.unsureComments.map((each) =>
        seal(commentPlaceChoice(output, each), [each.item, ...each.holders]),
      ),
      true,
    ),
    stage(headingChoices(output, set.unsureHeadings, seal), true),
    stage(
      [...kept].map(([number, link]) =>
        seal(linkOutChoice(output, link, number), [items.get(number)!]),
      ),
    ),
    stage(
      [...unsure].map(([number, { link, places }]) =>
        seal(linkPlaceChoice(output, link, places, number), [items.get(number)!]),
      ),
      true,
    ),
    stage(
      [...sections.values()].map((gone) =>
        seal(
          sectionChoice(
            output,
            gone[0]!.file,
            gone.map(({ reason }) => reason),
            titled,
          ),
          [gone[0]!.reason.item],
        ),
      ),
    ),
    stage(
      set.ties.map((tie) => {
        const { file, item } = tie.rename;
        const choice = tieChoice(output, tie, titled);
        return seal(choice, [item], textsOf(set, file, item));
      }),
    ),
  ];
}
