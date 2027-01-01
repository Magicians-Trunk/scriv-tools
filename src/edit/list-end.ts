/**
 * The space that ends a list in no style. A compile writes the empty line after such a list for the
 * space of its last item, where nothing else sets the next text apart. An editor that shows no space of a
 * paragraph can't say that it goes to the item that is last now, so the edits say it.
 */
import type { DocumentText } from '../document/document.ts';
import type { DocumentEdit, ItemEdit } from './editable.ts';
import { openAtText } from './edit-markers.ts';
import type { Paragraph } from './edit-markers.ts';
import type { NewParagraph } from './edit-pieces.ts';
import { pointsIn } from './paragraph-spacing.ts';

type Insert = Extract<DocumentEdit, { kind: 'insert' }>;
type Remove = Extract<DocumentEdit, { kind: 'remove' }>;

/** The space after a list item, in points. None for other text. */
const spaceOf = (paragraph: Paragraph | undefined): number =>
  paragraph?.marker ? pointsIn(paragraph.format).spaceAfter : 0;

/** Whether a paragraph is a list item with no space after it. */
const isTight = (paragraph: Paragraph | undefined): boolean =>
  paragraph?.marker !== undefined && spaceOf(paragraph) === 0;

/** Whether new paragraphs are items of a list in no style. */
const areItems = ({ paragraphs }: Insert): boolean =>
  paragraphs.every(({ list, style }) => list && style === undefined);

/** New items, the last one with the space that ends their list, and no other with any. */
const endingIn = (paragraphs: readonly NewParagraph[], spaceAfter: number): NewParagraph[] =>
  paragraphs.map((each, at) => ({
    ...each,
    space: { spaceAfter: at === paragraphs.length - 1 ? spaceAfter : 0, ...each.space },
  }));

/**
 * The edits of a text, where the space that ends a list goes to the item that is last once they are
 * made: a new one after it, or the one before it where it goes. A list with a space between its items
 * keeps each one.
 *
 * @param document - The text, before the edits.
 * @param edits - Its edits, none of which says a space that the person did not ask for.
 */
export function withListEnds(document: DocumentText, edits: readonly ItemEdit[]): ItemEdit[] {
  const { paragraphs } = document;
  const gone = edits.flatMap(({ edit }) => (edit.kind === 'remove' ? [edit] : []));
  const goneBefore = (at: number): Remove | undefined =>
    gone.find(({ first, count }) => first + count === at);
  const isEnd = (at: number) => paragraphs[at]?.marker === undefined;
  const isPlain = (at: number) => openAtText(document, at).paragraph === undefined;
  const comes = new Set<number>();
  const spaces: ItemEdit[] = [];
  const made = edits.map(({ item, edit }): ItemEdit => {
    if (edit.kind !== 'insert' || !isEnd(edit.at) || !areItems(edit)) {
      return { item, edit };
    }
    const { at } = edit;
    const spaceAfter = spaceOf(paragraphs[at - 1]);
    const went = goneBefore(at);
    if (spaceAfter === 0 || !isTight(paragraphs[(went?.first ?? at - 1) - 1]) || !isPlain(at - 1)) {
      return { item, edit };
    }
    comes.add(at);
    if (!went) {
      spaces.push({ item, edit: { kind: 'space', paragraph: at - 1, spaceAfter: 0 } });
    }
    return { item, edit: { ...edit, paragraphs: endingIn(edit.paragraphs, spaceAfter) } };
  });
  for (const { item, edit } of edits) {
    if (edit.kind !== 'remove') {
      continue;
    }
    const { first, count } = edit;
    const spaceAfter = spaceOf(paragraphs[first + count - 1]);
    const isLast = isEnd(first + count) && !comes.has(first + count);
    if (spaceAfter > 0 && isLast && isTight(paragraphs[first - 1])) {
      spaces.push({ item, edit: { kind: 'space', paragraph: first - 1, spaceAfter } });
    }
  }
  return [...made, ...spaces];
}
