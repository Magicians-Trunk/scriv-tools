/** The formatting in effect at a place in a document's RTF, between its paragraphs. */
export interface Formatting {
  /** The character formatting runs written here take. */
  character: CharacterFormat;
  /** Missing before the first `\pard`. */
  paragraph?: ParagraphFormat;
  /** How many characters a reader skips after a `\u` (`\uc`). */
  unicodeSkip: number;
}

/**
 * A document's rich text, as macOS holds it: paragraphs of runs, each run with its character
 * formatting and each paragraph with its own, and the document's settings. Fonts and colours
 * are values here. The RTF's tables of them are the writer's business.
 */
export interface RichDocument<Content = Run[]> {
  /** Its document-wide settings, written in its opening group. */
  settings: DocumentSettings;
  /** The document's fonts and colours in the order its RTF lists them, used or not. */
  fonts: Font[];
  /** `null` for the automatic colour, the table's empty first entry. */
  colors: (Color | null)[];
  /** The lists the document's list items belong to, and the overrides (`\ls`) that name them. */
  lists: ListDefinition[];
  /** The list overrides its list items name with `\ls`, in the order its RTF lists them. */
  listOverrides: ListOverride[];
  /** Its paragraphs, in order. */
  paragraphs: RichParagraph<Content>[];
}

/** Document-wide settings (`\deftab720`, `\paperw12240`…), by control word. */
export type DocumentSettings = Record<string, number | true>;

/** A font in a document's font table. */
export interface Font {
  /** Its name, such as `Helvetica`. */
  name: string;
  /** `nil`, `swiss`, `roman`, `modern`, `script`, `decor` or `tech`. */
  family: string;
  /** Its character set (`\fcharset`), which says how its text's code page bytes read. */
  charset?: number;
  /** Other words of the font's entry (`\fprq2`), by word. */
  other?: Record<string, number | true>;
}

/** A colour by its 8-bit components, and its exact colour space and values, when given. */
export interface Color {
  /** Its red, from 0 to 255 (`\red`). */
  red: number;
  /** Its green, from 0 to 255 (`\green`). */
  green: number;
  /** Its blue, from 0 to 255 (`\blue`). */
  blue: number;
  /** `\csgenericrgb\c33333\c66667\c100000`: the space, and each `\c` value. */
  expanded?: {
    /** The colour space's word, such as `csgenericrgb`. */
    space: string;
    /** Each `\c` value, in order. */
    values: number[];
  };
}

/** An embedded picture: its RTF as written, and the file name that an export gives it. */
export interface Picture {
  /** The picture's RTF, written back as the reader read it. */
  rtf: string;
  /** The file name its RTF gives (`\nisusfilename`), when it gives one. */
  name?: string;
  /** `jpg`, `png` or `pdf`, as its RTF names the kind of picture. */
  extension?: string;
}

/** The character that stands for an embedded picture in a run's text. */
export const PICTURE_CHARACTER = '\uFFFC';

/** A line through or under text, as RTF writes one. */
export interface DrawnLine {
  /** The word that draws it, such as `ul`, `uldb` or `strike`. `none` for one turned off. */
  style: string;
  /** The number written with its word, if any: Scrivener's `\striked1`. `0` turns it off. */
  parameter?: number;
  /** Its colour (`\ulc`, `\strikec`). `null` for the automatic colour. */
  color?: Color | null;
}

/** Whether a line draws: the writer writes one turned off too, and it draws nothing. */
export const isDrawn = (line: DrawnLine | undefined): line is DrawnLine =>
  line !== undefined && line.style !== 'none' && line.parameter !== 0;

/** A run's formatting. What it leaves out is the default. */
export interface CharacterFormat {
  /** Its font (`\f`). */
  font?: Font;
  /** In points. */
  size?: number;
  /** Bold (`\b`). `false` where `\b0` turns it off. */
  bold?: boolean;
  /** Italic (`\i`). `false` where `\i0` turns it off. */
  italic?: boolean;
  /** Its underline (`\ul` and the other underline words). */
  underline?: DrawnLine;
  /** A line through it (`\strike`, `\striked`). */
  strike?: DrawnLine;
  /** `null` for the automatic colour, `\cf0`. */
  color?: Color | null;
  /** Its background colour (`\cb`). `null` for the automatic colour. */
  background?: Color | null;
  /** Its highlight colour (`\highlight`). `null` for the automatic colour. */
  highlight?: Color | null;
  /** Character spacing, as `\expnd` (quarter points) and `\expndtw` (twips). */
  expand?: {
    /** `\expnd`, in quarter points. */
    quarterPoints: number;
    /** `\expndtw`, in twips. */
    twips: number;
  };
  /** Kerning (`\kerning`): the size in half points from which it kerns, 0 for none. */
  kerning?: number;
  /** Baseline offset in half points: up when positive. */
  baseline?: number;
  /** Superscript (`\super`) or subscript (`\sub`), or neither (`\nosupersub`). */
  script?: 'super' | 'sub' | 'none';
  /** Outlined (`\outl`). */
  outline?: boolean;
  /** The outline of its letters: `\strokewidth` and `\strokec`. */
  stroke?: {
    /** `\strokewidth`. */
    width?: number;
    /** `\strokec`. `null` for the automatic colour. */
    color?: Color | null;
  };
  /** Shadowed (`\shad`). */
  shadow?: boolean;
  /** A hyperlink field's instruction (`HYPERLINK "scrivlnk://…"`), or another field's. */
  field?: string;
  /** Set on the run that is an embedded picture. */
  picture?: Picture;
  /** Other character words, by word, as last set. */
  other?: Record<string, number | true>;
}

/** How a paragraph's lines line up. */
export type Alignment = 'left' | 'center' | 'right' | 'justified';

/** A paragraph's formatting. What it leaves out is the default. */
export interface ParagraphFormat {
  /** How its lines line up (`\ql`, `\qc`, `\qr`, `\qj`). */
  alignment?: Alignment;
  /** Its tab stops (`\tx`), in order. */
  tabs?: TabStop[];
  /** In twips. */
  defaultTab?: number;
  /** The left indent (`\li`), in twips. */
  leftIndent?: number;
  /** The first line's indent from the left indent (`\fi`), in twips. */
  firstIndent?: number;
  /** The right indent (`\ri`), in twips. */
  rightIndent?: number;
  /** The space before it (`\sb`), in twips. */
  spaceBefore?: number;
  /** The space after it (`\sa`), in twips. */
  spaceAfter?: number;
  /** `\sl`: line spacing in twips, and `\slmult`: whether it is a multiple of single. */
  lineSpacing?: {
    /** `\sl`, in twips. */
    twips: number;
    /** `\slmult`: 1 when the spacing is a multiple of single, 0 when it is exact. */
    multiple: number;
  };
  /** `\pardirnatural`: its writing direction follows its text. */
  naturalDirection?: boolean;
  /** `\partightenfactor`, as macOS writes it. */
  tightenFactor?: number;
  /** The list override (`\ls`) and level (`\ilvl`) of a list item. */
  list?: {
    /** The list override it names (`\ls`). */
    override: number;
    /** Its level in the list, from 0 (`\ilvl`). */
    level: number;
  };
  /** Inside a table, at this nesting depth (`\itap`). `\intbl` without `\itap` is depth 1. */
  table?: {
    /** The nesting depth (`\itap`). */
    depth: number;
    /** Whether its RTF says `\intbl`. */
    inTable: boolean;
  };
}

/** A list: its levels, from the outermost. */
export interface ListDefinition {
  /** Its ID (`\listid`), which list overrides name. */
  id: number;
  /** `\listtemplateid`. */
  templateId?: number;
  /** `\listhybrid`: a list whose levels each have a template of their own. */
  hybrid: boolean;
  /** Its name (`\listname`), empty when it has none. */
  name: string;
  /** Its levels, from the outermost. */
  levels: ListLevel[];
  /** Other words of the list, by word. */
  other?: Record<string, number | true>;
}

/** One level of a list. */
export interface ListLevel {
  /** How it numbers (`\levelnfc`): 0 decimal, 23 bullet, 255 none, and so on. */
  numberFormat: number;
  /** `\levelnfcn`, written beside `\levelnfc`. */
  numberFormatN?: number;
  /** How the marker lines up (`\leveljc`): 0 left, 1 centre, 2 right. */
  justification?: number;
  /** `\leveljcn`, written beside `\leveljc`. */
  justificationN?: number;
  /** What follows the marker (`\levelfollow`): 0 a tab, 1 a space, 2 nothing. */
  follow?: number;
  /** The number it starts at (`\levelstartat`). */
  startAt?: number;
  /** `\levelspace`. */
  space?: number;
  /** `\levelindent`. */
  indent?: number;
  /** macOS's marker format, such as `{decimal}.` or `{disc}`. */
  marker?: string;
  /** The marker's text: text, and the numbers of levels (from 0) where they go. */
  text: {
    /** `\leveltemplateid`. */
    templateId?: number;
    /** The marker's text, a level's number in place of each object. */
    parts: (
      | string
      | {
          /** The level whose number goes here, from 0. */
          level: number;
        }
    )[];
  };
  /** The marker's indent from the left indent (`\fi`), in twips. */
  firstIndent?: number;
  /** The level's left indent (`\li`), in twips. */
  leftIndent?: number;
  /** `\lin`: the left indent, for left-to-right text. */
  lineIndent?: number;
  /** Other words of the level (its marker's font and the like), by word. */
  other?: Record<string, number | true>;
}

/** A list override, which list items name with `\ls`. */
export interface ListOverride {
  /** The ID of the list it names (`\listid`). */
  listId: number;
  /** `\listoverridecount`. */
  count: number;
  /** The number list items name it by (`\ls`). */
  override: number;
}

/** A table row's layout, which macOS writes before the row's first paragraph. */
export interface TableRow {
  /** The table's nesting depth, `\itap`. */
  depth: number;
  /** `\taflags`. */
  flags?: number;
  /** Half the space between its cells (`\trgaph`), in twips. */
  gap?: number;
  /** Where its left edge is (`\trleft`), in twips. */
  left?: number;
  /** `\trautofit`: whether its cells fit their contents. */
  autofit?: boolean;
  /** `\lastrow`: it is its table's last row. */
  lastRow?: boolean;
  /** The row's borders (`\trbrdrt` and the like). */
  borders: Borders;
  /** Its cells' layouts, left to right. */
  cells: TableCell[];
  /** Other row words, by word. */
  other?: Record<string, number | true>;
}

/** A row's or cell's borders, by side. */
export interface Borders {
  /** The top border. */
  top?: Border;
  /** The left border. */
  left?: Border;
  /** The bottom border. */
  bottom?: Border;
  /** The right border. */
  right?: Border;
}

/** A border: its style word (`brdrnil`, `brdrs`…), width and colour. */
export interface Border {
  /** Its style word, such as `brdrs`, or `brdrnil` for none. */
  style?: string;
  /** Its width (`\brdrw`), in twips. */
  width?: number;
  /** Its colour (`\brdrcf`). `null` for the automatic colour. */
  color?: Color | null;
}

/** A cell's layout in its row. */
export interface TableCell {
  /** Where the cell's right edge is, in twips (`\cellx`). */
  right: number;
  /** How its contents line up from top to bottom (`\clvertalt`, `\clvertalc`, `\clvertalb`). */
  verticalAlign?: 'top' | 'center' | 'bottom';
  /** Its background colour (`\clcbpat`). `null` for the automatic colour. */
  background?: Color | null;
  /** `\clshdrawnil`: no shading. */
  noShading?: boolean;
  /** The cell's borders (`\clbrdrt` and the like). */
  borders: Borders;
  /** The space inside its edges, in twips. */
  padding: {
    /** `\clpadl`. */
    left?: number;
    /** `\clpadr`. */
    right?: number;
    /** `\clpadt`. */
    top?: number;
    /** `\clpadb`. */
    bottom?: number;
  };
  /**
   * How it merges: the first of cells merged across (`\clmgf`) or one of the rest (`\clmrg`),
   * the top of cells merged down (`\clvmgf`) or one below it (`\clvmrg`).
   */
  merge?: 'first' | 'rest' | 'top' | 'below';
  /** A preferred width: its value (`\clwWidth`) and units (`\clftsWidth`). */
  width?: {
    /** `\clwWidth`. */
    value?: number;
    /** `\clftsWidth`. */
    units?: number;
  };
  /** `\gaph`. */
  gap?: boolean;
  /** Other cell words, by word. */
  other?: Record<string, number | true>;
}

/** A tab stop. */
export interface TabStop {
  /** Where it is (`\tx`), in twips. */
  position: number;
  /** `tqr`, `tqc` or `tqdec`. Left when missing. */
  kind?: string;
}

/** How a line break inside a paragraph reads as text: Unicode's line separator. */
export const LINE_BREAK = '\u2028';

/** Text with one character formatting. */
export interface Run {
  /** Its text. A line break inside the paragraph reads as `LINE_BREAK`. */
  text: string;
  /** Its character formatting. */
  format: CharacterFormat;
}

/** A paragraph: its formatting, its text, and how it ends. */
export interface RichParagraph<Content = Run[]> {
  /** Its paragraph formatting. */
  format: ParagraphFormat;
  /** Its text: runs of formatted text, or the markup read from them. */
  content: Content;
  /** A list item's marker as the RTF writes it (`{\listtext\t1.\t}`), its runs. */
  marker?: Run[];
  /** How the paragraph ends: a paragraph mark, the end of a table cell, of a row too, or of the
   * document with no mark. The mark has a format of its own. */
  end: {
    /** What ends it: `\par`, `\cell`, `\row`, `\nestcell`, `\nestrow`, or the document's end. */
    kind: 'paragraph' | 'cell' | 'row' | 'nestcell' | 'nestrow' | 'document';
    /** The character formatting of its end mark. */
    format: CharacterFormat;
    /** `\lastrow`: the row this ends is its table's last. */
    lastRow?: true;
  };
  /** The layout of the table row this paragraph starts, written before it. */
  row?: TableRow;
  /** How its RTF wrote it where macOS writes it another way, which a new write keeps. */
  form?: ParagraphForm;
}

/**
 * Words a paragraph's RTF has that macOS leaves out: a `\pard` of its own where its layout is
 * the one before's, its list and level named again, its marker in code page bytes, not `\u`, and
 * character formatting it starts by setting again, as it already was.
 */
export interface ParagraphForm {
  /** It starts with a `\pard` though its layout is the paragraph before's. */
  pard?: true;
  /** It names its list and level though the paragraph before named the same. */
  list?: true;
  /** Its RTF writes its list marker in code page bytes, not `\u`. */
  bytes?: true;
  /** The character formatting it sets again at its start, though the text already had it. */
  restated?: (keyof CharacterFormat)[];
}

/** How many of an object's keys hold something: one that holds nothing counts as none, as in JSON. */
const heldKeys = (value: object) =>
  Object.keys(value).filter((key) => Reflect.get(value, key) !== undefined).length;

/**
 * Whether two values are equal, key order aside, as their `canonical` text would be. It walks
 * the values and does not write them out, as a reader asks it of every run it reads.
 */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (!(a instanceof Object) || !(b instanceof Object)) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((inner, at) => same(inner, b[at]))
    );
  }
  for (const key of Object.keys(a)) {
    const inner: unknown = Reflect.get(a, key);
    if (inner !== undefined && !same(inner, Reflect.get(b, key))) {
      return false;
    }
  }
  return heldKeys(a) === heldKeys(b);
}
