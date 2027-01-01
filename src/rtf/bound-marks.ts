/** The marks compiled text carries: what each range of it binds to or stands for. */
import type { Shaped } from './shaper.ts';
import type { Alignment } from './rich-text.ts';
import type { EscapedMarks } from './markdown-escapes.ts';
import type { LeftOutId } from '../compile/register/left-out-id.ts';
import type { CompiledImage } from '../document/compiled-images.ts';

/** Where a mark is in the text. */
export interface Range {
  /** The offset in the text where it starts. */
  start: number;
  /** The offset in the text just past its end. Its start for a mark that holds only a place. */
  end: number;
}

/** A range of compiled text that describes another binder item, as a document link's text does. */
export interface Binding extends Range {
  /** Always `binding`. */
  kind: 'binding';
  /** The binder ID of the item the text describes. */
  item: string;
}

/**
 * Text that Scrivener writes trimmed once it is final. The part of MultiMarkdown it is decides
 * which side: a table cell at its start, a footnote at both ends, the metadata block at its end.
 */
export interface Trimmed extends Range {
  /** Always `trimmed`. */
  kind: 'trimmed';
  /** Which side of the text Scrivener trims: its start, its end, or both. */
  trim: 'start' | 'end' | 'both';
}

/** A list line, which MultiMarkdown needs set apart from text that follows. */
export interface ListLine extends Range {
  /** Always `list`. */
  kind: 'list';
}

/** Text from the section layout, whose placeholders Scrivener evaluates after the replacements. */
export interface Deferred extends Range {
  /** Always `deferred`. */
  kind: 'deferred';
}

/** A footnote's marker. */
export interface NoteMarker extends Range {
  /** Always `note`. */
  kind: 'note';
}

/** An image that the text names, by the label of its definition, or by its file. */
export interface ImageName extends Range {
  /** Always `image`. */
  kind: 'image';
  /** The image. */
  image: CompiledImage;
  /** What the text gives of it: the label of its definition, or its file, by name or by address. */
  as: 'label' | 'file' | 'address';
}

/** All the Markdown of an image that a placeholder names. */
export interface ImageTag extends Range {
  /** Always `image-tag`. */
  kind: 'image-tag';
}

/** One place that brings in a document's text. Each include has an object of its own. */
export interface IncludedText {
  /** The binder ID of the document, which the placeholders of its text describe. */
  item: string;
}

/**
 * One end of a part of an included document's text, which holds the place alone. A paragraph and a
 * footnote each have two ends of their own.
 */
export interface IncludeEdge extends Range {
  /** Always `include`. */
  kind: 'include';
  /** The include that the text is of. */
  of: IncludedText;
  /** Which end it is. */
  edge: 'open' | 'close';
}

/** A place at a paragraph's end or start, or the empty line that rich text sets beside it. */
export interface ParagraphPlace extends Range {
  /** Always `paragraph-place`. */
  kind: 'paragraph-place';
  /** What the place is. */
  at: 'start' | 'end' | 'gap';
}

/** One end of struck-through text that the compile writes marks for, which holds the place alone. */
export interface StruckEdge extends Range {
  /** Always `struck`. */
  kind: 'struck';
  /** Which end it is. */
  edge: 'open' | 'close';
  /** Other text took the place of the text on both sides of it. */
  isInside?: true;
}

/**
 * One end of a document link MultiMarkdown writes as `[text][reference]`: the opening `[`, or the
 * `][reference]` after the text. The compile writes the reference once every heading is final.
 * A link written as plain text has empty ends, which hold the place where its text goes.
 */
export interface LinkEdge extends Range {
  /** Always `link`. */
  kind: 'link';
  /** The binder ID of the linked item. */
  link: string;
  /** Which end it is: the opening `[`, or the `][reference]` that closes the link. */
  edge: 'open' | 'close';
  /** The compile writes the link as plain text, so only its text goes out. */
  plain?: true;
}

/** Part of a section's heading: the layout's title prefix, the title, or the title suffix. */
export interface HeadingPart extends Range {
  /** Always `heading`. */
  kind: 'heading';
  /**
   * The binder ID of the item whose section the heading starts, or the name of the include in a layout
   * that brings the section in once more.
   */
  heading: string;
  /** Which part of the heading it is. */
  part: 'prefix' | 'title' | 'suffix';
  /**
   * The letter case the layout gives the part. The values of a prefix's or suffix's placeholders
   * take it too.
   */
  letters?: 'Uppercase' | 'Lowercase';
  /** The part is a prefix before the heading's hashes, so it is no part of the heading's line. */
  outside?: true;
}

/** The reference label that the compile writes after a heading, such as ` [ref1]`. */
export interface HeadingLabel extends Range {
  /** Always `heading-label`. */
  kind: 'heading-label';
}

/** Text of a title's prefix or suffix that the layout gives a case, or that a style writes in one. */
export interface Cased extends Range {
  /** Always `cased`. */
  kind: 'cased';
  /** The text before the case. None for the text of a style. */
  was: string;
}

/** Text a document holds, as opposed to what the format adds around it. */
export interface Own extends Range {
  /** Always `own`. */
  kind: 'own';
}

/** Typed text whose marks the compile escapes, once its text steps ran. */
export interface Typed extends Range {
  /** Always `typed`. */
  kind: 'typed';
  /** The marks that it escapes. */
  escaped: EscapedMarks;
}

/** The place where the text of a line starts, where a mark can make the line a list item. */
export interface LineStart extends Range {
  /** Always `line-start`. */
  kind: 'line-start';
}

/** The compiled form of one paragraph of a document, its text and what the format adds. */
export interface Source extends Range {
  /** Always `source`. */
  kind: 'source';
  /** The binder ID of the item whose text it is. */
  item: string;
  /** Which of the item's paragraphs it is, from 0. */
  paragraph: number;
  /** An annotation of the paragraph before it goes on in it, so the two change together. */
  runsIn?: true;
  /** It is raw markup, whose lines the compile writes as they stand. */
  isRaw?: true;
}

/**
 * Compiled text that is one binder item's: its section, a suffix it places after its
 * subdocuments, one of its footnotes, or its text in the metadata block.
 */
export interface Section extends Range {
  /** Always `section`. */
  kind: 'section';
  /** The binder ID of the item. */
  item: string;
}

/** An item's synopsis or notes, as its section's layout writes them. */
export interface Field extends Range {
  /** Always `field`. */
  kind: 'field';
  /** The binder ID of the item. */
  item: string;
  /** Which of the item's fields it is. */
  field: 'synopsis' | 'notes';
}

/**
 * A subtitle that the format writes above a part of a section, such as `**Synopsis**`, with
 * Insert subtitles between text elements on.
 */
export interface Subtitle extends Range {
  /** Always `subtitle`. */
  kind: 'subtitle';
}

/** Whose words a remark holds, or that it is the break between two paragraphs of an annotation. */
export type RemarkWords = 'comment' | 'annotation' | 'break';

/** A comment or an annotation that the compile keeps, with what the format writes around it. */
export interface Remark extends Range {
  /** Always `remark`. */
  kind: 'remark';
  /** On what a person typed in it, inside the mark for the whole of it: which of the two it is. */
  words?: RemarkWords;
}

/** The metadata of an item that its section's layout writes: its dates, its label and so on. */
export interface LayoutMetadata extends Range {
  /** Always `item-metadata`. */
  kind: 'item-metadata';
}

/** The place of a table of contents, which the compile writes once every heading is final. */
export interface Contents extends Range {
  /** Always `contents`. */
  kind: 'contents';
}

/** Text that a replacement row wrote, where no later step changed it. */
export interface RowText extends Range {
  /** Always `replaced`. */
  kind: 'replaced';
  /** What the row found and replaced, as the compile writes it with no row. */
  was: string;
}

/** Text that the format writes between the sections, or after them all. */
export interface FormatText extends Range {
  /** Always `format`. */
  kind: 'format';
  /** Which setting gives it: a separator of the Separators pane, or the Document suffix. */
  from: 'separator' | 'document-suffix';
  /**
   * On a separator that the compile filled in for the item after it: the item's binder ID, and the
   * separator as the format has it.
   */
  filled?: {
    /** The binder ID of the item after the separator. */
    before: string;
    /** The separator as the format has it, with its placeholders. */
    typed: string;
  };
}

/** Where a footnote's text is in the documents. */
export interface NotePlace {
  /** The item whose document holds it, by binder ID. */
  item: string;
  /** Its paragraph in that document. */
  paragraph: number;
  /** Its place among the inline footnotes of that paragraph, from 0. */
  at: number;
}

/** A footnote's definition, such as `[^cf1]: Text`, after everything else. */
export interface NoteDefinition extends Range {
  /** Always `definition`. */
  kind: 'definition';
  /** The footnote's marker in the text, such as `[^cf1]`. */
  marker: string;
  /** Where its text is, in a compile that joins referenced footnotes. */
  from?: NotePlace;
}

/** The metadata block at the top of the compiled text. */
export interface MetadataBlock extends Range {
  /** Always `metadata`. */
  kind: 'metadata';
}

/** The line of the metadata block that one row of the project's metadata writes. */
export interface MetadataRow extends Range {
  /** Always `metadata-row`. */
  kind: 'metadata-row';
  /** The row's place in the metadata of the compile settings, from 0. */
  row: number;
}

/**
 * Text that a layout or a style gives bold or italics. The compile writes its marks around each
 * line of it once the text is final, where Markdown reads them so.
 */
export interface Look extends Range {
  /** Always `look`. */
  kind: 'look';
  /** The marks, such as `**`. */
  marker: string;
  /** The setting that the compile warns of where Markdown would not read the marks. */
  setting: LeftOutId;
  /** What holds the setting, such as `the style "Loud"`. */
  holder?: string;
  /**
   * It is what a style writes before its text (`open`) or after it (`close`), so the text on that
   * side of it in the same look is in one pair of marks with it.
   */
  side?: 'open' | 'close';
}

/** Marks of bold or italics that the compile wrote for a look, which are no part of any text. */
export interface LookMarker extends Range {
  /** Always `look-marker`. */
  kind: 'look-marker';
}

/**
 * A cell of a table whose dash row takes its width from the text: what stands between its bars, with
 * a space on each side.
 */
export interface CellMark extends Range {
  /** Always `cell`. */
  kind: 'cell';
  /** Its row, from 0, or `dashes` for one of the dash row. */
  row: number | 'dashes';
  /** Its column, from 0. */
  column: number;
  /** It is the first cell of its table. */
  opens?: true;
  /** The side that its column lines up on. */
  alignment: Alignment;
}

/**
 * The last paragraph of a document, where the project holds how many line breaks stand after it: in the
 * paragraph's own space, or as text in raw markup.
 */
export interface HeldEnd extends Range {
  /** Always `held-end`. */
  kind: 'held-end';
}

/**
 * A table with its caption, in a compile that sets a table at the end of a section apart from the next
 * section.
 */
export interface TableMark extends Range {
  /** Always `table`. */
  kind: 'table';
}

/** A mark that covers a whole piece of compiled text, before the piece has its place. */
export type WholeMark =
  | Omit<CellMark, 'start' | 'end'>
  | Omit<HeldEnd, 'start' | 'end'>
  | Omit<TableMark, 'start' | 'end'>
  | Omit<Remark, 'start' | 'end'>
  | Omit<LayoutMetadata, 'start' | 'end'>
  | Omit<ImageName, 'start' | 'end'>
  | Omit<ImageTag, 'start' | 'end'>
  | Omit<FormatText, 'start' | 'end'>
  | Omit<NoteDefinition, 'start' | 'end'>
  | Omit<MetadataBlock, 'start' | 'end'>
  | Omit<MetadataRow, 'start' | 'end'>
  | Omit<Shaped, 'start' | 'end'>;

/** A mark on a range of compiled text, of any kind. */
export type Mark =
  | Binding
  | HeadingLabel
  | Trimmed
  | ListLine
  | CellMark
  | HeldEnd
  | TableMark
  | Deferred
  | NoteMarker
  | ImageName
  | ImageTag
  | LinkEdge
  | IncludeEdge
  | StruckEdge
  | ParagraphPlace
  | HeadingPart
  | Cased
  | Own
  | Typed
  | LineStart
  | Source
  | Section
  | Field
  | Subtitle
  | Remark
  | LayoutMetadata
  | Contents
  | RowText
  | FormatText
  | NoteDefinition
  | MetadataBlock
  | MetadataRow
  | Look
  | LookMarker
  | Shaped;

/** The marks of one kind. */
export type MarkOf<K extends Mark['kind']> = Extract<Mark, { kind: K }>;

/**
 * Whether a mark is of `kind`, to filter marks by.
 *
 * @example
 * ```ts
 * const links = bound.marks.filter(ofKind('link'));
 * ```
 */
export const ofKind =
  <K extends Mark['kind']>(kind: K) =>
  (mark: Mark): mark is MarkOf<K> =>
    mark.kind === kind;
