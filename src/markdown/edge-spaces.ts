/**
 * The spaces at the edges of a paragraph's text that the Markdown of a file does not hold as the
 * project does. Markdown leaves the spaces at each side of a table cell out of its text (GFM,
 * Tables), and an editor can take the spaces off the end of a line, or a person type some there. So
 * the project says what they are: each side whose word stays keeps the spaces that it had.
 */
import type { Placed } from './markdown-held.ts';
import { wordsOf } from './markdown-pieces.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import { joined, keptBlock } from './paragraph-blocks.ts';
import { isSameCode } from './table-cells.ts';
import type { Form } from './markdown-form.ts';
import type { StyleRoles } from './style-mapping.ts';
import { seenOf } from './unshown-notes.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';

/** The spaces and tabs around the words of a text. */
const EDGES = /^(?<start>[ \t]*)(?<words>.*?)(?<end>[ \t]*)$/s;

/** The spaces and tabs at each side of a text. */
const SPACES = { start: /^[ \t]*/, end: /[ \t]*$/ };

/** What stands for a note, a picture or a line break in the words of a block, as no word does. */
const PLACE = '\uFFFC';

type Side = 'start' | 'end';

/** Whether an atom is words of the text itself. */
const isWords = ({ note, line, image, added }: Atom) => !(note || line || image || added);

/** Whether an atom's spaces can be at the edge of its line. Code and links hold theirs inside marks. */
const isPlain = (atom: Atom) => isWords(atom) && !atom.code && atom.link === undefined;

/** The spaces and tabs at one side of a block's text. An atom of spaces alone is at both. */
function spacesAt(atoms: readonly Atom[], side: Side): string {
  const edge = atoms.at(side === 'start' ? 0 : -1);
  return edge && isPlain(edge) ? SPACES[side].exec(edge.value)![0] : '';
}

/** The words of a block, with no spaces at either side. */
const wordsIn = (atoms: readonly Atom[]): string =>
  EDGES.exec(atoms.map((atom) => (isWords(atom) ? atom.value : PLACE)).join(''))!.groups!['words']!;

/** The word at one side of a text. */
const wordAt = (words: string, side: Side) => words.split(/\s+/).at(side === 'start' ? 0 : -1)!;

/** Atoms with these spaces, and no others, at one side of their text. */
function withSpaces(atoms: readonly Atom[], side: Side, spaces: string): Atom[] {
  const isStart = side === 'start';
  const edge = atoms.at(isStart ? 0 : -1);
  const added: Atom[] = spaces === '' ? [] : [{ value: spaces }];
  if (!edge || !isPlain(edge)) {
    return isStart ? [...added, ...atoms] : [...atoms, ...added];
  }
  const value = edge.value.replace(SPACES[side], '');
  const bare = value === '' ? [] : [{ ...edge, value }];
  return isStart
    ? [...joined([...added, ...bare]), ...atoms.slice(1)]
    : [...atoms.slice(0, -1), ...joined([...bare, ...added])];
}

/** The spaces that the project has at a side of a text, where the word on that side is the same. */
const keptAt = (words: string, was: readonly Atom[], side: Side) =>
  wordAt(words, side) === wordAt(wordsIn(was), side) ? spacesAt(was, side) : '';

/** The text of a footnote, as an atom of its own. */
const textOf = ({ value }: Atom): Atom[] => [{ value }];

/** Whether the spaces at the end of a footnote's text are outside its links. */
const endsOutsideLinks = ({ value, links = [] }: Atom) =>
  links.every(({ end }) => end <= value.replace(SPACES.end, '').length);

/** A footnote with the spaces at the end of its text as the footnote that it was has them. */
function noteKept(note: Atom, was: Atom | undefined): Atom {
  if (!endsOutsideLinks(note)) {
    return note;
  }
  const from = was ? textOf(was) : [];
  const spaces = keptAt(wordsIn(textOf(note)), from, 'end');
  return { ...note, value: `${note.value.replace(SPACES.end, '')}${spaces}` };
}

/** Whether two footnotes have the same words. */
const isSame = (one: Atom, other: Atom) => wordsIn(textOf(one)) === wordsIn(textOf(other));

/**
 * The atoms with the spaces at the end of each footnote's text as the project has them. A footnote
 * is the one of its place, or one of the same words, else the one of its place among as many.
 */
function notesKept(atoms: readonly Atom[], was: readonly Atom[]): Atom[] {
  const before = was.filter(({ footnote }) => footnote);
  const notes = atoms.filter(({ footnote }) => footnote);
  return atoms.map((atom) => {
    const place = notes.indexOf(atom);
    if (place === -1) {
      return atom;
    }
    const inPlace = before[place];
    if (inPlace && isSame(inPlace, atom)) {
      return noteKept(atom, inPlace);
    }
    const alike = before.find((each) => isSame(each, atom));
    return noteKept(atom, alike ?? (before.length === notes.length ? inPlace : undefined));
  });
}

/** The atoms of a cell with the bars of each code as the project has them, with a backslash or without. */
function barsKept(atoms: readonly Atom[], was: readonly Atom[]): Atom[] {
  const before = was.filter(({ code }) => code);
  return atoms.map((atom) => {
    const from = atom.code ? before.findIndex(({ value }) => isSameCode(value, atom.value)) : -1;
    return from === -1 ? atom : { ...atom, value: before.splice(from, 1)[0]!.value };
  });
}

/**
 * A block with the spaces at its edges as the project has them: at both sides of a table cell, and
 * at the end of any other block of a file, and of each footnote in it. The code of a cell has its bars
 * as the project has them too.
 *
 * @param was - The block of the paragraph that it was, if any.
 * @param ofFile - Whether the Markdown is a file's, whose line ends an editor can change.
 */
function edgesKept(
  { ...block }: TextBlock,
  was: TextBlock | undefined,
  ofFile: boolean,
): TextBlock {
  const isCell = block.shape.kind === 'cell';
  if (!isCell && !ofFile) {
    return block;
  }
  if (ofFile) {
    block.atoms = notesKept(block.atoms, was?.atoms ?? []);
  }
  const from = !isCell || was?.shape.kind === 'cell' ? (was?.atoms ?? []) : [];
  const words = wordsIn(block.atoms);
  if (words === '' && wordsIn(from) === '') {
    return { ...block, atoms: [...from] };
  }
  const sides: Side[] = isCell ? ['start', 'end'] : ['end'];
  const atoms = sides.reduce<Atom[]>(
    (all, side) => withSpaces(all, side, keptAt(words, from, side)),
    isCell ? barsKept(block.atoms, from) : block.atoms,
  );
  return { ...block, atoms };
}

/**
 * For each block of a file that is not the paragraph of its own words, a paragraph of those words
 * that no other block is: one that only moved. Each paragraph goes to one block.
 */
function movedBlocks(
  blocks: readonly TextBlock[],
  before: readonly TextBlock[],
  pairs: ReadonlyMap<number, number>,
): Map<number, TextBlock> {
  const words = blocks.map((block) => wordsAligned(block, true));
  const wordsBefore = before.map((block) => wordsAligned(block, true));
  const settled = new Set(
    [...pairs].flatMap(([at, from]) => (words[at] === wordsBefore[from] ? [at] : [])),
  );
  const taken = new Set([...settled].map((at) => pairs.get(at)!));
  const left = new Map<string, TextBlock[]>();
  for (const [from, block] of before.entries()) {
    const each = wordsBefore[from]!;
    if (!taken.has(from) && each !== '') {
      const same = left.get(each) ?? [];
      same.push(block);
      left.set(each, same);
    }
  }
  return new Map(
    words.flatMap((each, at) => {
      const moved = settled.has(at) ? undefined : left.get(each)?.shift();
      return moved ? [[at, moved] as const] : [];
    }),
  );
}

/**
 * The blocks with the spaces at their edges as the project has them. A block that the document does
 * not take stays as it is. A paragraph of a file that only moved keeps its spaces.
 *
 * @param pairs - The place in `before` of the paragraph that the block at a place was, if any.
 */
export function edgedBlocks(
  kept: readonly Placed[],
  pairs: ReadonlyMap<number, number>,
  { before, roles, isUnshown, file }: Pick<Form, 'before' | 'roles' | 'isUnshown' | 'file'>,
): TextBlock[] {
  const ofFile = file?.keepsLineEnds === true;
  const blockOf = (paragraph: WrittenParagraph) => keptBlock(seenOf(paragraph, isUnshown), roles);
  const blocks = kept.map(({ block }) => block);
  const moved = ofFile ? movedBlocks(blocks, before.map(blockOf), pairs) : undefined;
  return kept.map(({ block, held }, at) => {
    const from = pairs.get(at);
    const was = moved?.get(at) ?? (from === undefined ? undefined : blockOf(before[from]!));
    return held ? block : edgesKept(block, was, ofFile);
  });
}

/** Whether a paragraph is a line of code that holds only spaces. */
export function isBlankCode(paragraph: WrittenParagraph, roles: StyleRoles): boolean {
  const { shape, atoms } = keptBlock(paragraph, roles);
  return shape.kind === 'code' && wordsIn(atoms) === '';
}

/** A footnote with no spaces at the end of its text. Any other atom stays as it is. */
const noteBare = (atom: Atom): Atom =>
  atom.footnote ? { ...atom, value: atom.value.replace(SPACES.end, '') } : atom;

/** The words by which a block lines up with a paragraph: without the spaces that `edgedBlocks` gives. */
export function wordsAligned(block: TextBlock, ofFile: boolean): string {
  const text = wordsOf(ofFile ? { ...block, atoms: block.atoms.map(noteBare) } : block);
  const { start, words } = EDGES.exec(text)!.groups!;
  if (block.shape.kind === 'cell') {
    return words!;
  }
  if (!ofFile) {
    return text;
  }
  return words === '' ? '' : `${start}${words}`;
}
