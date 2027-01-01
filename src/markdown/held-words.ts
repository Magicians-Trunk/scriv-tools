/** What a second ingest says of a file that the project compiles, where something of it stays out. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { EmptyLines } from './held-lines.ts';
import type { HeldChange } from './held-changes.ts';
import type { LeftOutPart } from './left-out-parts.ts';

export const quotedItem = ({ id, title }: Pick<BinderItem, 'id' | 'title'>) =>
  `"${title ?? ''}" [${id}]`;

/** Texts in quotes, as one list. */
export const quoted = (texts: readonly string[]) => texts.map((text) => `"${text}"`).join(', ');

/** What the report says of an item that the compile leaves out, whose text the file holds still. */
export function leftOutLine(file: string, { item, other, gone }: LeftOutPart): string {
  const where = item.inTrash ? 'in the Trash' : 'excluded from the compile';
  return [
    `${file}: it holds the text of ${quotedItem(item)}, which is ${where}. So the ingest does not add that text again.`,
    ...(other.length > 0
      ? [`The file has other words there, which stay out too: ${quoted(other)}.`]
      : []),
    ...(gone.length > 0
      ? [`The file lacks these words of the item, which the item keeps: ${quoted(gone)}.`]
      : []),
  ].join(' ');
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
