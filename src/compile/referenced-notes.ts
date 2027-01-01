/**
 * Referenced inline footnotes: one that holds only `[Reference]` marks the place, and one that
 * starts with it holds the text. The compile writes one footnote for the two, at the place, without
 * the reference.
 */
import { ofKind } from '../rtf/bound-marks.ts';
import type { NotePlace } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { withNoteMarkers } from '../rtf/note-markers.ts';
import { noteSource } from './compiled-parts.ts';
import type { Note } from './note-definitions.ts';
import { noteMarker } from './output.ts';

/** A reference that stands for a footnote's text, `[Reference]`, at the start of the footnote. */
const REFERENCE = /^\s*\[(?<name>[^\]]+)\]\s*/;

/**
 * What a footnote's text has before the words that the compile writes: its reference, and the space
 * after it.
 */
export const referenceBefore = (text: string): string => REFERENCE.exec(text)?.[0] ?? '';

/** A footnote with a reference at its start. */
interface Referenced {
  note: Note;
  name: string;
  /** Where its text starts, after the reference. */
  start: number;
  /** Whether the reference is all that it holds. */
  isPlace: boolean;
}

/** An inline footnote that starts with a reference, or none. */
function referenceOf(note: Note): Referenced[] {
  const { linked, text } = note.note;
  const found = linked ? undefined : REFERENCE.exec(text.text);
  if (!found) {
    return [];
  }
  const start = found[0].length;
  return [{ note, name: found.groups!.name!, start, isPlace: start === text.text.length }];
}

/** The footnotes that share a reference, where one marks a place and one holds the text. */
function sharedReferences(notes: readonly Note[]) {
  const byName = [...Map.groupBy(notes.flatMap(referenceOf), ({ name }) => name).values()];
  return byName
    .map((group) => ({
      places: group.filter(({ isPlace }) => isPlace),
      texts: group.filter(({ isPlace }) => !isPlace),
    }))
    .filter(({ places, texts }) => places.length > 0 && texts.length > 0);
}

/**
 * The items whose footnotes share a reference that more than one footnote has a text for, so that
 * the compile writes each of them as a footnote of its own.
 */
export const unjoinedNotes = (notes: readonly Note[]): string[] =>
  sharedReferences(notes)
    .filter(({ texts }) => texts.length > 1)
    .flatMap(({ places, texts }) => [...places, ...texts].map(({ note }) => note.item.id));

/** Where the text of an inline footnote is in the documents, as the compiled texts mark it. */
function placeOf(texts: readonly BoundText[], marker: string): NotePlace | undefined {
  for (const text of texts) {
    const source = noteSource(text, marker);
    if (source) {
      const { item, paragraph, start, end } = source;
      const at = text.marks
        .filter(ofKind('note'))
        .filter((mark) => start <= mark.start && mark.end <= end)
        .map((mark) => text.text.slice(mark.start, mark.end))
        .filter((each) => each.startsWith(INLINE_MARKER))
        .indexOf(marker);
      return { item, paragraph, at };
    }
  }
  return undefined;
}

/** What the marker of an inline footnote starts with. */
const INLINE_MARKER = noteMarker({ linked: false, number: 1 }).slice(0, -2);

/** A compile's footnotes, and what gives a text the markers that they have. */
export interface JoinedNotes {
  /** The footnotes, in the order they number. */
  notes: Note[];
  /** A text with the markers of these footnotes. */
  marked: (text: BoundText) => BoundText;
}

/**
 * A compile's footnotes with each referenced one joined to its text, numbered again.
 *
 * @param notes - The footnotes, in the order they number.
 * @param texts - The compiled texts that hold their markers.
 * @returns The footnotes, and what gives a text their markers.
 */
export function joinedNotes(notes: Note[], texts: readonly BoundText[]): JoinedNotes {
  const shared = sharedReferences(notes).filter(({ texts: held }) => held.length === 1);
  if (shared.length === 0) {
    return { notes, marked: (text) => text };
  }
  const textFor = new Map(
    shared.flatMap(({ places, texts: [text] }) => places.map(({ note }) => [note, text!] as const)),
  );
  const gone = new Set(shared.map(({ texts: [text] }) => text!.note));
  const markers = new Map<string, string>();
  const joined: Note[] = [];
  let number = 0;
  for (const each of notes) {
    if (each.note.linked) {
      joined.push(each);
      continue;
    }
    const was = noteMarker(each.note);
    if (gone.has(each)) {
      markers.set(was, '');
      continue;
    }
    number += 1;
    markers.set(was, noteMarker({ linked: false, number }));
    const held = textFor.get(each);
    const { note, item } = held?.note ?? each;
    const text = held ? note.text.edit([{ start: 0, end: held.start, text: '' }]) : note.text;
    const from = placeOf(texts, noteMarker(note));
    joined.push({
      item,
      note: { linked: false, number, text },
      ...(from ? { from } : {}),
      ...(held ? { place: each.item } : {}),
    });
  }
  // A marker that is empty takes the footnote's marker out of the text.
  const marked = (text: BoundText) => withNoteMarkers(text, markers);
  return {
    notes: joined.map((each) => ({
      ...each,
      note: { ...each.note, text: marked(each.note.text) },
    })),
    marked,
  };
}
