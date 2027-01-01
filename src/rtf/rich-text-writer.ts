/**
 * RTF written from the model, as Scrivener writes it:
 *
 * - A document written anew has Scrivener's header (`writeHeader`), and each paragraph sets
 *   `\uc0` before its first `\uN`. Its font table lists only the fonts its text is in, in the
 *   order the text first uses them, as macOS writes a document.
 * - Control words go in groups, such as `\f1\b\fs36 ` and `\ls2\ilvl0`, with a space only where
 *   Scrivener puts one, and in Scrivener's order: kerning with its expansion, the direction
 *   before the alignment, and italic before bold.
 * - Bold and italic text is in the font's bold, italic or bold-italic face, with `\b` and `\i`
 *   (`font-faces.ts`). Text that is no longer bold or italic goes back to its family's regular
 *   face: the writer writes text taken out of bold in Arial-BoldMT in ArialMT, with `\b0`.
 * - A list item names its list and level after a `\pard` where either changes, or where its
 *   marker's formatting changes. Otherwise it goes on in the list of the item before.
 */
import { documentTables, writeHeader } from './rich-text-header.ts';
import type { Tables } from './rich-text-header.ts';
import { characterChange } from './character-words.ts';
import { rowWords } from './row-words.ts';
import { inFace } from './font-faces.ts';
import { namesList, restarts } from './paragraph-form.ts';
import { escapeText, joinRtf, needsUnicode } from './rtf-text.ts';
import type { UnicodeSkip } from './rtf-text.ts';
import { same } from './rich-text.ts';
import type {
  CharacterFormat,
  Formatting,
  ParagraphForm,
  ParagraphFormat,
  RichDocument,
  RichParagraph,
  Run,
} from './rich-text.ts';

/** The formatting a document's header leaves: nothing set, and RTF's own `\uc1`. */
const AFTER_HEADER: Formatting = { character: {}, unicodeSkip: 1 };

/** Writes rich text as RTF, as macOS writes it, from the model alone. */
export function writeRichText(document: RichDocument): string {
  const tables = documentTables(document, 'used');
  let rtf = '';
  let formatting = AFTER_HEADER;
  let open: OpenField | undefined;
  for (const [at, paragraph] of document.paragraphs.entries()) {
    const next = document.paragraphs[at + 1];
    const written = writeParagraph(paragraph, formatting, tables, { open, next });
    rtf += written.rtf;
    formatting = written.after;
    open = written.open;
  }
  // The header goes last, with the faces that the text uses in its font table.
  return `${writeHeader(document, tables)}${rtf}}`;
}

/** RTF written, and the formatting in effect after it. */
export interface Written {
  rtf: string;
  after: Required<Formatting>;
  /** The field that goes on into the next paragraph, if one does. */
  open?: OpenField;
}

/** A field whose group is open, and what its end restores. */
export interface OpenField {
  field: string;
  character: CharacterFormat;
  /** Whether the paragraph has set `\uc0` before the field. */
  stated: boolean;
  unicodeSkip: number;
}

/** What a paragraph has before it and after it, where a field runs on from one to the next. */
interface Beside {
  /** The field that the paragraph before left open. */
  open?: OpenField | undefined;
  /** The paragraph that the writer writes next, if it does. */
  next?: RichParagraph | undefined;
}

/** The words that put `to` in effect where `from` is: `\uc`, then character, then paragraph. */
export function changeFormatting(from: Formatting, to: Formatting, tables: Tables): string {
  let rtf = from.unicodeSkip === to.unicodeSkip ? '' : `\\uc${to.unicodeSkip}`;
  rtf += characterChange(from.character, to.character, tables);
  if (to.paragraph && !same(to.paragraph, from.paragraph)) {
    rtf += paragraphChange(from.paragraph, to.paragraph);
  }
  return rtf;
}

/**
 * The words that start a paragraph formatted `to` after one formatted `from`. As Scrivener writes
 * a list, `\pard` sets only the layout, and an item names its list and level after it, where
 * either changes, or where its marker's characters change (`\ls2\ilvl0` then `\f1\b`). An item
 * in the same list and level as the one before, its marker as the text before it, goes on in
 * them. A paragraph whose RTF had its own `\pard`, or named its list again, keeps that.
 */
function paragraphChange(
  from: ParagraphFormat | undefined,
  to: ParagraphFormat,
  form: ParagraphForm = {},
  markerSet = false,
): string {
  const { list, ...layout } = to;
  const restart = restarts(from, to) || form.pard === true;
  const pard = restart ? `\\pard${paragraphWords(layout)}\n` : '';
  const named = list && (namesList(from, to, restart) || form.list || markerSet);
  return named ? `${pard}\\ls${list.override}\\ilvl${list.level}` : pard;
}

/**
 * Whether a field that a paragraph's mark is in goes on in the next paragraph: its marker and the
 * start of its text are in the field too, and nothing between them starts the layout over.
 */
function goesOn(field: string, { format }: RichParagraph, next: RichParagraph | undefined) {
  if (next === undefined || next.row || next.form?.pard || !same(next.format, format)) {
    return false;
  }
  const first = next.content[0]?.format ?? next.end.format;
  return [...(next.marker ?? []).map((run) => run.format), first].every(
    (each) => each.field === field,
  );
}

/**
 * A paragraph as Scrivener writes it, where `before` is in effect. Its text sets `\uc0` again
 * before its first `\uN`, as Scrivener writes each paragraph's. A list marker sets its own.
 */
export function writeParagraph(
  paragraph: RichParagraph,
  before: Formatting,
  tables: Tables,
  { open, next }: Beside = {},
): Written {
  let rtf = paragraph.row ? rowWords(paragraph.row, tables) : '';
  // What its RTF set again at its start, as it already was, it sets again.
  let character = withoutKeys(before.character, paragraph.form?.restated ?? []);
  // A list marker's group restores the formatting after it, so the writer sets its formatting
  // before it. In it, the marker goes as macOS writes it, `\u`, or as its RTF was, in bytes, with
  // `\uc0` before a `\u` they have no byte for, as no `\uc0` comes before it from the header.
  const [lead] = paragraph.marker ?? [];
  const markerSet = lead ? characterChange(character, lead.format, tables) : '';
  rtf += paragraphChange(before.paragraph, paragraph.format, paragraph.form, markerSet !== '');
  if (paragraph.marker) {
    rtf += markerSet;
    if (lead) {
      character = lead.format;
    }
    const skip = paragraph.form?.bytes ? 'first' : 'each';
    const marker = new RunWriter({ ...before, character }, tables, skip, open);
    marker.runs(paragraph.marker);
    if (open === undefined) {
      marker.close();
    }
    rtf += `{\\listtext${marker.rtf}}`;
  }
  const { kind, lastRow, format } = paragraph.end;
  const { field: _, ...unlinked } = format;
  const ends = {
    paragraph: '\\\n',
    cell: '\\cell \n',
    row: `\\cell ${lastRow ? '\\lastrow' : ''}\\row\n`,
    nestcell: '\\nestcell \n',
    nestrow: `\\nestcell ${lastRow ? '\\lastrow' : ''}\\nestrow\n`,
    document: '',
  };
  const text = new RunWriter({ ...before, character }, tables, 'first', open);
  text.runs(paragraph.content);
  // Of the marks, a field can hold only the one that ends a paragraph outside a table.
  text.mark(ends[kind], kind === 'paragraph' ? format : unlinked);
  if (text.open && !goesOn(text.open.field, paragraph, next)) {
    text.close();
  }
  return {
    rtf: joinRtf(rtf, text.rtf),
    after: {
      character: text.character,
      paragraph: paragraph.format,
      unicodeSkip: text.unicodeSkip,
    },
    ...(text.open ? { open: { ...text.open, stated: false } } : {}),
  };
}

/** Formatting with these parts left unset, so that a change to it writes them. */
function withoutKeys(format: CharacterFormat, keys: (keyof CharacterFormat)[]): CharacterFormat {
  const left = { ...format };
  for (const key of keys) {
    delete left[key];
  }
  return left;
}

/** Writes runs where some formatting is in effect, with `\uc0` before their `\uN` as `skip` says. */
class RunWriter {
  rtf = '';
  /** The character formatting in effect. */
  character: CharacterFormat;
  /** The `\uc` in effect. */
  unicodeSkip: number;
  /** Whether the runs have set `\uc0`, where it is in effect. */
  private stated = false;
  /** The field whose group is open. */
  open: OpenField | undefined;
  private readonly tables: Tables;
  private readonly skip: UnicodeSkip;

  constructor(
    { character, unicodeSkip }: Formatting,
    tables: Tables,
    skip: UnicodeSkip,
    open: OpenField | undefined,
  ) {
    this.character = character;
    this.unicodeSkip = unicodeSkip;
    this.tables = tables;
    this.skip = skip;
    this.open = open;
  }

  runs(runs: readonly Run[]): void {
    for (const { text, format } of runs) {
      this.enter(format.field);
      const { picture, ...own } = format;
      const written = picture ? picture.rtf.repeat(text.length) : this.escaped(text, own);
      this.rtf += characterChange(this.character, own, this.tables) + written;
      this.character = { ...own };
      if (this.skip === 'first' && !picture && needsUnicode(text, this.charsetOf(own))) {
        this.stated = true;
        this.unicodeSkip = 0;
      }
    }
  }

  /** Writes the mark that ends a paragraph, in its formatting. */
  mark(mark: string, format: CharacterFormat): void {
    this.enter(format.field);
    this.rtf += characterChange(this.character, format, this.tables) + mark;
    this.character = { ...format };
  }

  /** Ends the open field. Its group restores the formatting, and whether `\uc0` is set. */
  close(): void {
    if (this.open) {
      this.rtf += '}}';
      ({
        character: this.character,
        stated: this.stated,
        unicodeSkip: this.unicodeSkip,
      } = this.open);
      this.open = undefined;
    }
  }

  /** Goes in to a field, or out of one. Runs in one field share its instruction. */
  private enter(field: string | undefined): void {
    if (field === this.open?.field) {
      return;
    }
    this.close();
    if (field !== undefined) {
      const { character, stated, unicodeSkip } = this;
      this.open = { field, character, stated, unicodeSkip };
      this.rtf += `{\\field{\\*\\fldinst{${this.escaped(field, character)}}}{\\fldrslt `;
    }
  }

  /** Text is in the code page of the font it is written in, the face its look calls for. */
  private charsetOf(format: CharacterFormat): number | undefined {
    return inFace(format, this.tables.faces).font?.charset;
  }

  private escaped(text: string, format: CharacterFormat): string {
    return escapeText(text, this.stated ? 'none' : this.skip, this.charsetOf(format));
  }
}

function paragraphWords(format: ParagraphFormat): string {
  const words: string[] = [];
  if (format.table?.inTable) {
    words.push('intbl');
  }
  if (format.table) {
    words.push(`itap${format.table.depth}`);
  }
  for (const tab of format.tabs ?? []) {
    words.push(`${tab.kind ?? ''}${tab.kind ? '\\' : ''}tx${tab.position}`);
  }
  if (format.defaultTab !== undefined) {
    words.push(`pardeftab${format.defaultTab}`);
  }
  if (format.leftIndent !== undefined) {
    words.push(`li${format.leftIndent}`);
  }
  if (format.firstIndent !== undefined) {
    words.push(`fi${format.firstIndent}`);
  }
  if (format.rightIndent !== undefined) {
    words.push(`ri${format.rightIndent}`);
  }
  if (format.lineSpacing) {
    words.push(`sl${format.lineSpacing.twips}`, `slmult${format.lineSpacing.multiple}`);
  }
  if (format.spaceBefore !== undefined) {
    words.push(`sb${format.spaceBefore}`);
  }
  if (format.spaceAfter !== undefined) {
    words.push(`sa${format.spaceAfter}`);
  }
  // As Scrivener writes them, the direction before the alignment: `\pardirnatural\qj`.
  if (format.naturalDirection) {
    words.push('pardirnatural');
  }
  if (format.alignment) {
    words.push({ left: 'ql', center: 'qc', right: 'qr', justified: 'qj' }[format.alignment]);
  }
  if (format.tightenFactor !== undefined) {
    words.push(`partightenfactor${format.tightenFactor}`);
  }
  return words.map((word) => `\\${word}`).join('');
}
