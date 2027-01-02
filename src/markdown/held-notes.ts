/**
 * The footnotes of a file that the project compiles, in a second ingest. The compile labels each
 * footnote itself, such as `[^cf1]`, and writes its text at the end. So the file's footnotes take the
 * compile's labels before the two are compared.
 */
import type { Nodes } from 'mdast';
import { edited } from '../compile/text-steps-back.ts';
import { fileTree } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { noteUnwrapped } from './soft-wraps.ts';
import { normalizeIdentifier } from 'micromark-util-normalize-identifier';

/** A footnote of a Markdown text: its label, as `NotePlace` has it, the text of its definition, and where that stands. */
interface Note {
  label: string;
  /** Its definition, after the label, with its soft wraps joined. */
  words: string;
  /** The same with its placeholders as the project has them, where the compile filled one in. */
  written?: string | undefined;
  /** The whole definition. */
  markdown: string;
  /** The same with its soft wraps joined, as it comes in. */
  joined: string;
}

/** A place of a footnote in a text: a mark that refers to it, or its definition. */
interface NotePlace {
  isDefinition: boolean;
  /** The label as the parser compares it, since `[^Z]` refers to the footnote of `[^z]`. */
  label: string;
  start: number;
  /** Where its mark ends. */
  own: number;
  end: number;
  /** A definition with its soft wraps joined, and a reference's mark. */
  joined: string;
}

/** A footnote's mark. */
const markOf = (label: string) => `[^${label}]`;

/**
 * Every footnote reference and definition of a file's text, in order. Front matter is no Markdown, so
 * a mark in it refers to no footnote.
 */
function notePlaces(file: string, text: string): NotePlace[] {
  const { end: first } = frontMatter(text);
  const body = text.slice(first);
  const found: NotePlace[] = [];
  const look = (node: Nodes) => {
    if (node.type === 'footnoteReference' || node.type === 'footnoteDefinition') {
      const { start, end } = node.position!;
      found.push({
        isDefinition: node.type === 'footnoteDefinition',
        label: node.identifier,
        start: first + start.offset!,
        // The parser always gives the label as typed.
        own: first + start.offset! + markOf(node.label!).length,
        end: first + end.offset!,
        joined:
          node.type === 'footnoteDefinition' ? noteUnwrapped(body, node) : markOf(node.label!),
      });
    }
    if ('children' in node) {
      node.children.forEach(look);
    }
  };
  look(fileTree(file, body));
  return found;
}

/** The labels of the references of a text, in order. */
const referredTo = (places: readonly NotePlace[]) =>
  places.filter(({ isDefinition }) => !isDefinition).map(({ label }) => label);

/** The footnotes that a text defines, in the order of the first reference to each. */
function notesOf(file: string, text: string): Note[] {
  const places = notePlaces(file, text);
  const order = referredTo(places);
  return places
    .filter(({ isDefinition, label }) => isDefinition && order.includes(label))
    .toSorted((one, other) => order.indexOf(one.label) - order.indexOf(other.label))
    .map(({ label, start, own, end, joined }) => ({
      label,
      markdown: text.slice(start, end),
      joined,
      words: joined.slice(own - start + ':'.length).trim(),
    }));
}

/**
 * A mark in text that is no Markdown, such as front matter. Its label holds no space of Markdown's
 * own, and each other one is a letter of it.
 */
const TYPED_MARK = /\[\^([^\]\t\n\r ]+)\]/g;

/** The marks in text that is no Markdown, as typed, by their labels as the parser compares them. */
const marksIn = (text: string) =>
  new Map(
    [...text.matchAll(TYPED_MARK)].map(([mark, label]) => [
      normalizeIdentifier(label!).toLowerCase(),
      mark,
    ]),
  );

/** The marks of the footnotes that a file's text defines, which its front matter holds and `was` does not. */
export function marksInFront(file: string, text: string, was: string): string[] {
  const held = marksIn(was);
  const defined = new Set(
    notePlaces(file, text).flatMap(({ isDefinition, label }) => (isDefinition ? [label] : [])),
  );
  return [...marksIn(text.slice(0, frontMatter(text).end))].flatMap(([label, mark]) =>
    defined.has(label) && !held.has(label) ? [mark] : [],
  );
}

/** Whether a footnote of the compiled file has these words, with or without its values. */
const says = ({ words, written }: Note, given: string) => words === given || written === given;

/**
 * The labels that the compile gives each footnote of the file, one for each reference to it: by its
 * text, else by its place. A project holds a footnote at one place, so the compile writes one
 * footnote for each reference. A reference with no footnote of its own there takes the first's.
 */
function labelsFor(
  was: readonly Note[],
  now: readonly Note[],
  order: readonly string[],
): Map<string, string[]> {
  const free = [...was];
  const labels = new Map<string, string[]>();
  const held = new Map<string, Note>();
  const take = (note: Note, at: number) => {
    const [taken] = free.splice(at, 1);
    held.set(note.label, held.get(note.label) ?? taken!);
    labels.set(note.label, [...(labels.get(note.label) ?? []), taken!.label]);
  };
  for (const note of now) {
    const at = free.findIndex((each) => says(each, note.words));
    if (at !== -1) {
      take(note, at);
    }
  }
  // A footnote that the file refers to more than once takes each other one that said the same.
  const takeOthers = (note: Note) => {
    const { words } = held.get(note.label)!;
    const more = order.filter((label) => label === note.label).length - 1;
    for (let count = 0; count < more; count += 1) {
      const at = free.findIndex((each) => each.words === words);
      if (at !== -1) {
        take(note, at);
      }
    }
  };
  now.filter(({ label }) => labels.has(label)).forEach(takeOthers);
  const used = new Set(was.map(({ label }) => label));
  for (const note of now.filter(({ label }) => !labels.has(label))) {
    if (free.length > 0) {
      take(note, 0);
      takeOthers(note);
      continue;
    }
    let number = 1;
    while (used.has(`new${number}`)) {
      number += 1;
    }
    used.add(`new${number}`);
    labels.set(note.label, [`new${number}`]);
  }
  return labels;
}

/**
 * A text with each footnote's label changed: each reference takes the next label of its footnote, and
 * the text gets a definition for each.
 */
function relabelled(
  file: string,
  text: string,
  labels: ReadonlyMap<string, readonly string[]>,
): string {
  const seen = new Map<string, number>();
  const edits = notePlaces(file, text).flatMap(({ isDefinition, label, start, own, end }) => {
    const names = labels.get(label);
    if (names === undefined) {
      return [];
    }
    if (isDefinition) {
      const others = names.slice(1).map((name) => `\n\n${markOf(name)}${text.slice(own, end)}`);
      return [
        { start, end: own, text: markOf(names[0]!) },
        { start: end, end, text: others.join('') },
      ];
    }
    const times = seen.get(label) ?? 0;
    seen.set(label, times + 1);
    return [{ start, end: own, text: markOf(names[times] ?? names[0]!) }];
  });
  return edited(text, edits);
}

/** What the footnotes of a file come to beside those of the compiled file. */
export interface AlignedNotes {
  /** The file's text, with the compile's label on each footnote. */
  text: string;
  /**
   * Each footnote of the file that the compiled file lacks: the label that it takes in `text`, the
   * place of each reference to it there, and the footnote as the file has it.
   */
  fresh: { label: string; at: number[]; markdown: string }[];
  /**
   * Puts the file's footnotes in the compiled file, which can have changes of its own: one with
   * another text, and none that the file lacks. A new footnote stays out (see `fresh`).
   */
  withNotes: (compiled: string) => string;
}

/**
 * The footnotes of a file beside those of the compiled file.
 *
 * @param file - The file's name or path, whose kind says how its Markdown reads.
 * @param compiled - The text that the project compiles to the file now.
 * @param asWritten - The same text, with its placeholders as the project has them.
 * @param markdown - The file's text.
 * @param changes - The compile's own changes to a text.
 */
export function alignedNotes(
  file: string,
  compiled: string,
  asWritten: string,
  markdown: string,
  changes: (words: string) => string,
): AlignedNotes {
  const written = new Map(notesOf(file, asWritten).map(({ label, words }) => [label, words]));
  const was = notesOf(file, compiled).map((note) => ({
    ...note,
    written: written.get(note.label),
  }));
  const own = notesOf(file, markdown).map((note) => ({ ...note, words: changes(note.words) }));
  const labels = labelsFor(was, own, referredTo(notePlaces(file, markdown)));
  const text = relabelled(file, markdown, labels);
  const held = new Set(was.map(({ label }) => label));
  const references = notePlaces(file, text).filter(({ isDefinition }) => !isDefinition);
  const fresh = own.flatMap((note) => {
    const [label] = labels.get(note.label)!;
    const at = references.filter((each) => each.label === label).map(({ start }) => start);
    return held.has(label!) ? [] : [{ label: label!, at, markdown: note.markdown }];
  });
  const now = new Map(notesOf(file, text).map((note) => [note.label, note]));
  const isKept = (each: Note) => {
    const note = now.get(each.label);
    return note !== undefined && says(each, changes(note.words));
  };
  const withNotes = (given: string) => {
    const changed = new Set(was.filter((each) => !isKept(each)).map(({ label }) => label));
    // Each definition changes at its own place, never at the same words elsewhere, such as in code.
    const edits = notePlaces(file, given)
      .filter(({ isDefinition, label }) => isDefinition && changed.has(label))
      .map(({ label, start, end }) => ({ start, end, text: now.get(label)?.joined ?? '' }));
    return edited(given, edits);
  };
  return { text, fresh, withNotes };
}
