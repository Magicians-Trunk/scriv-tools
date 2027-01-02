/** What a second ingest says of a file that the project compiles, where something of it stays out. */
import type { BinderItem } from '../binder/binder-item.ts';
import { maybeMarkText, wordsOfMark } from '../compile/changed-marks.ts';
import type { ChangedMark } from '../compile/changed-marks.ts';
import type { GoneMark } from '../compile/gone-marks.ts';
import { layoutReasons } from '../compile/no-map-back.ts';
import { reasonText } from '../compile/reason-text.ts';
import type { EmptyLines } from './held-lines.ts';
import type { HeldChange } from './held-changes.ts';
import type { LeftOutItem, LeftOutPart } from './left-out-parts.ts';
import type { StayingWords } from './trashed-words.ts';

export const quotedItem = ({ id, title }: Pick<BinderItem, 'id' | 'title'>) =>
  `"${title ?? ''}" [${id}]`;

/** Texts in quotes, as one list. */
export const quoted = (texts: readonly string[]) => texts.map((text) => `"${text}"`).join(', ');

/** Where an item is that the compile leaves out. */
const whereOf = ({ inTrash }: LeftOutItem) =>
  inTrash ? 'in the Trash' : 'excluded from the compile';

/** Some items that the compile leaves out, in words, each with where it is. */
const outItems = (items: readonly LeftOutItem[]) =>
  items.map((item) => `${quotedItem(item)}, which is ${whereOf(item)}`).join(', or of ');

/**
 * Why words of a file stay out that stand beside the place of an item that the compile leaves out.
 *
 * @param file - The file's path.
 * @param words - The words, line by line.
 * @param beside - The item that they stand in, in words, where the file has one there.
 * @param items - The items that they can be of too.
 */
export const besideLine = (
  file: string,
  words: readonly string[],
  beside: string,
  items: readonly LeftOutItem[],
): string =>
  `${file}: ${quoted(words)} ${words.length === 1 ? 'stays' : 'stay'} out. Nothing tells whether ${words.length === 1 ? 'it is' : 'they are'} new text of ${beside}, or other words of ${outItems(items)}. To take the text in, put it in the item in the project.`;

/** What to know of words that come in where the file holds no line of such an item, as `besideLine` says it. */
export const inPlaceLine: typeof besideLine = (file, words, beside, items) =>
  `${file}: ${quoted(words)} ${words.length === 1 ? 'counts' : 'count'} as text of ${beside}. The file holds no line of ${outItems(items)}. If ${words.length === 1 ? 'it is' : 'they are'} other words of ${items.length === 1 ? 'that item' : 'one of those items'}, move ${words.length === 1 ? 'it' : 'them'} there in the project.`;

/** Why words that went from a file stay in the project, where each of some items can have lost them. */
export const lossLine = (
  file: string,
  words: readonly string[],
  items: readonly string[],
): string =>
  `${file}: ${quoted(words)} went from the file, and ${items.join(' and ')} have those words side by side. Nothing tells which one lost them, so the project keeps them. To take them out, change the item in the project.`;

/** Why words of a file stay out that can be a line of the format with other words, beside some items. */
export const markLine = (file: string, mark: ChangedMark, items: readonly string[]) =>
  `${file}: a change beside ${items.join(' and ')} stays out. ${maybeMarkText(wordsOfMark(mark))}`;

/** What to know of text of the format that the file has no more, beside some items. */
export const goneMarkLine = (
  file: string,
  { words, part }: Pick<GoneMark, 'words' | 'part'>,
  items: readonly string[],
): string =>
  `${file}: the file lacks "${words}" beside ${items.join(' and ')}, and the compile writes it again. ${layoutReasons(part).map(reasonText).join(' ')}`;

/** What of a file an ingest leaves out beside the text of an item, in words: other words, and fewer. */
const otherPart = ({ other, gone }: Pick<LeftOutPart, 'other' | 'gone'>, holder: string) => [
  ...(other.length > 0
    ? [`The file has other words there, which stay out too: ${quoted(other)}.`]
    : []),
  ...(gone.length > 0 ? [`The file lacks these words of ${holder}: ${quoted(gone)}.`] : []),
];

/** What the report says of an item that the compile leaves out, whose text the file holds still. */
export function leftOutLine(file: string, { item, other, gone }: LeftOutPart): string {
  const where = whereOf(item);
  return [
    `${file}: it holds the text of ${quotedItem(item)}, which is ${where}. So the ingest does not add that text again.`,
    ...otherPart({ other, gone }, 'the item, which the item keeps'),
  ].join(' ');
}

/** What the report says of a file that holds the text of items in the Trash, and of no other item. */
export const trashedLine = (
  file: string,
  items: readonly Pick<BinderItem, 'id' | 'title'>[],
  part: Pick<LeftOutPart, 'other' | 'gone'>,
): string =>
  [
    `${file}: it holds the text of ${items.map(quotedItem).join(' and ')}, which ${items.length === 1 ? 'is' : 'are'} in the Trash. So the ingest does not add that text again. To take the file in, move ${items.length === 1 ? 'the item' : 'the items'} out of the Trash.`,
    ...otherPart(
      part,
      items.length === 1 ? 'the item, which the item keeps' : 'the items, which the items keep',
    ),
  ].join(' ');

/** How to bring words in that an item in the Trash holds. */
const toAdd = (them: string) =>
  `To take ${them} in, put ${them} in an item of this file in the project.`;

/**
 * What to say of the words of a file that comes in without them, since items in the Trash hold them. It is a
 * failure where the file has other words in the same block, or lacks some of the item.
 */
export function stayLines(
  file: string,
  held: readonly StayingWords[],
): Record<'leftOut' | 'standing', string[]> {
  const lines: Record<'leftOut' | 'standing', string[]> = { leftOut: [], standing: [] };
  for (const [item, all] of Map.groupBy(held, (each) => each.item)) {
    const words = all.flatMap((each) => (each.isPart ? [] : [each.words]));
    const { gone } = all[0]!;
    const [stay, them] = words.length === 1 ? ['stays', 'it'] : ['stay', 'them'];
    if (words.length > 0) {
      const said = [
        `${file}: ${quoted(words)} ${stay} in the Trash, in ${quotedItem(item)}. So the ingest does not add ${them} again. ${toAdd(them)}`,
        ...otherPart({ other: [], gone: [...gone] }, 'the item, which the item keeps'),
      ];
      lines[gone.length > 0 ? 'leftOut' : 'standing'].push(said.join(' '));
    }
    for (const each of all.filter(({ isPart }) => isPart)) {
      lines.leftOut.push(
        `${file}: "${each.words}" stays out. It holds text of ${quotedItem(item)}, which is in the Trash, beside other words, and nothing tells which words are new. ${toAdd('it')}`,
      );
    }
  }
  return lines;
}

/** What to say of the quotes that the compile writes as one, or nothing with none. */
export const quoteWords = ({ quotes }: HeldChange): string[] =>
  quotes === undefined
    ? []
    : ['The compile writes quotes in a row as one, so the project does not keep them apart.'];

/** What to say of the empty lines that the project does not keep, or nothing with none. */
export const emptyWords = ({ paragraphs, html, raw }: EmptyLines): string[] =>
  [
    { count: paragraphs, where: 'between paragraphs' },
    { count: html, where: 'beside HTML' },
    { count: raw, where: 'beside raw markup' },
  ]
    .filter(({ count }) => count > 0)
    .map(
      ({ count, where }) =>
        `The compile writes each paragraph on its own line, so the project does not keep ${count === 1 ? '1 empty line' : `${count} empty lines`} ${where}.`,
    );

/** Why the changes of a file stay out, where a footnote or a paragraph of it can't come in. */
export function staysOut(
  name: string,
  { front, frontMarks, newNotes, joined }: HeldChange,
): string[] {
  const changes =
    front === undefined ? 'its changes stay out' : 'its changes after the front matter stay out';
  return [
    ...(frontMarks === undefined
      ? []
      : [
          `${name}: the change to its front matter stays out, since front matter can't hold a footnote, and it adds this mark: ${frontMarks.map((mark) => JSON.stringify(mark)).join(', ')}.`,
        ]),
    ...(newNotes === undefined
      ? []
      : [
          `${name}: ${changes}, since a footnote can't map back to an item, and the file adds this one: ${newNotes.map((note) => JSON.stringify(note)).join(', ')}.`,
        ]),
    ...(joined === undefined
      ? []
      : [
          `${name}: its changes stay out, since a project can't keep ${JSON.stringify(joined)} apart from the text that they put beside it.`,
        ]),
  ];
}
