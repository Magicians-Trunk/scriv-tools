/**
 * A document's paragraphs as Markdown's blocks: each paragraph's shape, by what it is in
 * Markdown, and its text as atoms, with what Markdown shows of their looks.
 */
import type { Inline } from '../edit/edit-pieces.ts';
import { shownAlignment } from './cell-alignments.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { writeMarkdown } from './markdown-write.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { LINE_BREAK, same } from '../rtf/rich-text.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';
import { fencedLanguage, hasFenceWords } from './fence-languages.ts';
import { heldStyle } from './held-styles.ts';
import { shownLooks } from './look-styles.ts';
import { MARK_EDGE_SPACES } from './markdown-spaces.ts';

const DEPTHS = [1, 2, 3, 4, 5, 6] as const;

/** What a paragraph is in Markdown: a heading by its own HTML header level, not its style's name. */
export function shapeOf(
  { style, level, list, cell }: WrittenParagraph,
  roles: StyleRoles,
): BlockShape {
  if (cell) {
    return { kind: 'cell', row: cell.row, column: cell.column, part: cell.part };
  }
  if (list) {
    return { kind: 'list', ...list };
  }
  const depth = DEPTHS.find((each) => each === level);
  if (depth !== undefined) {
    return { kind: 'heading', depth };
  }
  const held = heldStyle(style);
  if (held === undefined) {
    return styleShape(style, roles);
  }
  const shape = styleShape(held.of, roles);
  // A name like that of a style for a list item is the person's own, where it is like no such style.
  return held.of !== undefined && shape.kind === 'paragraph'
    ? shape
    : { ...shape, inList: held.level };
}

/** What a paragraph in a style is in Markdown, outside a list. */
function styleShape(
  style: string | undefined,
  roles: StyleRoles,
): Extract<BlockShape, { kind: 'quote' | 'code' | 'paragraph' }> {
  if (style !== undefined && style === roles.quote) {
    return { kind: 'quote' };
  }
  if (style !== undefined && style === roles.code) {
    return { kind: 'code' };
  }
  if (hasFenceWords(style, roles)) {
    return { kind: 'code', fenceLine: true };
  }
  const alert = style === undefined ? undefined : roles.alerts?.[style];
  if (alert !== undefined) {
    return { kind: 'quote', alert };
  }
  const language = fencedLanguage(style, roles);
  return language === undefined ? { kind: 'paragraph' } : { kind: 'code', language };
}

/** A line break in a paragraph. */
export const LINE: Atom = { value: '\n', line: true };

function atomsOf(piece: Inline, roles: StyleRoles): Atom[] {
  const { text, note, style, link } = piece;
  if (note === 'footnote') {
    return [{ value: text, note: true, footnote: true }];
  }
  if (note) {
    return [{ value: '', note: true }];
  }
  const looks = shownLooks(piece, roles.looks);
  const look: Omit<Atom, 'value'> = {
    ...(style === roles.codeSpan ? { code: true } : {}),
    ...(looks.has('bold') ? { bold: true } : {}),
    ...(looks.has('italic') ? { italic: true } : {}),
    ...(looks.has('strike') ? { strike: true } : {}),
    ...(link ? { link: linkAddress(link) } : {}),
  };
  return text
    .split(LINE_BREAK)
    .flatMap((value, line): Atom[] => [
      ...(line > 0 ? [LINE] : []),
      ...(value === '' ? [] : [{ value, ...look }]),
    ]);
}

const sameLook = (one: Atom, other: Atom) =>
  !one.note &&
  !other.note &&
  !one.line &&
  !other.line &&
  one.code === other.code &&
  one.bold === other.bold &&
  one.italic === other.italic &&
  one.strike === other.strike &&
  one.link === other.link &&
  one.gap?.join() === other.gap?.join() &&
  one.style === other.style;

/** Atoms with one look as one: a style Markdown does not show must not split what it marks. */
export function joined(atoms: Atom[]) {
  const joining: Atom[] = [];
  for (const atom of atoms) {
    const last = joining.at(-1);
    if (last && sameLook(last, atom)) {
      last.value += atom.value;
    } else {
      joining.push({ ...atom });
    }
  }
  return joining;
}

/**
 * An atom with the spaces at its edges out of its bold, italic and strike. Markdown's marks cannot
 * start or end with a space, so the serialiser would write it as a character reference, such as
 * `&#x20;`, and the letter after the mark as one too. The Markdown form keeps the space's bold,
 * italic and strike for the paragraph, as it keeps what else Markdown does not show.
 */
function unmarkedEdges(atom: Atom): Atom[] {
  const { bold: _bold, italic: _italic, strike: _strike, ...plain } = atom;
  if (!(atom.bold || atom.italic || atom.strike) || atom.code) {
    return [atom];
  }
  const { start, words, end } = MARK_EDGE_SPACES.exec(atom.value)!.groups!;
  return [
    { ...plain, value: start! },
    { ...atom, value: words! },
    { ...plain, value: end! },
  ].filter(({ value }) => value !== '');
}

/**
 * Atoms with no line break after the last of the others. Markdown has no hard line break at the end of
 * a block: it reads the backslash of one there as text (CommonMark 0.31, 6.7 Hard line breaks).
 */
const withoutEndLines = (atoms: readonly Atom[]): Atom[] =>
  atoms.slice(0, atoms.findLastIndex(({ line }) => !line) + 1);

/** Whether an atom is a line break, or spaces that no mark holds. */
const isBlank = ({ value, line, note, code, link }: Atom) =>
  line === true || (!note && !code && link === undefined && /^[ \t]*$/.test(value));

/** A paragraph's atoms: those that its block shows, and those at each side that it leaves out. */
interface ShownAtoms {
  start: Atom[];
  shown: Atom[];
  end: Atom[];
}

/**
 * A table cell's atoms, without the line breaks at its sides, nor the spaces past them. Markdown
 * leaves the spaces at the sides of a cell out of its text (GFM, Tables).
 */
function cellAtoms(atoms: Atom[]): ShownAtoms {
  const first = atoms.findIndex((atom) => !isBlank(atom));
  const words = first === -1 ? 0 : first;
  const from = atoms.slice(0, words).findLastIndex(({ line }) => line) + 1;
  const past = first === -1 ? 0 : atoms.findLastIndex((atom) => !isBlank(atom)) + 1;
  const ends = atoms.findIndex(({ line }, at) => at >= past && line === true);
  const to = ends === -1 ? atoms.length : ends;
  return { start: atoms.slice(0, from), shown: atoms.slice(from, to), end: atoms.slice(to) };
}

/** A paragraph's atoms, by whether its block shows them. Code shows each of its line breaks. */
function shownAtoms(paragraph: WrittenParagraph, roles: StyleRoles): ShownAtoms {
  const atoms = paragraph.text.flatMap((piece) => atomsOf(piece, roles));
  const { kind } = shapeOf(paragraph, roles);
  if (kind === 'cell') {
    return cellAtoms(atoms);
  }
  const shown = kind === 'code' ? atoms : withoutEndLines(atoms);
  return { start: [], shown, end: atoms.slice(shown.length) };
}

/** The line breaks at the sides of a paragraph that its block leaves out. */
export function sideLines(
  paragraph: WrittenParagraph,
  roles: StyleRoles,
): Pick<ShownAtoms, 'start' | 'end'> {
  const { start, end } = shownAtoms(paragraph, roles);
  return { start, end };
}

/** What stands for a line break inside a table cell, which Markdown writes on one line. */
const CELL_SPACE: Atom = { value: ' ' };

/** Atoms as a block of this shape shows them: a cell on one line, and code as its words alone. */
function atomsShown(atoms: Atom[], { kind }: BlockShape): Atom[] {
  if (kind === 'code') {
    const words = atoms.map(({ value, line }) => (line ? LINE : { value }));
    return joined(words).filter(({ value }) => value !== '');
  }
  const shown = kind === 'cell' ? atoms.map((atom) => (atom.line ? CELL_SPACE : atom)) : atoms;
  return joined(joined(shown).flatMap(unmarkedEdges));
}

function blockOf(paragraph: WrittenParagraph, roles: StyleRoles): TextBlock {
  const shape = shapeOf(paragraph, roles);
  return { kind: 'text', shape, atoms: atomsShown(shownAtoms(paragraph, roles).shown, shape) };
}

/** Each paragraph's block, by the paragraph, which never changes once made, and the roles it took. */
const keptBlocks = new WeakMap<WrittenParagraph, { roles: StyleRoles; block: TextBlock }>();

/** A paragraph's block, made once for as long as the roles stay the same. */
export function keptBlock(paragraph: WrittenParagraph, roles: StyleRoles) {
  const held = keptBlocks.get(paragraph);
  if (held && same(held.roles, roles)) {
    return held.block;
  }
  const block = blockOf(paragraph, roles);
  keptBlocks.set(paragraph, { roles, block });
  return block;
}

/** A document's paragraphs as Markdown's blocks. */
export const paragraphBlocks = (paragraphs: WrittenParagraph[], roles: StyleRoles) =>
  paragraphs.map((paragraph) => keptBlock(paragraph, roles));

/** Whether an atom is the place of a note that Markdown does not show. */
const isPlace = ({ note, footnote }: Atom) => note === true && !footnote;

/** Whether a piece is a picture with a name: one that the document stores, or links by its path. */
export const isPictured = ({ note, text }: Inline) =>
  (note === 'picture' || note === 'image') && text !== '';

/** A paragraph's block, with the name of each picture at its place. */
export function namedBlock(paragraph: WrittenParagraph, roles: StyleRoles): TextBlock {
  const block = keptBlock(paragraph, roles);
  const held = paragraph.text.filter(({ note }) => note !== undefined && note !== 'footnote');
  if (!held.some(isPictured) || block.atoms.filter(isPlace).length !== held.length) {
    return block;
  }
  const names = held.values();
  const named = (atom: Atom): Atom => {
    const piece = isPlace(atom) ? names.next().value : undefined;
    return piece && isPictured(piece) ? { ...atom, name: piece.text } : atom;
  };
  return { ...block, atoms: block.atoms.map(named) };
}

/**
 * A document's paragraphs as the blocks that a person reads: the place of a picture has its name, and
 * the first row of a table has the alignment of each column.
 */
export const shownBlocks = (paragraphs: WrittenParagraph[], roles: StyleRoles): TextBlock[] =>
  paragraphs.map((paragraph) => ({
    ...namedBlock(paragraph, roles),
    ...shownAlignment(paragraph),
  }));

/** A document's paragraphs as Markdown, as `shownBlocks` shows them. */
export const paragraphsMarkdown = (paragraphs: WrittenParagraph[], roles: StyleRoles) =>
  writeMarkdown(shownBlocks(paragraphs, roles), roles.listMark);
