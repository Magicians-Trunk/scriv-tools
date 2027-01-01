/** The kinds of change that the compile makes to a file that comes in and goes out with no edit. */
import { FORM_NAMES } from './written-forms.ts';
import type { Written } from './written-otherwise.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { Form } from './written-marks.ts';
import { LOST_LINE, MORE_LINE } from './written-ends.ts';
import { BYTE_ORDER_LEFT, LINE_ENDS_LEFT } from './markdown-files.ts';

/** A kind of change, by its name. */
export type ChangeKind =
  | Form
  | 'lastLineLost'
  | 'lastLineAdded'
  | 'byteOrder'
  | 'lineEnds'
  /** Any other, which the words on the file name. */
  | 'other';

/** A change of one kind that the compile makes to a file. */
export interface FileChange {
  /** What the compile does to the lines. */
  kind: ChangeKind;
  /** The lines of the file that change, from 1. None for a change that no line shows. */
  lines: readonly number[];
}

/** What a bullet becomes, by the mark of the compile's style. */
const BULLETS: Record<Required<MarkdownStyle>['listMark'], string> = {
  '*': 'A bullet becomes a star.',
  '-': 'A bullet becomes a dash.',
  '+': 'A bullet becomes a plus sign.',
};

/** What a kind does to a file, in plain words, and whether a reader sees the same document. */
interface KindWords {
  says: string;
  keepsMeaning: boolean;
}

/** The words of each kind, but for those that the compile's style gives. */
const CHANGE_KINDS: Record<ChangeKind, KindWords> = {
  items: {
    says: 'The items of a list get another mark or indent.',
    keepsMeaning: true,
  },
  unmarked: { says: 'An empty line in a quote gets a quote mark.', keepsMeaning: true },
  parted: { says: 'A quote gets an empty line more in it.', keepsMeaning: true },
  marked: { says: 'An empty line after a quote gets a quote mark.', keepsMeaning: true },
  separators: { says: 'What stands between two sections changes.', keepsMeaning: false },
  sections: { says: 'One more empty line comes before a heading.', keepsMeaning: true },
  fewer: { says: 'Empty lines go away.', keepsMeaning: true },
  more: { says: 'An empty line comes between two blocks of text.', keepsMeaning: true },
  tightened: { says: 'The empty lines between the items of a list go away.', keepsMeaning: true },
  spaces: { says: 'Spaces at the start or the end of a line go away.', keepsMeaning: true },
  hardBreaks: { says: 'Two spaces come at the end of a line.', keepsMeaning: true },
  quotes: { says: 'One space comes after a quote mark.', keepsMeaning: true },
  bareQuotes: {
    says: 'The space after a quote mark on an empty line goes away.',
    keepsMeaning: true,
  },
  levels: { says: 'A heading gets another level.', keepsMeaning: false },
  wraps: {
    says: 'A paragraph that you typed over several lines becomes one long line.',
    keepsMeaning: true,
  },
  headings: {
    says: 'A heading gets other marks. It starts with number signs.',
    keepsMeaning: true,
  },
  tables: {
    says: 'A table gets other spaces, or other dashes under its heading.',
    keepsMeaning: true,
  },
  cellSpaces: {
    says: 'A no-break space, or another wide space, at the start of a table cell goes away.',
    keepsMeaning: false,
  },
  code: { says: 'A block of code gets other marks around it.', keepsMeaning: true },
  looks: { says: 'Bold or italic text gets other marks around it.', keepsMeaning: true },
  lostLooks: {
    says: 'Bold or italic text loses its marks, and becomes plain.',
    keepsMeaning: false,
  },
  links: { says: 'A link gets its address right after its words.', keepsMeaning: true },
  lostLinks: { says: 'A link loses its address, and becomes plain text.', keepsMeaning: false },
  escapes: {
    says: 'A backslash comes before a mark, which then shows as text.',
    keepsMeaning: false,
  },
  unended: { says: 'The text that ends a style comes after more paragraphs.', keepsMeaning: false },
  moved: { says: 'A footnote moves to the end of the file.', keepsMeaning: true },
  noteSpaces: { says: 'One space comes after the label of a footnote.', keepsMeaning: true },
  footnotes: { says: 'A footnote gets another label.', keepsMeaning: true },
  punctuation: {
    says: 'Curly quotes, dashes and ellipses become plain characters.',
    keepsMeaning: false,
  },
  unescaped: { says: 'The backslash before a placeholder goes away.', keepsMeaning: false },
  layoutTexts: {
    says: 'The text of a section layout comes around a section.',
    keepsMeaning: false,
  },
  lastLineLost: { says: 'The line break at the end of the file goes away.', keepsMeaning: true },
  lastLineAdded: { says: 'The file gets a line break at its end.', keepsMeaning: true },
  byteOrder: {
    says: 'The hidden mark at the start of the file, which some Windows editors write, goes away.',
    keepsMeaning: true,
  },
  lineEnds: {
    says: 'The line breaks change from those of Windows to those of macOS and Linux.',
    keepsMeaning: true,
  },
  other: { says: 'Something else changes. The list of files says what.', keepsMeaning: false },
};

/** What a kind does to a file that compiles in a style. */
export function kindWords(kind: ChangeKind, markdown: MarkdownStyle = {}): KindWords {
  const { says, keepsMeaning } = CHANGE_KINDS[kind];
  const { listMark, leftColons } = { ...SCRIVENER_STYLE, ...markdown };
  switch (kind) {
    case 'items':
      return { says: `${says} ${BULLETS[listMark]}`, keepsMeaning };
    case 'tables': {
      const sides = leftColons
        ? 'A column that names no side lines up on the left.'
        : 'A column that lines up on the left names no side.';
      return { says: `${says} ${sides}`, keepsMeaning };
    }
    default:
      return { says, keepsMeaning };
  }
}

/** The kinds that a whole text of the review names, by that text. */
const BY_WORDS: ReadonlyMap<string, ChangeKind> = new Map([
  [LOST_LINE, 'lastLineLost'],
  [MORE_LINE, 'lastLineAdded'],
  [BYTE_ORDER_LEFT, 'byteOrder'],
  [LINE_ENDS_LEFT, 'lineEnds'],
]);

/**
 * The kinds of change in a file, each once.
 *
 * @param written - What the compile writes otherwise in it.
 * @param linesBefore - How many lines the file has before the Markdown that the forms count from.
 * @param left - What the read of the file leaves out of it, in words.
 */
export function changesOf(
  { forms, constructs, others }: Written,
  linesBefore: number,
  left: readonly string[],
): FileChange[] {
  const named = [...constructs, ...others, ...left].map((words) => BY_WORDS.get(words) ?? 'other');
  return [
    ...FORM_NAMES.flatMap((kind): FileChange[] => {
      const lines = forms[kind]?.map((line) => line + linesBefore);
      return lines?.length ? [{ kind, lines }] : [];
    }),
    ...[...new Set(named)].map((kind) => ({ kind, lines: [] })),
  ];
}
