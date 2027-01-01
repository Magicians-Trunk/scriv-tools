/** A compile's footnotes: each with the item it is in, counted by kind, and their definitions. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { NotePlace } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { countAfter, NO_NOTES, noteMarker } from './output.ts';
import type { Footnote } from './output.ts';

/** A footnote's definition, and the item it is in. */
export interface PreparedNote {
  /** The footnote's text. */
  definition: BoundText;
  /** The item that holds the footnote's marker. */
  item: BinderItem;
  /** Its kind, and its number in the whole compile. */
  note: Pick<Footnote, 'linked' | 'number'>;
}

/** A footnote, and the item it is in, whose placeholders it reads. */
export interface Note {
  note: Footnote;
  item: BinderItem;
  /** Where its text is, in a compile that joins referenced footnotes. */
  from?: NotePlace;
  /** The item that holds its marker, where that is not the one that holds its text. */
  place?: BinderItem;
}

/** How many footnotes of each kind the notes hold. */
export const counted = (notes: Note[]) =>
  countAfter(
    NO_NOTES,
    notes.map(({ note }) => note),
  );

/**
 * The footnotes' definitions, after everything else, through the same replacements and
 * placeholders as the text. Scrivener trims each note's text at both ends. They finish one after
 * another, since the counters in them count on.
 */
export async function noteDefinitions(
  notes: Note[],
  finish: (text: BoundText, item: BinderItem) => Promise<BoundText>,
): Promise<PreparedNote[]> {
  const definitions: PreparedNote[] = [];
  for (const { note, item, from, place = item } of notes) {
    const finished = await finish(BoundText.trimmed(note.text, 'both'), item);
    const marker = noteMarker(note);
    const section = BoundText.marked(BoundText.join([`${marker}: `, finished]), {
      kind: 'definition',
      marker,
      ...(from ? { from } : {}),
    });
    definitions.push({
      item: place,
      note: { linked: note.linked, number: note.number },
      definition: BoundText.join(['\n\n', BoundText.section(section, place.id)]),
    });
  }
  return definitions;
}
