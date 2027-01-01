/** What the counts of a compile take from one evaluation of it: its sections and their footnotes. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { countsOf } from './counts.ts';
import type { CountedNote, FoundCounts } from './counts.ts';
import type { Note, PreparedNote } from './note-definitions.ts';
import { noteMarker } from './output.ts';
import type { Footnote } from './output.ts';
import type { Entry, PreparedSection } from './section.ts';

/** What an evaluation compiled, with its placeholders filled, and as it was before. */
interface Counted {
  sections: readonly PreparedSection[];
  footnotes: readonly PreparedNote[];
  /** The sections of the manuscript up to the last of the group, before their placeholders were filled. */
  typed: readonly Entry[];
  /** The footnotes of those sections, before their placeholders were filled. */
  typedNotes: readonly Note[];
}

/** The footnotes of each item, by its binder ID and then by their markers. */
function notesByItem(
  notes: readonly {
    item: BinderItem;
    note: Pick<Footnote, 'linked' | 'number'>;
    text: BoundText;
  }[],
): (item: BinderItem) => ReadonlyMap<string, CountedNote> {
  const byItem = new Map<string, Map<string, CountedNote>>();
  for (const { item, note, text } of notes) {
    const own = byItem.get(item.id) ?? new Map<string, CountedNote>();
    own.set(noteMarker(note), { text, linked: note.linked });
    byItem.set(item.id, own);
  }
  return ({ id }) => byItem.get(id) ?? new Map<string, CountedNote>();
}

/**
 * The words and characters that an evaluation compiled.
 *
 * @param input - The compile's format, and the language that its numbers are in.
 * @param counted - What the evaluation compiled.
 */
export function countsIn(
  { format, language, settings }: CompileInput,
  { sections, footnotes, typed, typedNotes }: Counted,
): FoundCounts {
  // Only a format with Statistics settings has a placeholder ask for the counts.
  const statistics = format.statistics!;
  if (!statistics.allText) {
    const notesOf = notesByItem(
      typedNotes.map(({ note, item, place = item }) => ({ item: place, note, text: note.text })),
    );
    const texts = typed.map(({ text, item, matter }) => ({ text, matter, notes: notesOf(item) }));
    const counts = countsOf(texts, statistics, language);
    // No sample shows whether the documents that a filter leaves out count.
    return settings.filter ? { ...counts, settled: { words: false, characters: false } } : counts;
  }
  const notesOf = notesByItem(
    footnotes.map(({ definition, item, note }) => ({ item, note, text: definition })),
  );
  const texts = sections.flatMap(({ text, lateSuffix, matter, item }) => {
    const own = { matter, notes: notesOf(item) };
    return [{ text, ...own }, ...(lateSuffix ? [{ text: lateSuffix.rest, ...own }] : [])];
  });
  return countsOf(texts, statistics, language);
}
