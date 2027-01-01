/**
 * The words of a scrubbed copy swapped through a word map, and nothing else: in RTF, only the
 * letters of the document's text change, and every control word, group and other byte stays as
 * the source wrote it.
 */
import { z } from 'zod';
import { EditError } from '../edit/edit-pieces.ts';
import { TABLE_GROUPS } from '../rtf/rich-text-tables.ts';
import { readRtfSyntax, writeRtfSyntax } from '../rtf/rtf-syntax.ts';
import type { RtfGroup, RtfText, RtfToken } from '../rtf/rtf-syntax.ts';
import { CONTROL_SYMBOLS, decodeByte, firstWord, numberOf, SYMBOL_WORDS } from '../rtf/rtf-text.ts';
import { FIRST_NON_ASCII } from './files.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import type { JsonValue } from '../xml/settings-forms.ts';
import { snapshotsFile } from './snapshots.ts';

/** A word of a word map: lower case ASCII letters. */
const WORD_OF_MAP = /^[a-z]+$/;
/** A swap of a word map: ASCII letters, in any case. */
const SWAP_OF_MAP = /^[a-z]+$/i;

/** Why a word map refuses an entry. */
const NOT_A_WORD = 'a word map takes a lower case word and letters of its length';

/**
 * Refuses each entry of a word map whose swap is text, and that is not a lower case word and
 * letters of its length. The record names each swap that is not text.
 */
function wordsAndSwaps(
  words: Readonly<Record<string, JsonValue>>,
  context: z.core.$RefinementCtx<Record<string, string>>,
): void {
  for (const [word, swap] of Object.entries(words)) {
    if (
      typeof swap === 'string' &&
      (!WORD_OF_MAP.test(word) || !SWAP_OF_MAP.test(swap) || swap.length !== word.length)
    ) {
      context.addIssue({ code: 'custom', path: [word], message: NOT_A_WORD });
    }
  }
}

/** Whether a parse found the value an object: no issue names the whole value. */
const anObject = ({ issues }: z.core.ParsePayload) =>
  issues.every(({ path }) => path !== undefined && path.length > 0);

/**
 * The schema of each word, in lower case, and the word it becomes, of the same length. A word is a
 * run of ASCII letters. It becomes its swap with its own letters' case laid on it. The schema names
 * each entry that breaks this, a swap that is not text too.
 */
export const wordMapSchema = z
  .record(z.string(), z.string())
  .superRefine(wordsAndSwaps, { when: anObject })
  .readonly();

/** Each word, in lower case, and the word it becomes. See `wordMapSchema`. */
export type WordMap = z.infer<typeof wordMapSchema>;

/**
 * Checks a word map against {@link wordMapSchema}.
 *
 * @param words - The map, as JSON gives it.
 * @returns The map, each swap in lower case.
 * @throws EditError naming the first entry that is not a word and a swap of its length.
 */
export function checkWordMap(words: unknown): WordMap {
  const checked = wordMapSchema.safeParse(words);
  if (!checked.success) {
    const [word] = checked.error.issues[0]!.path;
    throw new EditError(
      word === undefined
        ? 'A word map is an object of words and the words they become.'
        : `The word map's ${JSON.stringify(word)} is not a lower case word and letters of its length.`,
    );
  }
  return Object.fromEntries(
    Object.entries(checked.data).map(([word, swap]) => [word, swap.toLowerCase()]),
  );
}

/** What stays as written: web addresses, and placeholders such as `<$n>`. */
const KEPT = /([a-z][a-z0-9+.-]*:\/\/\S+|\bwww\.\S+|<!?\$[^>]*>)/gi;
/** Scrivener's style markers, which the RTF holds as text, even inside a word they cut. */
const MARKERS = /<!?\$Scr_[^>]*>/g;
const WORD = /[A-Za-z]+/g;

/**
 * Text with its words swapped, of the same length. Web addresses and placeholders stay as
 * written. Where style markers cut a word, the function swaps it whole when the map holds it
 * whole. The map does so when the style writes no markup in a compile. Otherwise the function
 * swaps the word part by part, as for a code span.
 *
 * @param text - The text.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold, in lower case.
 *   The word stays as it is.
 * @returns The text, each letter where it was.
 */
export function swapWords(text: string, words: WordMap, missing: Set<string>): string {
  // The text without its markers, and where each character of that was in the text.
  let bare = '';
  const from: number[] = [];
  let next = 0;
  const keep = (end: number) => {
    for (; next < end; next += 1) {
      bare += text[next];
      from.push(next);
    }
  };
  for (const marker of text.matchAll(MARKERS)) {
    keep(marker.index);
    next += marker[0].length;
  }
  keep(text.length);
  const out = text.split('');
  let base = 0;
  for (const [index, piece] of bare.split(KEPT).entries()) {
    if (index % 2 === 0) {
      for (const found of piece.matchAll(WORD)) {
        swapWord(base + found.index, found[0]);
      }
    }
    base += piece.length;
  }
  return out.join('');

  /** Swaps the word at `at` in the bare text, whole or, where markers cut it, part by part. */
  function swapWord(at: number, word: string): void {
    if (words[word.toLowerCase()] !== undefined) {
      swapPart(at, word);
      return;
    }
    let start = 0;
    for (let end = 1; end <= word.length; end += 1) {
      if (end < word.length && from[at + end] === from[at + end - 1]! + 1) {
        continue;
      }
      swapPart(at + start, word.slice(start, end));
      start = end;
    }
  }

  function swapPart(at: number, word: string): void {
    const swap = words[word.toLowerCase()];
    if (swap === undefined) {
      missing.add(word.toLowerCase());
    } else {
      for (const [offset, char] of swap.split('').entries()) {
        out[from[at + offset]!] = /[A-Z]/.test(word[offset]!) ? char.toUpperCase() : char;
      }
    }
  }
}

/** Groups whose text is not the document's: its tables, style sheet and pictures. */
const NOT_TEXT = new Set([...TABLE_GROUPS, 'stylesheet', 'pict']);
/** Control words that end a word, as a new line or a tab does. */
const BREAKS = new Set([
  'par',
  'line',
  'tab',
  'cell',
  'row',
  'nestcell',
  'nestrow',
  'sect',
  'page',
]);
const BREAK = '\n';

/** The mask of one UTF-16 code unit, which a `\u` word's number is read as. */
const CODE_UNIT_MASK = 0xff_ff;

/** A character of the document's text: the text token that holds it, if one does, and where. */
type Place = readonly [RtfText, number] | undefined;

/** The document's text, as it reads, and where the RTF holds each character of it. */
class TextReader {
  text = '';
  places: Place[] = [];
  /** How many characters after a `\u` stand in for it, and how many are still to skip. */
  private fallback = 1;
  private skipping = 0;

  read(tokens: readonly RtfToken[]): void {
    for (const token of tokens) {
      if (token.kind === 'group') {
        this.group(token);
      } else if (token.kind === 'text') {
        this.readText(token);
      } else if (this.skipping > 0 && token.kind !== 'control') {
        this.skipping -= 1;
      } else if (token.kind === 'hex') {
        this.add(decodeByte(token.byte));
      } else if (token.kind === 'symbol') {
        this.add(CONTROL_SYMBOLS[token.symbol] ?? BREAK);
      } else if (token.word === 'uc') {
        this.fallback = numberOf(token, 1);
      } else if (token.word === 'u') {
        this.add(String.fromCharCode(numberOf(token) & CODE_UNIT_MASK));
        this.skipping = this.fallback;
      } else if (BREAKS.has(token.word)) {
        this.add(BREAK);
      } else if (SYMBOL_WORDS[token.word]) {
        this.add(SYMBOL_WORDS[token.word]!);
      }
    }
  }

  private group(group: RtfGroup): void {
    const word = firstWord(group) ?? '';
    const skipped = group.ignorable || NOT_TEXT.has(word);
    // A link's text is words of its own, as a compile writes it apart from the text around it.
    if (skipped || word === 'field') {
      this.add(BREAK);
    }
    if (skipped) {
      return;
    }
    const fallback = this.fallback;
    this.read(group.tokens);
    this.fallback = fallback;
    if (word === 'field') {
      this.add(BREAK);
    }
  }

  private readText(token: RtfText): void {
    for (let at = 0; at < token.text.length; at += 1) {
      const char = token.text[at]!;
      // New lines are not text in RTF.
      if (char === '\n' || char === '\r') {
        continue;
      }
      if (this.skipping > 0) {
        this.skipping -= 1;
      } else {
        this.add(char, [token, at]);
      }
    }
  }

  private add(char: string, place?: Place): void {
    this.text += char;
    this.places.push(place);
  }
}

/**
 * RTF with the words of its text swapped, every control word, group and other byte as written.
 *
 * @param rtf - The RTF, read as Latin-1.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold. The word stays
 *   as it is.
 * @returns The RTF, as Latin-1.
 * @throws EditError when the RTF holds a letter that the swap changes as an escape, not as text.
 */
export function swapRtfWords(rtf: string, words: WordMap, missing: Set<string>): string {
  const tokens = readRtfSyntax(rtf);
  const reader = new TextReader();
  reader.read(tokens);
  const swapped = swapWords(reader.text, words, missing);
  const changed = new Map<RtfText, string[]>();
  for (let at = 0; at < swapped.length; at += 1) {
    const char = swapped[at]!;
    if (char === reader.text[at]) {
      continue;
    }
    const place = reader.places[at];
    if (place === undefined) {
      throw new EditError(`The letter ${reader.text[at]} of a word is an escape.`);
    }
    const [token, offset] = place;
    const chars = changed.get(token) ?? token.text.split('');
    chars[offset] = char;
    changed.set(token, chars);
  }
  for (const [token, chars] of changed) {
    token.text = chars.join('');
  }
  return writeRtfSyntax(tokens);
}

/** A snapshot's title as Scrivener writes it: plain text, its entities as written. */
const TITLE = /<Title>([^<]*)<\/Title>/g;
const ENTITY = /(&[^;]*;)/;

/**
 * A snapshot index (a `.snapshots` folder's `index.xml`) with the words of each snapshot's title
 * swapped, every other byte as written. Entities such as `&amp;` stay as written, and end a word.
 *
 * @param file - The index's path, for the refusal.
 * @param xml - The index.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold. The word stays
 *   as it is.
 * @returns The index.
 * @throws EditError when the index holds more than snapshots' titles, dates and style IDs, or a
 * title, a comment or CDATA that is not plain text, whose words the swap could not change safely.
 */
export function swapSnapshotTitles(
  file: string,
  xml: string,
  words: WordMap,
  missing: Set<string>,
): string {
  const root = parseXml(xml, snapshotsFile.name);
  const unread = newUnread();
  if (root) {
    snapshotsFile.read(root, unread);
  }
  const plain = [...xml.matchAll(TITLE)].length === [...xml.matchAll(/<Title\b/g)].length;
  if (!root || unread.unknown.size > 0 || xml.includes('<!') || !plain) {
    throw new EditError(
      `${file} holds more than snapshots' titles, dates and style IDs as plain text, so scrub cannot swap its words.`,
    );
  }
  return xml.replace(TITLE, (_, title: string) => {
    const pieces = title.split(ENTITY);
    const swapped = pieces.map((piece, at) => (at % 2 ? piece : swapWords(piece, words, missing)));
    return `<Title>${swapped.join('')}</Title>`;
  });
}

/** Decodes as written: a byte-order mark stays, and a byte that is not UTF-8 reads as U+FFFD. */
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * UTF-8 text, such as a synopsis, with its words swapped, every other byte as written: a
 * byte-order mark, and bytes that are not UTF-8, stay as they were. The words swapped are ASCII
 * letters, and each ASCII byte reads as itself and nothing else does, so the swap's letters go
 * back to the bytes they came from.
 *
 * @param bytes - The text's bytes.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold. The word stays
 *   as it is.
 * @returns The bytes, each letter the map swaps changed.
 */
export function swapTextWords(bytes: Uint8Array, words: WordMap, missing: Set<string>): Uint8Array {
  const text = utf8.decode(bytes);
  const swapped = swapWords(text, words, missing);
  const out = Uint8Array.from(bytes);
  let at = 0;
  for (const [offset, byte] of bytes.entries()) {
    if (byte >= FIRST_NON_ASCII) {
      continue;
    }
    while (text.charCodeAt(at) >= FIRST_NON_ASCII) {
      at += 1;
    }
    out[offset] = swapped.charCodeAt(at);
    at += 1;
  }
  return out;
}
