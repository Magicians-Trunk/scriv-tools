import { readRtfSyntax, writeRtfSyntax } from './rtf-syntax.ts';
import type { RtfControl, RtfGroup, RtfToken } from './rtf-syntax.ts';
import {
  characterWord,
  cleanCharacter,
  cleanParagraph,
  paragraphWord,
} from './rich-text-format.ts';
import { formOf, NOTHING_SEEN } from './paragraph-form.ts';
import type { Seen } from './paragraph-form.ts';
import type { TextPlace } from './text-in-place.ts';
import { PICTURE_GROUPS, pictureFile } from './rich-text-pictures.ts';
import { ROW_WORDS, RowReader } from './rich-text-rows.ts';
import { orderDefaultFont, readTableGroup } from './rich-text-tables.ts';
import { DOCUMENT_WORDS, inHeader } from './header-words.ts';
import {
  CODE_UNITS,
  CONTROL_SYMBOLS,
  SYMBOL_WORDS,
  codePageReader,
  decodeByte,
  firstWord,
  nestedText,
  rawText,
  skipFallback,
} from './rtf-text.ts';
import { PICTURE_CHARACTER, same } from './rich-text.ts';
import type {
  Font,
  Formatting,
  ParagraphFormat,
  RichDocument,
  RichParagraph,
  Run,
  TabStop,
} from './rich-text.ts';

const PARAGRAPH_RESET = 'pard';

export const SKIPPED = new Set(['info', 'stylesheet', 'pict', 'header', 'footer', 'footnote']);

/** Reads an RTF document's rich text. */
export function readRichText(source: string): RichDocument {
  return new RichReader(readRtfSyntax(source)).read();
}

/**
 * A place between two of the document group's own tokens where whole paragraphs end: what
 * comes after it reads the same wherever the writer puts it, given the formatting there.
 */
export interface Cut extends Formatting {
  /** How many of the document group's tokens come before it. */
  tokens: number;
  /** How many paragraphs end before it. */
  paragraphs: number;
  paragraph: ParagraphFormat;
}

/** A document read with the places where the writer can cut its RTF. */
export interface CutDocument {
  document: RichDocument;
  /** The document group's tokens, and what follows the group. */
  tokens: RtfToken[];
  after: RtfToken[];
  /** How many tokens the header is: the settings and tables before the text. */
  header: number;
  cuts: Cut[];
  /** Where the document's text came from, in order. */
  places: TextPlace[];
}

/** Reads a document and where the writer can cut its RTF. Nothing when it has no document group. */
export function readCutDocument(source: string): CutDocument | undefined {
  const tokens = readRtfSyntax(source);
  const [group] = tokens;
  if (tokens.length === 0 || group?.kind !== 'group') {
    return undefined;
  }
  return new RichReader(tokens).readCuts();
}

interface State extends Formatting {
  paragraph: ParagraphFormat;
  /** Inside a group whose text is not the document's. */
  skip: boolean;
  marker: boolean;
}

class RichReader {
  private readonly tokens: RtfToken[];
  private readonly document: RichDocument = {
    settings: {},
    fonts: [],
    colors: [],
    lists: [],
    listOverrides: [],
    paragraphs: [],
  };
  private readonly fontNumbers = new Map<number, Font>();
  private state: State = {
    character: {},
    paragraph: {},
    unicodeSkip: 1,
    skip: false,
    marker: false,
  };
  private runs: Run[] = [];
  private marker: Run[] | undefined;
  private readonly rows = new RowReader();
  /** Characters still to skip after a `\u`. */
  private skipping = 0;
  /** The kind of the tab stop whose position comes next. */
  private tabKind: string | undefined;
  private readonly readByte = codePageReader();
  /** What the RTF of the paragraph in the read holds that its format and text do not say. */
  private seen: Seen = { ...NOTHING_SEEN };

  private readonly after: RtfToken[];
  /** Where text came from, which the reader notes as it reads cuts, and the token it reads now. */
  private places: TextPlace[] | undefined;
  private token = 0;

  constructor(tokens: RtfToken[]) {
    const [document, ...after] = tokens;
    this.tokens = document?.kind === 'group' ? document.tokens : tokens;
    this.after = document?.kind === 'group' ? after : [];
  }

  read(): RichDocument {
    this.walk(this.tokens);
    return this.finish();
  }

  /** Reads the document, and notes each place between its own tokens where paragraphs end whole. */
  readCuts(): CutDocument {
    const cuts: Cut[] = [];
    const places: TextPlace[] = (this.places = []);
    const header = this.tokens.findIndex((token) => !inHeader(token));
    const cut = (tokens: number) => {
      if (!this.whole()) {
        return;
      }
      const { character, paragraph, unicodeSkip } = this.state;
      cuts.push({
        tokens,
        paragraphs: this.document.paragraphs.length,
        character: cleanCharacter(character),
        paragraph: cleanParagraph(paragraph),
        unicodeSkip,
      });
    };
    this.tokens.forEach((token, index) => {
      if (index === 0) {
        cut(0);
      }
      this.token = index;
      this.walk([token]);
      cut(index + 1);
    });
    const { tokens, after } = this;
    const document = this.finish();
    const headerEnd = header === -1 ? tokens.length : header;
    return { document, tokens, after, header: headerEnd, cuts, places };
  }

  /** Whether every paragraph begun so far has ended, a table row with it. */
  private whole(): boolean {
    const end = this.document.paragraphs.at(-1)?.end.kind;
    return (
      this.runs.length === 0 &&
      this.marker === undefined &&
      this.tabKind === undefined &&
      !this.rows.pending() &&
      end !== 'cell' &&
      end !== 'nestcell'
    );
  }

  private finish(): RichDocument {
    // Whatever follows the document's group, which a well-formed document never has.
    this.walk(this.after);
    if (this.runs.length > 0 || this.marker) {
      this.endParagraph('document');
    }
    orderDefaultFont(this.document, this.fontNumbers);
    return this.document;
  }

  private walk(tokens: RtfToken[]): void {
    for (const token of tokens) {
      if (token.kind === 'group') {
        this.group(token);
      } else if (token.kind === 'control') {
        this.control(token);
      } else if (token.kind === 'symbol') {
        this.symbol(token.symbol);
      } else if (token.kind === 'hex') {
        // A byte the `\\uc` before it says stands in for a `\\u` counts as a character of its own.
        const { charset } = this.state.character.font ?? {};
        if (this.state.marker && !this.state.skip) {
          this.seen.bytes = true;
        }
        this.text(this.skipping > 0 ? decodeByte(token.byte) : this.readByte(token.byte, charset));
      } else {
        // New lines are not text in RTF. Nor is a brace, which only a stray `}` leaves in text.
        const { charset } = this.state.character.font ?? {};
        this.text(rawText(token.text.replaceAll(/[\r\n}]/g, ''), charset));
      }
    }
  }

  private group(group: RtfGroup): void {
    const word = firstWord(group);
    if (readTableGroup(word, group, this.document, this.fontNumbers)) {
      return;
    }
    if (word === 'field') {
      this.readField(group);
      return;
    }
    if (PICTURE_GROUPS.has(word)) {
      this.readPicture(group);
      return;
    }
    const saved = this.state;
    this.state = { ...saved, character: { ...saved.character }, paragraph: { ...saved.paragraph } };
    let tokens = group.tokens;
    if (word === 'listtext') {
      this.state.marker = true;
      this.marker = [];
      tokens = tokens.slice(1);
    } else if (group.ignorable || (word !== undefined && SKIPPED.has(word))) {
      this.state.skip = true;
    }
    this.walk(tokens);
    // A group's formatting ends with it. The paragraph's does not when the group held its end.
    this.state = saved;
  }

  /** An embedded picture, whose RTF the reader keeps as the file writes it. */
  private readPicture(group: RtfGroup): void {
    if (this.state.skip) {
      return;
    }
    const saved = this.state;
    const picture = {
      rtf: writeRtfSyntax([group]),
      ...pictureFile(group.tokens, this.state.unicodeSkip),
    };
    this.state = { ...saved, character: { ...saved.character, picture } };
    this.text(PICTURE_CHARACTER);
    this.state = saved;
  }

  private control({ word, parameter }: RtfControl): void {
    if (this.state.skip) {
      return;
    }
    if (DOCUMENT_WORDS.has(word)) {
      this.document.settings[word] = parameter ?? true;
      return;
    }
    if (word === 'uc') {
      this.state.unicodeSkip = parameter ?? 1;
      return;
    }
    if (word === 'u') {
      if (parameter === undefined) {
        return;
      }
      if (this.state.marker) {
        this.seen.unicode = true;
      }
      this.text(String.fromCharCode(parameter < 0 ? parameter + CODE_UNITS : parameter));
      this.skipping = this.state.unicodeSkip;
      return;
    }
    if (word === 'par' || word === 'cell' || word === 'nestcell') {
      this.endParagraph(word === 'par' ? 'paragraph' : word);
      return;
    }
    if (word === 'row' || word === 'nestrow') {
      this.endRow(word);
      return;
    }
    if (word === 'line') {
      this.text(' ');
      return;
    }
    if (word === 'tab') {
      this.text('\t');
      return;
    }
    const symbol = SYMBOL_WORDS[word];
    if (symbol !== undefined) {
      this.text(symbol);
      return;
    }
    if (ROW_WORDS.test(word)) {
      const depth = this.state.paragraph.table?.depth ?? 1;
      this.rows.word(word, parameter, depth, this.document.colors);
      return;
    }
    if (this.runs.length === 0 && !this.marker) {
      this.seen.start = [...this.seen.start, word];
    }
    // `\pard` and `\plain` start the paragraph's or the characters' formatting over. A field's
    // instruction is not formatting, and stays.
    if (word === PARAGRAPH_RESET) {
      this.seen.pard = true;
      this.state.paragraph = {};
      return;
    }
    if (word === 'plain') {
      const { field } = this.state.character;
      this.state.character = field === undefined ? {} : { field };
      return;
    }
    // A tab stop's kind comes just before its position.
    if (word === 'tqr' || word === 'tqc' || word === 'tqdec') {
      this.tabKind = word;
      return;
    }
    if (word === 'tx') {
      const stop: TabStop = { position: parameter ?? 0 };
      if (this.tabKind) {
        stop.kind = this.tabKind;
      }
      this.tabKind = undefined;
      this.state.paragraph.tabs = [...(this.state.paragraph.tabs ?? []), stop];
      return;
    }
    if (word === 'ls' || word === 'ilvl') {
      this.seen.list = true;
    }
    if (paragraphWord(this.state.paragraph, word, parameter)) {
      return;
    }
    characterWord(this.state.character, word, parameter, this.fontNumbers, this.document.colors);
  }

  private symbol(symbol: string): void {
    if (symbol === '\n' || symbol === '\r') {
      this.endParagraph('paragraph');
      return;
    }
    const text = CONTROL_SYMBOLS[symbol];
    if (text !== undefined) {
      this.text(text);
    }
  }

  private text(text: string): void {
    if (this.state.skip || text === '') {
      return;
    }
    const { kept, skipping } = skipFallback(text, this.skipping);
    const skipped = this.skipping - skipping;
    this.skipping = skipping;
    const runs = this.state.marker ? this.marker! : this.runs;
    let last = runs.at(-1);
    if (kept !== '') {
      const format = cleanCharacter(this.state.character);
      if (last && same(last.format, format)) {
        last.text += kept;
      } else {
        runs.push((last = { text: kept, format }));
      }
    }
    if (this.state.marker || !last) {
      return;
    }
    const to = last.text.length;
    this.places?.push({
      token: this.token,
      paragraph: this.document.paragraphs.length,
      run: runs.length - 1,
      from: to - kept.length,
      to,
      skipped,
      unicodeSkip: this.state.unicodeSkip,
    });
  }

  private endParagraph(kind: RichParagraph['end']['kind']): void {
    if (this.state.skip) {
      return;
    }
    const paragraph: RichParagraph = {
      format: cleanParagraph(this.state.paragraph),
      content: this.runs,
      end: { kind, format: cleanCharacter(this.state.character) },
    };
    if (this.marker) {
      paragraph.marker = this.marker;
    }
    const previous = this.document.paragraphs.at(-1);
    const first = (paragraph.marker ?? paragraph.content)[0]?.format ?? paragraph.end.format;
    const before = previous?.end.format;
    const form = formOf(previous?.format, paragraph.format, this.seen, { before, first });
    if (form) {
      paragraph.form = form;
    }
    this.seen = { ...NOTHING_SEEN };
    const row = this.rows.take();
    if (row) {
      paragraph.row = row;
    }
    this.document.paragraphs.push(paragraph);
    this.runs = [];
    this.marker = undefined;
  }

  private endRow(word: 'row' | 'nestrow'): void {
    const last = this.document.paragraphs.at(-1);
    const lastRow = this.rows.takeLastRow();
    if (last?.end.kind === 'cell' || last?.end.kind === 'nestcell') {
      last.end.kind = word;
      if (lastRow) {
        last.end.lastRow = true;
      }
    }
  }

  private readField(field: RtfGroup): void {
    let instruction = '';
    for (const token of field.tokens.filter((each) => each.kind === 'group')) {
      const word = firstWord(token);
      if (word === 'fldinst') {
        const byte = (value: number) => this.readByte(value, this.state.character.font?.charset);
        instruction = nestedText(token.tokens.slice(1), this.state.unicodeSkip, byte).trim();
      } else if (word === 'fldrslt') {
        const saved = this.state;
        this.state = { ...saved, character: { ...saved.character, field: instruction } };
        this.walk(token.tokens.slice(1));
        this.state = saved;
      }
    }
  }
}
