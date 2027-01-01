/** The labels of the footnotes in a compile to many files, where a label is a file's own. */
import { withNoteMarkers } from '../rtf/note-markers.ts';
import { countAfter, NO_NOTES, noteMarker } from './output.ts';
import type { NoteCount } from './output.ts';
import type { PreparedCompile } from './compile.ts';
import type { PreparedNote } from './note-definitions.ts';
import type { PreparedSection } from './section.ts';

/** The marker that each footnote of one file takes, by the one that the whole compile gave it. */
function markersOf(footnotes: readonly PreparedNote[]): Map<string, string> {
  const markers = new Map<string, string>();
  let before: NoteCount = NO_NOTES;
  for (const { note } of footnotes) {
    const count = note.linked ? before.linked : before.inline;
    markers.set(noteMarker(note), noteMarker({ ...note, number: count + 1 }));
    before = countAfter(before, [note]);
  }
  return markers;
}

/** A section with other markers of its footnotes, which its text alone holds: no layout's text has one. */
const withMarkers = (
  section: PreparedSection,
  markers: ReadonlyMap<string, string>,
): PreparedSection => ({
  ...section,
  text: withNoteMarkers(section.text, markers),
});

/**
 * A prepared compile whose footnotes number from 1 in each file, in the order of the file.
 *
 * @param prepared - The compile, with its footnotes numbered through the whole of it and the file of
 *   each section.
 * @returns The compile, with the markers and the definitions of each file's own labels.
 */
export function withFileNotes(prepared: PreparedCompile): PreparedCompile {
  const fileOf = new Map(prepared.sections.map(({ item, file }) => [item.id, file]));
  const byFile = Map.groupBy(prepared.footnotes, ({ item }) => fileOf.get(item.id));
  const markers = new Map([...byFile].map(([file, notes]) => [file, markersOf(notes)] as const));
  return {
    ...prepared,
    sections: prepared.sections.map((section) => {
      const own = markers.get(section.file);
      return own === undefined ? section : withMarkers(section, own);
    }),
    footnotes: prepared.footnotes.map((note) => ({
      ...note,
      definition: withNoteMarkers(note.definition, markers.get(fileOf.get(note.item.id))!),
    })),
  };
}
