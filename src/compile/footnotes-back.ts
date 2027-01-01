/**
 * A change to a footnote's definition run back onto the footnote. The compile writes a footnote as
 * a marker in the paragraph that holds it, and its text in a definition after everything else. The
 * marker says which paragraph, and which of the paragraph's footnotes it is, so a changed
 * definition changes that footnote's words and keeps the rest of its formatting.
 */
import type { DocumentText } from '../document/document.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { alignWords } from '../compare/align.ts';
import { parsedTree } from '../markdown/markdown-tree.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { MarkOf } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { noteSource } from './compiled-parts.ts';
import type { CompiledChange, CompiledPart } from './compiled-changes.ts';
import { isLinked, linkedAt, MARKER, reworded, stays } from './linked-notes.ts';
import type { LinkedNotes } from './linked-notes.ts';
import { referenceBefore } from './referenced-notes.ts';
import { noteAt } from '../edit/edit-styles.ts';
import { withTextLinks } from '../rtf/text-links.ts';
import { movedLinks, noteNow } from './note-links.ts';
import type { FileLinks } from './page-links.ts';
import { edited, foundNow, foundText } from './text-steps-back.ts';

/** A change to a footnote's definition. */
export type NoteChange = CompiledChange & { part: Extract<CompiledPart, { kind: 'footnote' }> };

/** Whether a change is to a footnote's definition. */
export const isNote = (change: CompiledChange): change is NoteChange =>
  change.part.kind === 'footnote';

/** Stops on a footnote whose definition went, while its marker stays in the text. */
export class NoteGoneError extends Error {
  override name = 'NoteGoneError';
}

/** The indentation of each line of a definition after its first, which its text does not hold. */
const INDENTED = /\n[ \t]+/g;

/** A definition without its marker and the colon after it. */
const textOf = (definition: string, marker: string) =>
  definition.slice(`${marker}:`.length).trim().replace(INDENTED, '\n');

/** The definition of the footnote with this marker at the last commit, if it had one. */
const definitionOf = (compiled: BoundText, marker: string) =>
  marksOf(compiled).definitions.get(marker);

/** The place of an inline footnote's marker among those of its paragraph, from 0. */
const placeAmong = (marked: BoundText, { start, end }: MarkOf<'source'>, marker: string): number =>
  marked.marks
    .filter(ofKind('note'))
    .filter((mark) => start <= mark.start && mark.end <= end)
    .map((mark) => marked.text.slice(mark.start, mark.end))
    .filter((each) => !isLinked(marked, each))
    .indexOf(marker);

/**
 * An item's text with each changed definition's words in its footnote. A definition that went
 * or came changes the text around its marker, so it changes nothing here.
 *
 * @param model - The project as git committed it.
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The changes to the item's text and footnotes.
 * @param document - The item's text as git committed it.
 * @param links - Where the file's links go. None where the compile writes none.
 * @returns The document, with the footnotes changed.
 */
export async function withNotes(
  { project }: ScrivenerModel,
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  document: DocumentText,
  links: FileLinks | undefined,
): Promise<DocumentText> {
  const changed = structuredClone(document);
  for (const { part, was, now } of changes.filter(isNote)) {
    if (was === undefined || now === undefined) {
      continue;
    }
    const { marker } = part;
    const source = noteSource(marked, marker)!;
    const old = textOf(foundText(marked, was), marker);
    const said = textOf(foundNow(marked, was, markdown.slice(now.start, now.end)), marker);
    const comment = linkedAt(project, marked, source, changed).get(marker);
    if (comment !== undefined) {
      const next = await reworded(project, comment, old, said);
      await makeEdits(project, changed, [{ kind: 'comment', id: comment.id, comment: next }]);
      continue;
    }
    const { paragraph } = definitionOf(marked, marker)!.from ?? source;
    const at = definitionOf(marked, marker)!.from?.at ?? placeAmong(marked, source, marker);
    const read = readParagraphs(project, changed)[paragraph]!;
    const pieces = read.text.flatMap(({ note, text, links: own = [] }, piece) =>
      note === 'footnote' && text !== '' ? [{ piece, text, own }] : [],
    );
    const { piece, text: held, own } = pieces[at]!;
    // The compile writes a footnote joined to its text with no reference.
    const reference = referenceBefore(held);
    const before = old.startsWith(reference) ? '' : reference;
    const words = {
      text: held.slice(before.length),
      links: movedLinks(own, -before.length).filter(({ start }) => start >= 0),
    };
    const next = noteNow(words, old, said, links);
    await makeEdits(project, changed, [
      { kind: 'note', paragraph, piece, text: before + next.text },
    ]);
    if (next.links !== undefined) {
      const note = noteAt(changed.paragraphs[paragraph]!, paragraph, piece);
      note.content = withTextLinks(note.content, movedLinks(next.links, before.length));
    }
  }
  return changed;
}

/**
 * Stops on a definition that went, where no change touches the paragraph that holds its marker.
 *
 * @param marked - The compile at the last commit, with its marks.
 * @param changes - The changes to the item's text and footnotes.
 * @throws {@link NoteGoneError} When a definition went whose marker stays.
 */
export function checkGoneNotes(marked: BoundText, changes: readonly CompiledChange[]): void {
  for (const { part, now } of changes.filter(isNote)) {
    if (now !== undefined) {
      continue;
    }
    const { start, end } = noteSource(marked, part.marker)!;
    const touched = changes.some(
      (each) => !isNote(each) && each.was && each.was.start < end && start < each.was.end,
    );
    if (!touched) {
      throw new NoteGoneError(part.marker);
    }
  }
}

/**
 * What the definition of a footnote said, and what it says now.
 *
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The changes to the text and footnotes.
 * @param marker - The footnote's marker now.
 * @param old - Its marker in the compile at the last commit.
 */
export function wordsOfNote(
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  marker: string,
  old: string,
): { was: string; now: string } {
  const place = definitionOf(marked, old)!;
  const was = textOf(foundText(marked, place), old);
  const now = changes.filter(isNote).find(({ part }) => part.marker === marker)?.now;
  return {
    was,
    now:
      now === undefined
        ? was
        : textOf(foundNow(marked, place, markdown.slice(now.start, now.end)), marker),
  };
}

/** The compiled text of a stretch of an item's paragraphs at the last commit, and now. */
interface Sides {
  was: string;
  now: string;
}

/** A text without its footnotes' markers, and where each marker stood in it. */
function withoutMarkers(text: string) {
  const places: { marker: string; at: number }[] = [];
  let plain = '';
  let from = 0;
  for (const { index, 0: marker } of text.matchAll(MARKER)) {
    plain += text.slice(from, index);
    places.push({ marker, at: plain.length });
    from = index + marker.length;
  }
  return { plain: plain + text.slice(from), places };
}

/**
 * Whether each footnote's marker stands at the same place of the words in both texts. The words
 * compare without the markers, since a marker that moves past a word reads like a word that moves
 * past a marker.
 */
function sameMarkers({ was, now }: Sides): boolean {
  const old = withoutMarkers(was);
  const next = withoutMarkers(now);
  const hunks = alignWords(old.plain, next.plain);
  return (
    old.places.length === next.places.length &&
    old.places.every(({ marker, at }, place) => {
      const held = next.places[place]!;
      return held.marker === marker && stays(hunks, at, held.at);
    })
  );
}

/**
 * A stretch of an item's text with each definition in it as the words that the item holds. The
 * definitions that the compile wrote stand after all the text, so one in it is typed.
 */
const typedNotes = (text: string) =>
  edited(
    text,
    parsedTree(text)
      .children.filter(({ type }) => type === 'footnoteDefinition')
      .map(({ position }) => position!.start.offset!)
      .map((start) => ({ start, end: start, text: '\\' })),
  );

/** Text with definitions after it. */
const defined = (text: string, definitions: readonly string[]) =>
  [text, ...definitions].join('\n\n');

/** Text of the compile with the definitions that the compile wrote for its markers. */
export function withOwnNotes(marked: BoundText, text: string): string {
  const definitions = [...new Set(text.match(MARKER))].flatMap((marker) => {
    const definition = definitionOf(marked, marker);
    return definition === undefined ? [] : [foundText(marked, definition)];
  });
  return defined(typedNotes(text), definitions);
}

/**
 * The text of a stretch with the definitions of its footnotes, where a marker in it came, went or
 * moved. Then each marker reads as a footnote on both sides, so that the footnotes pair with those
 * that the item holds. They do too beside a linked footnote, whose words a change can link anew.
 * So do the footnotes of a table, whose cells the change can give another shape. With no such
 * marker, the text stays as it is, and so do its footnotes.
 *
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The changes to the item's text and footnotes.
 * @param sides - The stretch's text at the last commit, and now.
 * @param linked - The linked footnotes in it, whose markers stay as they are.
 * @param held - The stretch's paragraphs as the item holds them.
 * @returns Both, each with the definitions after it.
 * @throws {@link NoteGoneError} When a definition went whose marker stays.
 */
export function withDefinitions(
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  { was, now }: Sides,
  linked: LinkedNotes,
  held: readonly WrittenParagraph[],
): Sides {
  const notes = changes.filter(isNote);
  const gone = notes.filter((change) => change.now === undefined).map(({ part }) => part.marker);
  const lost = gone.find((marker) => now.includes(marker));
  if (lost !== undefined) {
    throw new NoteGoneError(lost);
  }
  const textOfNote = (marker: string): string[] => {
    if (linked.has(marker)) {
      return [];
    }
    const change = notes.find(({ part }) => part.marker === marker);
    if (change?.now !== undefined) {
      return [markdown.slice(change.now.start, change.now.end)];
    }
    const old = definitionOf(marked, marker);
    return old === undefined ? [] : [foundText(marked, old)];
  };
  const links = [was, now].some((text) => text.match(MARKER)?.some((each) => linked.has(each)));
  const inTable = held.some(
    ({ cell, text }) => cell !== undefined && text.some(({ note }) => note === 'footnote'),
  );
  if (!links && !inTable && sameMarkers({ was, now })) {
    return { was: typedNotes(was), now: typedNotes(now) };
  }
  const withNotesOf = (text: string) =>
    defined(typedNotes(text), [...new Set(text.match(MARKER))].flatMap(textOfNote));
  return { was: withNotesOf(was), now: withNotesOf(now) };
}
