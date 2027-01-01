/** A layout's text as pieces, its fixed text as written and the rest as any text. */
import { readPlaceholders } from '../compile/placeholder-syntax.ts';
import type { Placeholder } from '../compile/placeholder-syntax.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { imageAddress } from '../document/compiled-images.ts';
import type { ImageName, Mark } from '../rtf/bound-marks.ts';
import type { TextPart } from './text-parts.ts';

/** The name of a title's hashes, whose number is the item's level. */
export const HASHES = 'hashes';

/** What a layout writes in one place of a section. */
export type LayoutPart =
  | TextPart
  /** The item's parts: any text. */
  | { kind: 'parts' }
  /** As many hashes as the title starts with, which close its heading. */
  | { kind: 'again' };

/** What a layout's own text writes, with nothing of the item's parts or its heading. */
export interface OwnPiece extends Piece {
  part: TextPart;
}

/** One piece of what a layout writes. */
export interface Piece {
  /** What it writes. */
  part: LayoutPart;
  /** Whether it is a mark: fixed text that shows something, or a title's hashes. */
  mark: boolean;
  /** Whether it holds the item's parts, which no section's opening can see past. */
  parts?: boolean;
  /** Whether it is a heading title's hashes. */
  hashes?: boolean;
  /** The text that it writes as it stands, where it is fixed text. */
  text?: string;
  /** Whether a `<$title>` placeholder writes it: the item's title. */
  placed?: boolean;
  /** Whether it is the title line's title. */
  title?: boolean;
  /** Whether it is the label that the compile gives a heading for links. */
  label?: boolean;
}

/** Whether fixed text shows something to a reader: more than spaces and line breaks. */
export const showsText = (text: string) => text.trim() !== '';

/** Text that the compile writes as it stands, its placeholders as written, as pieces. */
export function fixed(text: string): OwnPiece[] {
  return readPlaceholders(text).map((part) =>
    part.kind === 'text'
      ? {
          part: { kind: 'text', text: part.text },
          mark: showsText(part.text),
          text: part.text,
        }
      : {
          part: { kind: 'line' },
          mark: false,
          ...(isTitle(part) ? { placed: true } : {}),
        },
  );
}

/** The name of the number in a heading's label, where only a document link gives it one. */
export const LABEL_NUMBER = 'labelNumber';

/** What a heading's label starts with, before its number. */
export const LABEL_START = 'ref';

/**
 * A title suffix as pieces. The compile writes the label of a heading after the suffix's text on the
 * heading's line.
 *
 * @param text - The suffix.
 * @param isLinked - Whether only a document link to the heading gives it a label.
 */
export function labelledSuffix(text: string, isLinked: boolean): Piece[] {
  const [line = ''] = text.split('\n', 1);
  if (line === '') {
    return fixed(text);
  }
  const digits: TextPart = {
    kind: 'some',
    of: 'digits',
    ...(isLinked ? { name: LABEL_NUMBER } : {}),
  };
  const label: TextPart = {
    kind: 'either',
    ways: [[{ kind: 'text', text: ` [${LABEL_START}` }, digits, { kind: 'text', text: ']' }], []],
  };
  return [
    ...fixed(line),
    { part: label, mark: false, label: true },
    ...fixed(text.slice(line.length)),
  ];
}

/** Pieces with each run of fixed text one piece, so that a mark is the whole text. */
function joined<Each extends Piece>(pieces: readonly Each[]): (Each | OwnPiece)[] {
  const runs: (Each | OwnPiece)[] = [];
  for (const piece of pieces) {
    const last = runs.at(-1);
    if (last?.text !== undefined && piece.text !== undefined) {
      runs.splice(-1, 1, ...fixed(`${last.text}${piece.text}`));
    } else {
      runs.push(piece);
    }
  }
  return runs;
}

/** What a document link writes after its words: a reference to a heading, or a file. */
const LINK_END: TextPart = {
  kind: 'either',
  ways: [
    [{ kind: 'text', text: '(' }, { kind: 'line' }, { kind: 'text', text: ')' }],
    [{ kind: 'text', text: '[' }, { kind: 'line' }, { kind: 'text', text: ']' }],
  ],
};

/** The label that the end of a compile gives a picture with no name of its own. */
const GIVEN_NAME: OwnPiece = { part: { kind: 'some', of: 'name' }, mark: false };

/** The file that the end of a compile gives such a picture. */
const GIVEN_FILE: OwnPiece = { part: { kind: 'line' }, mark: false };

/** The number that the end of a compile adds to the label of an image that comes again. */
const IMAGE_NUMBER: OwnPiece = {
  part: {
    kind: 'either',
    ways: [
      [],
      [
        { kind: 'text', text: '-' },
        { kind: 'some', of: 'digits' },
      ],
    ],
  },
  mark: false,
};

/** The name of an image as pieces: its file, or any label that the compile can give it. */
function imagePieces({ image: { name, file, unnamed }, as }: ImageName): OwnPiece[] {
  if (as !== 'label') {
    return unnamed ? [GIVEN_FILE] : fixed(as === 'file' ? file : imageAddress({ file }));
  }
  return unnamed ? [GIVEN_NAME] : [...fixed(name), IMAGE_NUMBER];
}

/** A range of a layout's text that the compile writes in a way of its own, by its place there. */
interface Written {
  start: number;
  end: number;
  /** The pieces that stand for the range. */
  pieces: () => OwnPiece[];
}

/** A document link as a piece: its words, in a link to any place, or alone where it goes nowhere. */
function linkPiece(words: readonly OwnPiece[]): OwnPiece {
  const parts = words.map(({ part }) => part);
  return {
    part: {
      kind: 'either',
      ways: [[{ kind: 'text', text: '[' }, ...parts, { kind: 'text', text: ']' }, LINK_END], parts],
    },
    mark: words.some(({ mark }) => mark),
  };
}

/** A layout's text between two places with its links as `linkPiece`. */
function piecesIn(
  text: string,
  marks: readonly Mark[],
  { start: from, end: to }: { start: number; end: number },
): OwnPiece[] {
  const edges = marks.filter(ofKind('link')).toSorted((a, b) => a.start - b.start);
  const links = edges.flatMap((open, at): Written[] => {
    const close = edges[at + 1];
    if (open.edge !== 'open' || close === undefined || open.plain) {
      return [];
    }
    const others = marks.filter((mark) => mark !== open && mark !== close);
    const words = { start: open.end, end: close.start };
    return [
      {
        start: open.start,
        end: close.end,
        pieces: () => [linkPiece(piecesIn(text, others, words))],
      },
    ];
  });
  const names = marks
    .filter(ofKind('image'))
    .map((image): Written => ({ ...image, pieces: () => imagePieces(image) }));
  const pieces: OwnPiece[] = [];
  let last = from;
  // The outer of two ranges comes first, and writes the inner one.
  const ranges = [...links, ...names].toSorted((a, b) => a.start - b.start);
  for (const { start, end, pieces: written } of ranges) {
    if (start >= last && end <= to) {
      pieces.push(...fixed(text.slice(last, start)), ...written());
      last = end;
    }
  }
  return joined([...pieces, ...fixed(text.slice(last, to))]);
}

/**
 * A layout's text, with its document links to any place, and its images under any name that the
 * compile can give them.
 */
export const ownTextPieces = (text: string, marks: readonly Mark[] = []): OwnPiece[] =>
  piecesIn(text, marks, { start: 0, end: text.length });

/** Whether a placeholder writes the item's title as it stands: `<$title>`, not escaped. */
const isTitle = (part: Placeholder) =>
  part.name === 'title' && part.argument.length === 0 && part.slashes !== 1;
