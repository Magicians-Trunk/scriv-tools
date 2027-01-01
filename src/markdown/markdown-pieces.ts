/**
 * A block's atoms as a paragraph's pieces. What Markdown does not show of the paragraph that the
 * block was comes from that paragraph: its notes, and the looks of the words that stay.
 */
import { matches } from '../compare/diff.ts';
import type { Match } from '../compare/diff.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { linkAddress, linkTarget } from '../rtf/link-target.ts';
import { LINE_BREAK, same } from '../rtf/rich-text.ts';
import { isFenceLine } from './fence-words.ts';
import { lookedText, shownLooks, standsForLook } from './look-styles.ts';
import type { LookStyles } from './look-styles.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import { MARK_EDGE_SPACES } from './markdown-spaces.ts';
import { isPictured, shapeOf } from './paragraph-blocks.ts';
import type { StyleRoles } from './style-mapping.ts';
import { unshownNotes } from './unshown-notes.ts';
import type { UnshownNote } from './unshown-notes.ts';

/** What to say of a note's place written where the paragraph has no note to hold there. */
const ONLY_ADDED =
  'Markdown can add only a footnote, picture, ![text](scrivener:annotation) or ![text](scrivener:preserved).';
/**
 * What to say of a note Markdown shows only as a place, which a Markdown without it must not
 * delete.
 */
export const HIDDEN_NOTE =
  "The change removes a footnote or annotation that Markdown doesn't show.";

/** What to say of the place of a picture that the paragraph does not hold. */
const noPicture = (name: string) =>
  `This paragraph holds no picture "${name}". Markdown can't rename, copy or move a picture that the document holds.`;

/** Says whether Markdown shows a piece only as a place, which names none of what it holds. */
export type IsHidden = (piece: Inline) => boolean;

/**
 * Which notes of some paragraphs their Markdown shows only as a place. `shown` is that Markdown's
 * pieces, where a person typed it: a note or picture that it adds shows by its own words there, so the
 * person sees it go.
 */
export function hiddenIn(before: WrittenParagraph[], shown: readonly Atom[]): IsHidden {
  const notes = before.flatMap(({ text }) => text.filter(({ note }) => note !== undefined));
  const byWords = new Set<Inline>();
  for (const { value, image, added } of shown.filter((atom) => atom.image || atom.added)) {
    const kind = image ? 'picture' : added;
    const piece = notes.find(
      (each) => each.note === kind && each.text === value && !byWords.has(each),
    );
    if (piece) {
      byWords.add(piece);
    }
  }
  for (const { name } of shown.filter((atom) => atom.name !== undefined)) {
    const piece = notes.find(
      (each) => isPictured(each) && each.text === name && !byWords.has(each),
    );
    if (piece) {
      byWords.add(piece);
    }
  }
  return (piece) => piece.note !== undefined && piece.note !== 'footnote' && !byWords.has(piece);
}

/** How many pictures of a paragraph a block names, that its Markdown does not show as a place alone. */
function picturesNamed(
  { text }: Pick<WrittenParagraph, 'text'>,
  { atoms }: Pick<TextBlock, 'atoms'>,
  isHidden: IsHidden,
) {
  const names = new Set(atoms.map(({ name }) => name));
  return text.filter((piece) => isPictured(piece) && !isHidden(piece) && names.has(piece.text))
    .length;
}

/** How many notes shown only as places a paragraph held and a block has places for. */
export const notePlaces = (
  { text }: Pick<WrittenParagraph, 'text'>,
  { atoms }: Pick<TextBlock, 'atoms'>,
  isHidden: IsHidden,
) =>
  Math.min(text.filter(isHidden).length, atoms.filter(({ note }) => note).length) +
  picturesNamed({ text }, { atoms }, isHidden);
/** Whether an atom is words, and no note or picture. */
const isWords = ({ note, image, added }: Atom) => !note && !image && !added;

/** A block's words, by which the form lines it up with the paragraph it came from. */
export const wordsOf = ({ atoms }: TextBlock) => atoms.map(({ value }) => value).join('');

/**
 * What Markdown has no way to show of a piece: its character style, unless it stands for a look, its
 * underline, that it is a superscript or a subscript, and the bold, italic and
 * strike of a space at its edge, which shows outside the marks.
 */
interface Unshown extends Pick<
  Inline,
  'style' | 'underline' | 'strike' | 'bold' | 'italic' | 'script' | 'link'
> {
  /** It is a line break: one beside other text of its piece, or in a piece of breaks alone. */
  line?: 'beside' | 'alone';
  /** The footnote that shows as words of code. */
  footnote?: Inline;
}

/** The pieces of a paragraph whose words its Markdown shows as its own: in code, its footnotes too. */
const wordedPieces = ({ text }: WrittenParagraph, isCode: boolean, isUnshown: IsHidden) =>
  text.filter((piece) => !piece.note || (isCode && piece.note === 'footnote' && !isUnshown(piece)));

/** The words of a paragraph's pieces as its Markdown shows them. A table cell shows a line break as a space. */
function shownWords(pieces: readonly Pick<Inline, 'text'>[], { cell }: WrittenParagraph): string {
  const words = pieces.map(({ text }) => text).join('');
  return cell ? words.replaceAll(LINE_BREAK, ' ') : words;
}

/** Every look of a piece. */
const wholeLook = ({
  text: _text,
  note: _note,
  links: _links,
  placeholder: _placeholder,
  size: _size,
  data: _data,
  key: _key,
  ...look
}: Inline): Unshown => look;

/** A piece's style, but for the one of what a fence says. That is the line's, and no look of its words. */
const wordStyle = ({ style }: Inline): Pick<Unshown, 'style'> =>
  style === undefined || isFenceLine(style) ? {} : { style };

/** Every look of code. */
function codeLook(piece: Inline): Unshown {
  const { style: _style, ...look } = wholeLook(piece);
  return { ...look, ...wordStyle(piece) };
}

/** What Markdown does not show of a line break in a piece: every look of it. */
const breakLook = (piece: Inline): Unshown => ({
  ...wholeLook(piece),
  line: piece.text.replaceAll(LINE_BREAK, '') === '' ? 'alone' : 'beside',
});

/** Whether an atom is no line break. */
const isText = ({ line }: Atom) => !line;

/**
 * A look without the link or the code style that a line break has with the text beside it, where that
 * text no longer has it.
 *
 * @param place - The place in `atoms` of the atom that the character is in.
 */
function lookBeside(
  look: Unshown,
  atoms: readonly Atom[],
  place: number,
  { codeSpan, looks }: StyleRoles,
): Unshown {
  const { link, style, line, ...rest } = look;
  if (line !== 'beside') {
    return look;
  }
  const beside = [
    atoms.slice(0, place).findLast(isText),
    atoms[place],
    atoms.slice(place + 1).find(isText),
  ];
  const has = (is: (atom: Atom) => boolean) =>
    beside.some((atom) => atom !== undefined && is(atom));
  const keepsLink = link !== undefined && has((atom) => atom.link === linkAddress(link));
  const keepsStyle = standsForLook(style, looks)
    ? has((atom) => [...shownLooks({ style: style! }, looks)].every((each) => atom[each]))
    : style !== codeSpan || has(({ code }) => code === true);
  return {
    ...rest,
    line,
    ...(keepsLink ? { link } : {}),
    ...(style !== undefined && keepsStyle ? { style } : {}),
  };
}

/**
 * What Markdown does not show at each place in a paragraph's text, for the words that stay to
 * keep. A place is one of a string's own units, of which an emoji takes two. The spaces at the
 * edges of each line of a piece show outside its marks, so their bold, italic and strike are kept too.
 */
const unshownLooks = (
  worded: readonly Inline[],
  { codeSpan, looks }: StyleRoles,
  isCode: boolean,
): Unshown[] =>
  worded.flatMap((piece) => {
    const { text: words, style, underline, strike, bold, italic, script } = piece;
    if (isCode) {
      const look = piece.note ? { footnote: piece } : codeLook(piece);
      return Array.from({ length: words.length }, () => look);
    }
    const isLook = standsForLook(style, looks);
    const unshown: Unshown = {
      ...(style === codeSpan || isLook ? {} : wordStyle(piece)),
      ...(underline ? { underline } : {}),
      ...(script ? { script } : {}),
    };
    const edge: Unshown = {
      ...unshown,
      ...(isLook ? { style: style! } : {}),
      ...(bold ? { bold } : {}),
      ...(italic ? { italic } : {}),
      ...(strike ? { strike } : {}),
    };
    return words.split(LINE_BREAK).flatMap((line, at) => {
      const { start, end } = MARK_EDGE_SPACES.exec(line)!.groups!;
      const kept = Array.from({ length: line.length }, (_unit, place) =>
        place < start!.length || place >= line.length - end!.length ? edge : unshown,
      );
      return at > 0 ? [breakLook(piece), ...kept] : kept;
    });
  });

/**
 * Stops a change to the words of a footnote in code, which its fence shows as code.
 *
 * @param worded - The pieces of the code whose words the fence shows.
 * @param runs - The characters that stayed, as `matches` gives them.
 */
function checkFootnotes(worded: readonly Inline[], runs: readonly Match[]): void {
  let from = 0;
  for (const { note, text } of worded) {
    const to = from + text.length;
    if (note && !runs.some(({ a, length }) => a <= from && to <= a + length)) {
      throw new EditError(HIDDEN_NOTE);
    }
    from = to;
  }
}

/** A piece's looks, each by the style that stands for it, where the project has one. */
function inLookStyle(piece: Omit<Inline, 'text'>, looks: LookStyles): Omit<Inline, 'text'> {
  const { bold: _bold, italic: _italic, strike: _strike, style, ...rest } = piece;
  return { ...rest, ...lookedText(shownLooks(piece, looks), style, looks) };
}

const NOTHING: Unshown = {};

/** What a paragraph gives the words that it still has. */
interface Kept {
  /** What Markdown does not show of each character that stayed, by its place among the new words. */
  kept: ReadonlyMap<number, Unshown>;
  /** The notes that the Markdown does not show, in order. */
  waiting: UnshownNote[];
}

/** What a new paragraph takes from the one that it was: nothing. */
const NEW: Kept = { kept: new Map(), waiting: [] };

/** What the paragraph that some atoms were gives the words that stayed. */
function keptOf(
  atoms: readonly Atom[],
  was: WrittenParagraph,
  roles: StyleRoles,
  isUnshown: IsHidden,
): Kept {
  const isCode = shapeOf(was, roles).kind === 'code';
  const worded = wordedPieces(was, isCode, isUnshown);
  const unshown = unshownLooks(worded, roles, isCode);
  const words = shownWords(worded, was);
  const now = atoms.filter(isWords).map((atom) => ({ text: atom.line ? LINE_BREAK : atom.value }));
  const value = shownWords(now, was);
  const runs = matches(words, value);
  checkFootnotes(worded, runs);
  const kept = new Map<number, Unshown>();
  for (const { a, b, length } of runs) {
    for (let at = 0; at < length; at += 1) {
      kept.set(b + at, unshown[a + at]!);
    }
  }
  // A footnote that shows as words of code takes up places as words do.
  const text = was.text.map((piece) => (worded.includes(piece) ? { text: piece.text } : piece));
  return { kept, waiting: unshownNotes({ text }, isUnshown, words, value, runs) };
}

/**
 * The note that each place among some atoms holds. A place with a picture's name holds that picture,
 * and each other place holds the next note in turn.
 */
function heldNotes(
  atoms: readonly Atom[],
  was: WrittenParagraph | undefined,
  isHidden: IsHidden,
): Map<Atom, Inline> {
  const left = [...(was?.text ?? [])];
  const places = atoms.filter(({ note, footnote }) => note && !footnote);
  const held = new Map<Atom, Inline>();
  for (const atom of places.filter(({ name }) => name !== undefined)) {
    const at = left.findIndex((piece) => isPictured(piece) && piece.text === atom.name);
    if (at < 0) {
      throw new EditError(noPicture(atom.name!));
    }
    held.set(atom, left.splice(at, 1)[0]!);
  }
  const others = left.filter(isHidden);
  for (const atom of places.filter(({ name }) => name === undefined)) {
    const piece = others.shift();
    if (!piece) {
      throw new EditError(ONLY_ADDED);
    }
    held.set(atom, piece);
  }
  return held;
}

/**
 * Atoms as pieces, each note Markdown shows only as a place the one the paragraph held in its
 * turn, or the picture of the place's name, and all else from the Markdown. A place with no note to hold stops. A note that the Markdown
 * does not show at all, by `isUnshown`, stays between the words that it stands between.
 */
export function piecesOf(
  atoms: Atom[],
  was: WrittenParagraph | undefined,
  roles: StyleRoles,
  isHidden: IsHidden,
  isUnshown: IsHidden,
): Inline[] {
  const held = heldNotes(atoms, was, isHidden);
  const { kept, waiting } = was ? keptOf(atoms, was, roles, isUnshown) : NEW;
  let offset = 0;
  let notes = 0;
  const pieces: Inline[] = [];
  // White space that a look goes on across stays a piece of its own, since words can take a style.
  let wasGap = false;
  /** Puts in each note waiting that `isNext` lets in. */
  const putIn = (isNext: (note: UnshownNote) => boolean) => {
    while (waiting[0] && isNext(waiting[0])) {
      pieces.push(waiting.shift()!.piece);
    }
  };
  for (const [place, atom] of atoms.entries()) {
    if (!isWords(atom)) {
      putIn(({ at, after }) => at < offset || (at === offset && after <= notes));
      notes += 1;
    }
    if (atom.image) {
      pieces.push({ text: atom.value, note: 'picture' });
      continue;
    }
    if (atom.added) {
      pieces.push({ text: atom.value, note: atom.added });
      continue;
    }
    if (atom.footnote) {
      const { value: text, links } = atom;
      pieces.push({ text, note: 'footnote', ...(links === undefined ? {} : { links }) });
      continue;
    }
    if (atom.note) {
      pieces.push(held.get(atom)!);
      continue;
    }
    const look = {
      ...(atom.bold ? { bold: atom.bold } : {}),
      ...(atom.italic ? { italic: atom.italic } : {}),
      ...(atom.strike ? { strike: atom.strike } : {}),
      ...Object.fromEntries((atom.gap ?? []).map((each) => [each, true as const])),
      ...(atom.link === undefined ? {} : { link: linkTarget(atom.link) }),
    };
    for (const character of atom.line ? LINE_BREAK : atom.value) {
      putIn(({ at }) => at <= offset);
      const unseen = lookBeside(kept.get(offset) ?? NOTHING, atoms, place, roles);
      const { style: heldStyle, line, footnote, ...hiddenLooks } = unseen;
      if (footnote) {
        offset += character.length;
        if (pieces.at(-1) !== footnote) {
          pieces.push(footnote);
        }
        continue;
      }
      const shownText = line ? LINE_BREAK : character;
      const style = atom.code ? roles.codeSpan : (atom.style ?? heldStyle);
      const all = { ...look, ...hiddenLooks, ...(style === undefined ? {} : { style }) };
      // White space in a look has no style of its own, whose marks would stand right beside it.
      const isGap = atom.gap !== undefined && style === undefined;
      const piece = roles.looks && !isGap ? inLookStyle(all, roles.looks) : all;
      offset += character.length;
      const last = pieces.at(-1);
      const isJoined = isGap === wasGap;
      wasGap = isGap;
      if (last && !last.note && isJoined && same({ ...last, text: '' }, { ...piece, text: '' })) {
        last.text += shownText;
      } else {
        pieces.push({ ...piece, text: shownText });
      }
    }
  }
  putIn(() => true);
  return pieces;
}
