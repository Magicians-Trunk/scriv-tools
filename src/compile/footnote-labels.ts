/**
 * The footnotes of a changed file, named as the compile at the last commit named them. The compile
 * numbers its footnotes in order, so a footnote that comes or goes changes the number of each one
 * after it. A number says nothing of the project. So two footnotes are one where they are in one
 * block and say the same, or stand at the same place in it. Each other footnote takes a name that
 * says that it is new, which is the same in each compile that writes the same footnote.
 */
import type { FootnoteReference, Nodes } from 'mdast';
import { alignParagraphs, alignWords } from '../compare/align.ts';
import { fileTree } from '../markdown/file-tree.ts';
import { frontMatter } from '../markdown/front-matter.ts';
import { frontOf } from '../markdown/held-changes.ts';
import { marksInFront } from '../markdown/held-notes.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { MarkedFile } from './compile-files.ts';
import { isLinked } from './linked-notes.ts';
import { NOTE_LABELS } from './output.ts';
import { metadataPlace } from './metadata-place.ts';
import { edited } from './text-steps-back.ts';
import type { TextEdit } from './text-steps-back.ts';

/** A footnote's marker in a block of a text. */
interface Marker {
  /** The label in the marker, such as `cf1`, in small letters, as Markdown compares labels. */
  label: string;
  /** Which of the text's blocks holds it. */
  block: number;
  /** The words before it in the block, and those after it. */
  before: string;
  after: string;
  /** The words on both sides. */
  place: string;
  /** What its footnote says. */
  says: string;
}

/** The footnotes of a text: its blocks without their markers, the markers, and the definitions. */
interface NotesRead {
  blocks: string[];
  markers: Marker[];
  /** What each footnote says, by its label. */
  says: Map<string, string>;
  /** Where each label stands, in the markers and the definitions. */
  labels: { label: string; start: number; end: number }[];
}

/** How many words on each side of a marker give its place. */
const WORDS_BESIDE = 3;

/** The nodes of a tree, each before those in it. */
export const nodesIn = (node: Nodes): Nodes[] => [
  node,
  ...('children' in node ? node.children.flatMap(nodesIn) : []),
];

/** The label that starts a definition, as the text has it, with its brackets. */
const LABEL = /^\[(?:\\.|[^\]\\])*\]/;

/** The words of a text, without the spaces between them. */
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== '');

/** The words beside a place in a text. */
function wordsAt(text: string, at: number): Pick<Marker, 'before' | 'after' | 'place'> {
  const before = wordsOf(text.slice(0, at)).slice(-WORDS_BESIDE).join(' ');
  const after = wordsOf(text.slice(at)).slice(0, WORDS_BESIDE).join(' ');
  return { before, after, place: JSON.stringify([before, after]) };
}

/** Where a node is in the text that its tree was read from. */
export const placeOf = ({ position }: Nodes) => ({
  start: position!.start.offset!,
  end: position!.end.offset!,
});

/**
 * The cuts that take the addresses out of a node's links, counted from `from`. A person and the
 * compile can write the address of one item in two ways.
 */
const addressCuts = (node: Nodes, from: number): TextEdit[] =>
  nodesIn(node).flatMap((each) => {
    const last = each.type === 'link' ? each.children.at(-1) : undefined;
    return last === undefined
      ? []
      : [{ start: placeOf(last).end - from, end: placeOf(each).end - from, text: '' }];
  });

/**
 * A block of a text without its footnotes' markers and its links' addresses, and the words beside
 * where each marker stood.
 */
function withoutRefs(body: string, node: Nodes, refs: readonly FootnoteReference[]) {
  const { start, end } = placeOf(node);
  const addresses = addressCuts(node, start);
  const cuts = refs.map((ref) => {
    const at = placeOf(ref);
    return { start: at.start - start, end: at.end - start, text: '' };
  });
  const all = [...cuts, ...addresses];
  const block = edited(body.slice(start, end), all);
  const places = refs.map((ref, index) => {
    const at = cuts[index]!;
    const cut = all
      .filter((each) => each.start < at.start)
      .reduce((length, each) => length + each.end - each.start, 0);
    const words = wordsAt(block, at.start - cut);
    return { label: ref.identifier, ...words };
  });
  return { block, places };
}

/** The block of a marker that is in a definition, which is none of the text's blocks. */
const NO_BLOCK = -1;

/**
 * Reads the footnotes of a file's text, whose blocks start at `first`. `isTyped` says which labels an
 * item's text holds as typed. The definition of one is words, which can hold markers of their own.
 */
function readNotes(
  file: string,
  text: string,
  first: number,
  isTyped: (label: string) => boolean,
): NotesRead {
  const body = text.slice(first);
  const read: NotesRead = { blocks: [], markers: [], says: new Map(), labels: [] };
  const markers: Omit<Marker, 'says'>[] = [];
  for (const node of fileTree(file, body).children) {
    const refs = nodesIn(node).filter((each) => each.type === 'footnoteReference');
    for (const ref of refs) {
      const { start, end } = placeOf(ref);
      const label = ref.identifier;
      read.labels.push({ label, start: first + start, end: first + end });
    }
    const { start, end } = placeOf(node);
    const said = node.type === 'footnoteDefinition' ? node.identifier : undefined;
    const { block, places } = withoutRefs(body, node, refs);
    if (said === undefined || isTyped(said)) {
      const at = said === undefined ? read.blocks.length : NO_BLOCK;
      markers.push(...places.map((each) => ({ ...each, block: at })));
    }
    if (said === undefined) {
      read.blocks.push(block);
      continue;
    }
    const head = LABEL.exec(body.slice(start, end))![0].length;
    read.labels.push({ label: said, start: first + start, end: first + start + head });
    const from = start + head + ':'.length;
    const words = edited(body.slice(from, end), addressCuts(node, from));
    read.says.set(said, words.trim().replace(/\s+/g, ' '));
  }
  // Markdown reads a definition inside a quote or a list too, which is text of its own.
  read.markers = markers.flatMap((marker) => {
    const says = read.says.get(marker.label);
    return says === undefined ? [] : [{ ...marker, says }];
  });
  return read;
}

/** Whether two footnotes can be one, the surest way first. */
type Test = (was: Marker, now: Marker, says: { was: NotesRead; now: NotesRead }) => boolean;

/** Whether two footnotes say the same. */
const saySame: Test = (was, now) => was.says === now.says;

/** Whether a footnote keeps half of what another one said, or more: one with other words. */
const sayAlike: Test = (was, now) => {
  const changed = alignWords(was.says, now.says).reduce(
    (sum, { start, end }) => sum + end - start,
    0,
  );
  return 2 * (was.says.length - changed) >= Math.max(was.says.length, now.says.length);
};

/** A label as the compile writes it, which says whether its footnote is a linked one. */
const COMPILED = new RegExp(`^(?:${NOTE_LABELS.inline}|${NOTE_LABELS.linked})\\d+$`);

/** The tests of two footnotes in one block that say the same, the surest first. */
const SURE: readonly Test[] = [
  (was, now, read) => was.place === now.place && saySame(was, now, read),
  // With two that say the same, the words on one side tell which one it is.
  (was, now, read) =>
    (was.before === now.before || was.after === now.after) && saySame(was, now, read),
  saySame,
];

/**
 * The tests of two footnotes in one block that say something else: those at the same place, and then
 * one that went and one that came, which are one that changed, as in an edit of an item.
 */
const PLACED: readonly Test[] = [(was, now) => was.place === now.place];
const CHANGED: readonly Test[] = [() => true];

/** Two texts whose footnotes pair. */
interface Pairing {
  was: NotesRead;
  now: NotesRead;
  /** Whether two footnotes can be one, by their labels. */
  alike: (was: string, now: string) => boolean;
}

/**
 * Pairs the footnotes in each block that is in both texts, by some tests. The old label of each goes
 * into `same`, by its new one. Those of `moved` are no pair in a block.
 */
function pairInBlocks(
  { was, now, alike }: Pairing,
  tests: readonly Test[],
  same: Map<string, string>,
  moved: ReadonlyMap<string, string> = new Map(),
): void {
  const taken = new Set([...same.values(), ...moved.values()]);
  const wasIn = Map.groupBy(was.markers, ({ block }) => block);
  const nowIn = Map.groupBy(now.markers, ({ block }) => block);
  for (const line of alignParagraphs(was.blocks, now.blocks)) {
    if (line.was === undefined || line.now === undefined) {
      continue;
    }
    const old = wasIn.get(line.was) ?? [];
    const next = (nowIn.get(line.now) ?? []).filter(({ label }) => !moved.has(label));
    for (const test of tests) {
      for (const marker of next.filter(({ label }) => !same.has(label))) {
        const found = old.find(
          (each) =>
            !taken.has(each.label) &&
            alike(each.label, marker.label) &&
            test(each, marker, { was, now }),
        );
        if (found !== undefined) {
          same.set(marker.label, found.label);
          taken.add(found.label);
        }
      }
    }
  }
}

/**
 * Finds the footnotes that moved to another block, by a test. The old label of each goes into
 * `moved`, by its new one. A footnote that the text holds as typed is words, which move with the
 * text.
 */
function findMoved(
  { was, now, alike }: Pairing,
  test: Test,
  same: ReadonlyMap<string, string>,
  moved: Map<string, string>,
  typed: ReadonlySet<string>,
): void {
  const taken = new Set([...same.values(), ...moved.values(), ...typed]);
  for (const marker of now.markers.filter(({ label }) => !same.has(label) && !moved.has(label))) {
    const found = was.markers.find(
      (each) =>
        !taken.has(each.label) &&
        alike(each.label, marker.label) &&
        test(each, marker, { was, now }),
    );
    if (found !== undefined) {
      moved.set(marker.label, found.label);
      taken.add(found.label);
    }
  }
}

/** The names of a file's footnotes. */
export interface NoteNames {
  /** A text of the file with its footnotes named as the compile at the last commit named them. */
  named: (text: string) => string;
  /**
   * A compile that is checked against the file, named the same way. A linked footnote there is one
   * only with a linked footnote, and an inline one with an inline one.
   */
  again: (compiled: BoundText) => string;
  /** The markers of the file's footnotes that its front matter adds, which holds no footnote. */
  inFront: readonly string[];
  /** Whether a text holds the marker of a footnote that is new. */
  holdsNew: (text: string) => boolean;
  /**
   * The names of new footnotes that a compile holds as words, before `again` names its footnotes. No
   * text holds such a name of its own, so an item took the marker in without its footnote.
   */
  asWords: (compiled: BoundText) => string[];
  /** The marker that each footnote that moved to another paragraph had, by its new one. */
  moved: ReadonlyMap<string, string>;
}

/** A footnote's marker. */
const markerOf = (label: string) => `[^${label}]`;

/** What tells a new footnote from others: what it says, the words beside it, and its kind. */
const keyOf = (
  { says }: NotesRead,
  label: string,
  marker: Marker | undefined,
  linked: boolean,
): string => JSON.stringify([says.get(label), marker?.place, linked]);

/** Whether a text refers to a footnote that it defines, such as in the words of another one. */
const inNotes = (labels: ReadonlyMap<string, readonly unknown[]>, label: string): boolean =>
  labels.get(label)!.length > 1;

/** A text with each footnote's label changed to its name. A label with no name stays. */
function renamed(text: string, { labels }: NotesRead, names: ReadonlyMap<string, string>): string {
  const edits = labels.flatMap(({ label, start, end }): TextEdit[] => {
    const name = names.get(label) ?? label;
    return name === label ? [] : [{ start, end, text: markerOf(name) }];
  });
  return edited(text, edits);
}

/** Gives each new footnote a name that none of the texts holds, the same one for the same key. */
function newNames(texts: readonly string[]) {
  const names = new Map<string, string>();
  let count = 0;
  const newName = (key: string) => {
    const held = names.get(key);
    if (held !== undefined) {
      return held;
    }
    do {
      count += 1;
    } while (texts.some((text) => text.includes(markerOf(`new${count}`))));
    names.set(key, `new${count}`);
    return `new${count}`;
  };
  return { names, newName };
}

/**
 * Where the Markdown of a text starts. Front matter is none, whether the metadata block or an item's
 * text writes it.
 */
const markdownFrom = (compiled: BoundText, text: string) =>
  Math.max(metadataPlace(compiled, text)?.end ?? 0, frontMatter(text).end);

/** The old marker of each footnote that moved, by the marker of the name that it was given. */
const movedMarkers = (file: {
  given: ReadonlyMap<string, string>;
  moved: ReadonlyMap<string, string>;
}): Map<string, string> =>
  new Map(
    [...file.given].flatMap(([label, name]) => {
      const old = file.moved.get(label);
      return old === undefined ? [] : [[markerOf(name), markerOf(old)]];
    }),
  );

/** The footnotes of a file as the compile at the last commit wrote it, and the labels that an item's text holds as typed. */
function committedNotes(
  file: string,
  compiled: BoundText,
): { was: NotesRead; typed: ReadonlySet<string> } {
  const made = new Set(compiled.marks.filter(ofKind('definition')).map(({ marker }) => marker));
  const was = readNotes(
    file,
    compiled.text,
    markdownFrom(compiled, compiled.text),
    (label) => !made.has(markerOf(label)),
  );
  const typed = new Set([...was.says.keys()].filter((label) => !made.has(markerOf(label))));
  return { was, typed };
}

/**
 * What names the footnotes of a file, and of each compile that is checked against it.
 *
 * @param file - The file as the compile at the last commit wrote it, with its marks.
 * @param markdown - The file now.
 * @returns What gives a text with each footnote's label as the compile at the last commit has it,
 *   or one that says that the footnote is new. Labels that the project's own text holds stay.
 */
export function noteNames(
  { name: path, marked: compiled }: MarkedFile,
  markdown: string,
): NoteNames {
  const { was, typed } = committedNotes(path, compiled);
  const wasLinked = (label: string) => isLinked(compiled, markerOf(label));
  const { names, newName } = newNames([compiled.text, markdown]);
  /** The name of each label of a text, where `linked` says which of its new footnotes link. */
  const namesIn = (
    now: NotesRead,
    same: Map<string, string>,
    linked: (label: string) => boolean,
  ) => {
    const seen = new Map<string, number>();
    const taken = new Set(same.values());
    const markers = new Map(now.markers.toReversed().map((each) => [each.label, each]));
    const labels = Map.groupBy(now.labels, (each) => each.label);
    for (const label of now.says.keys()) {
      const marker = markers.get(label);
      if (same.has(label)) {
        continue;
      }
      const isNew = !was.says.has(label) && inNotes(labels, label);
      if (typed.has(label) || (marker === undefined && !taken.has(label) && !isNew)) {
        // The text holds the label as typed, or no marker says which footnote it is but the label.
        same.set(label, label);
        continue;
      }
      const key = keyOf(now, label, marker, linked(label));
      const times = seen.get(key) ?? 0;
      seen.set(key, times + 1);
      same.set(label, newName(`${key}${times}`));
    }
    return same;
  };
  const read = (text: string) =>
    readNotes(path, text, markdownFrom(compiled, text), (label) => typed.has(label));
  const alike = (old: string, next: string) =>
    !COMPILED.test(next) || wasLinked(old) === next.startsWith(NOTE_LABELS.linked);
  // Nothing but its label says that a linked footnote with other words at another place is one.
  const changed = (old: string, next: string) =>
    alike(old, next) && (!wasLinked(old) || COMPILED.test(next));
  const isLink: Test = (old, next) => wasLinked(old.label) && COMPILED.test(next.label);
  const sameLink: Test = (old, next, says) => isLink(old, next, says) && old.label === next.label;
  const named = (text: string) => {
    const now = read(text);
    const pairing: Pairing = { was, now, alike };
    const same = new Map<string, string>();
    const moved = new Map<string, string>();
    pairInBlocks(pairing, SURE, same);
    findMoved(pairing, saySame, same, moved, typed);
    pairInBlocks(pairing, PLACED, same, moved);
    pairInBlocks({ ...pairing, alike: changed }, CHANGED, same, moved);
    findMoved(pairing, sayAlike, same, moved, typed);
    findMoved(pairing, sameLink, same, moved, typed);
    // A label that says that its footnote is a linked one leaves only the linked ones that went.
    findMoved(pairing, isLink, same, moved, typed);
    const given = namesIn(now, same, (label) => wasLinked(moved.get(label) ?? ''));
    return { text: renamed(text, now, given), moved, given };
  };
  const file = named(markdown);
  const newInFile = new Map(names);
  return {
    named: (text) => (text === markdown ? file : named(text)).text,
    again: (again) => {
      const now = read(again.text);
      const linked = (label: string) => isLinked(again, markerOf(label));
      const sameKind = (old: string, next: string) => wasLinked(old) === linked(next);
      const same = new Map<string, string>();
      pairInBlocks({ was, now, alike: sameKind }, SURE, same);
      // One that the file has as new is no change of another one.
      const came = now.markers.flatMap((marker) => {
        const { label } = marker;
        const name = newInFile.get(`${keyOf(now, label, marker, linked(label))}0`);
        return name === undefined ? [] : [[label, name] as const];
      });
      pairInBlocks({ was, now, alike: sameKind }, [...PLACED, ...CHANGED], same, new Map(came));
      return renamed(again.text, now, namesIn(now, same, linked));
    },
    inFront: marksInFront(path, markdown, frontOf(compiled.text)),
    holdsNew: (text) => [...names.values()].some((name) => text.includes(markerOf(name))),
    asWords: ({ text }) => [...names.values()].map(markerOf).filter((mark) => text.includes(mark)),
    moved: movedMarkers(file),
  };
}
